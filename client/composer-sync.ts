import type { PluginAttachmentItem } from "@getpaseo/plugin";
import type { PluginComposer } from "@getpaseo/plugin/client";
import { buildAttachmentItem } from "../shared/format";
import { ATTACHMENT_SOURCE_ID } from "../shared/types";
import type { AnnotationStore } from "./annotation-store";

export interface ComposerSyncOptions {
  store: Pick<
    AnnotationStore,
    "getByAgent" | "getAllAgentIds" | "isLoaded" | "remove" | "subscribe"
  >;
  getHostId: () => string | null;
  resolveComposer: (agentId: string) => PluginComposer | null;
  sourceId?: string;
  onError?: (error: unknown) => void;
}

interface PendingUpsert {
  agentId: string;
  itemId: string;
  expectedItem: PluginAttachmentItem;
}

interface PendingRemove {
  agentId: string;
  itemId: string;
}

function makeMutationKey(agentId: string, itemId: string): string {
  return `${agentId}\0${itemId}`;
}

function attachmentItemsEqual(
  left: PluginAttachmentItem,
  right: PluginAttachmentItem,
): boolean {
  return (
    left.id === right.id &&
    left.identifier === right.identifier &&
    left.title === right.title &&
    left.subtitle === right.subtitle &&
    left.url === right.url &&
    left.text === right.text &&
    left.resourceType === right.resourceType
  );
}

/**
 * Zero-race reconciliation controller between AnnotationStore (backed by daemon
 * RPCs) and Paseo's immutable `PluginComposer` snapshots.
 *
 * `@getpaseo/plugin@0.23.0` exposes `PluginComposer` as an immutable snapshot:
 * calling `addAttachment` / `removeAttachment` does not mutate `composer.attachments`
 * in place; the host delivers updated snapshots asynchronously via
 * `useComposers({ agentId })` (driven in Stage 4) or subsequent
 * `client.composers({ agentId })` lookups.
 *
 * To remain race-free across immutable/intermediate snapshots:
 * - `pendingUpserts` tracks local add/replace calls until a snapshot confirms
 *   the expected item content (preventing intermediate `absent` snapshots
 *   during remove+add edits from triggering deletion, and preventing duplicate
 *   remove/add calls on stale snapshots).
 * - `pendingRemoves` tracks local stale-chip removals until a snapshot confirms
 *   absence (preventing duplicate `removeAttachment` calls on stale snapshots).
 * - `pendingStoreRemovals` tracks in-flight `store.remove` RPCs triggered by
 *   user chip dismissal / native submit (preventing repeated reconciles before
 *   RPC resolution from resurrecting the dismissed chip).
 */
export class ComposerSyncController {
  private readonly store: ComposerSyncOptions["store"];
  private readonly getHostId: () => string | null;
  private readonly resolveComposer: (agentId: string) => PluginComposer | null;
  private readonly sourceId: string;
  private readonly onError?: (error: unknown) => void;

  /** Annotation item IDs confirmed present and matching in the composer tray. */
  private readonly syncedToComposerIds = new Map<string, Set<string>>();
  /** Local add/replace mutations awaiting snapshot convergence. */
  private readonly pendingUpserts = new Map<string, PendingUpsert>();
  /** Local stale-chip remove mutations awaiting snapshot convergence. */
  private readonly pendingRemoves = new Map<string, PendingRemove>();
  /** In-flight daemon `store.remove` RPCs triggered by user dismissal/submit. */
  private readonly pendingStoreRemovals = new Set<string>();
  private readonly unsubscribeStore: () => void;
  private disposed = false;

  constructor(options: ComposerSyncOptions) {
    this.store = options.store;
    this.getHostId = options.getHostId;
    this.resolveComposer = options.resolveComposer;
    this.sourceId = options.sourceId ?? ATTACHMENT_SOURCE_ID;
    this.onError = options.onError;

    this.unsubscribeStore = this.store.subscribe(() => {
      this.syncAll();
    });
  }

  syncAll(): void {
    if (this.disposed) {
      return;
    }
    const agentIds = new Set<string>(this.store.getAllAgentIds());
    for (const agentId of this.syncedToComposerIds.keys()) {
      agentIds.add(agentId);
    }
    for (const entry of this.pendingUpserts.values()) {
      agentIds.add(entry.agentId);
    }
    for (const entry of this.pendingRemoves.values()) {
      agentIds.add(entry.agentId);
    }
    for (const agentId of agentIds) {
      this.syncAgent(agentId);
    }
  }

  syncAgent(agentId: string): void {
    if (this.disposed) {
      return;
    }
    const composer = this.resolveComposer(agentId);
    if (!composer) {
      return;
    }
    this.reconcile(agentId, composer);
  }

  /**
   * Reconcile one agent's authoritative annotations against its current
   * `PluginComposer` snapshot:
   * - On initial load / reconnect (empty composer, item never confirmed present):
   *   re-attach from store without deleting anything.
   * - When a previously confirmed item transitions `present -> absent` outside
   *   any pending local mutation (native submit or chip `×`): delete via store.
   * - When an annotation's rendered chip content changed (e.g., comment edit or
   *   index renumber): remove + re-add while tracked in `pendingUpserts` until
   *   a snapshot observes the replacement item.
   */
  reconcile(agentId: string, composer: PluginComposer): void {
    if (this.disposed) {
      return;
    }

    const hostId = this.getHostId();
    if (!hostId) {
      return;
    }

    const desiredAnnotations = this.store.getByAgent(agentId);
    const desiredItems = new Map<string, PluginAttachmentItem>();
    for (let i = 0; i < desiredAnnotations.length; i += 1) {
      const annotation = desiredAnnotations[i]!;
      const key = makeMutationKey(agentId, annotation.id);
      if (this.pendingStoreRemovals.has(key)) {
        continue;
      }
      desiredItems.set(
        annotation.id,
        buildAttachmentItem({ annotation, hostId, index: i + 1 }),
      );
    }

    const currentItems = this.readCurrentItems(composer);
    const syncedIds = this.getOrCreateSyncedSet(agentId);

    // 0. Settle pending composer mutations that have converged in this snapshot
    //    and collect any pending upserts whose annotation was since deleted.
    const orphanedPendingUpsertIds: string[] = [];
    for (const [key, pending] of Array.from(this.pendingUpserts.entries())) {
      if (pending.agentId !== agentId) {
        continue;
      }
      const desired = desiredItems.get(pending.itemId);
      if (!desired) {
        this.pendingUpserts.delete(key);
        orphanedPendingUpsertIds.push(pending.itemId);
        continue;
      }
      const observed = currentItems.get(pending.itemId);
      if (
        observed &&
        (attachmentItemsEqual(observed, pending.expectedItem) ||
          attachmentItemsEqual(observed, desired))
      ) {
        this.pendingUpserts.delete(key);
        if (attachmentItemsEqual(observed, desired)) {
          syncedIds.add(pending.itemId);
        }
      }
    }

    for (const [key, pending] of Array.from(this.pendingRemoves.entries())) {
      if (pending.agentId !== agentId) {
        continue;
      }
      if (!currentItems.has(pending.itemId) || desiredItems.has(pending.itemId)) {
        this.pendingRemoves.delete(key);
      }
    }

    // 1. Detect items confirmed present before that are now absent (submitted
    //    via native Enter/Send or dismissed with `×`), ignoring items with a
    //    pending local upsert/replace or in-flight store removal.
    const removedIds: string[] = [];
    for (const syncedId of Array.from(syncedIds)) {
      if (currentItems.has(syncedId)) {
        continue;
      }
      const key = makeMutationKey(agentId, syncedId);
      if (this.pendingUpserts.has(key) || this.pendingStoreRemovals.has(key)) {
        continue;
      }
      syncedIds.delete(syncedId);
      if (desiredItems.has(syncedId)) {
        removedIds.push(syncedId);
      }
    }

    if (removedIds.length > 0) {
      for (const id of removedIds) {
        desiredItems.delete(id);
        this.pendingStoreRemovals.add(makeMutationKey(agentId, id));
      }
      Promise.resolve(this.store.remove({ agentId, ids: removedIds }))
        .catch((error: unknown) => {
          if (!this.disposed) {
            this.onError?.(error);
          }
        })
        .finally(() => {
          for (const id of removedIds) {
            this.pendingStoreRemovals.delete(makeMutationKey(agentId, id));
          }
        });
    }

    // 2. Any item currently observed in the composer that matches the desired
    //    annotation (and is not mid-mutation) is confirmed present.
    for (const [itemId, observed] of currentItems) {
      const desired = desiredItems.get(itemId);
      if (!desired) {
        continue;
      }
      const key = makeMutationKey(agentId, itemId);
      if (!this.pendingUpserts.has(key) && attachmentItemsEqual(observed, desired)) {
        syncedIds.add(itemId);
      }
    }

    // 3. Remove stale composer chips that are no longer in the authoritative
    //    store (only once the store is loaded for this agent to avoid wiping
    //    drafts during cold start). Also remove any orphaned pending upsert
    //    whose annotation was deleted before its snapshot arrived.
    if (this.store.isLoaded(agentId)) {
      const staleItemIds = new Set<string>(orphanedPendingUpsertIds);
      for (const itemId of currentItems.keys()) {
        if (!desiredItems.has(itemId)) {
          staleItemIds.add(itemId);
        }
      }
      for (const itemId of staleItemIds) {
        const key = makeMutationKey(agentId, itemId);
        if (this.pendingRemoves.has(key)) {
          continue;
        }
        this.pendingRemoves.set(key, { agentId, itemId });
        syncedIds.delete(itemId);
        try {
          composer.removeAttachment({ sourceId: this.sourceId, itemId });
        } catch (error) {
          this.pendingRemoves.delete(key);
          if (!this.disposed) {
            this.onError?.(error);
          }
        }
      }
    }

    // 4. Attach missing annotations or replace edited/renumbered ones.
    for (const [itemId, desiredItem] of desiredItems) {
      const key = makeMutationKey(agentId, itemId);
      const pending = this.pendingUpserts.get(key);
      if (pending && attachmentItemsEqual(pending.expectedItem, desiredItem)) {
        // Already requested this exact item; wait for the host snapshot to
        // converge instead of re-emitting remove/add on stale snapshots.
        continue;
      }

      const existingItem = currentItems.get(itemId);
      if (!existingItem && !pending) {
        this.pendingUpserts.set(key, {
          agentId,
          itemId,
          expectedItem: desiredItem,
        });
        try {
          composer.addAttachment({ sourceId: this.sourceId, item: desiredItem });
        } catch (error) {
          this.pendingUpserts.delete(key);
          if (!this.disposed) {
            this.onError?.(error);
          }
        }
        continue;
      }

      if (!existingItem || !attachmentItemsEqual(existingItem, desiredItem)) {
        this.pendingUpserts.set(key, {
          agentId,
          itemId,
          expectedItem: desiredItem,
        });
        syncedIds.delete(itemId);
        try {
          composer.removeAttachment({ sourceId: this.sourceId, itemId });
          composer.addAttachment({ sourceId: this.sourceId, item: desiredItem });
        } catch (error) {
          this.pendingUpserts.delete(key);
          if (!this.disposed) {
            this.onError?.(error);
          }
        }
      }
    }

    // 5. Re-read attachments once after mutations so synchronous/live mocks
    //    confirm convergence immediately; immutable snapshots remain pending
    //    until the host delivers the updated snapshot.
    const postItems = this.readCurrentItems(composer);
    for (const [key, pending] of Array.from(this.pendingUpserts.entries())) {
      if (pending.agentId !== agentId) {
        continue;
      }
      const postObserved = postItems.get(pending.itemId);
      if (postObserved && attachmentItemsEqual(postObserved, pending.expectedItem)) {
        this.pendingUpserts.delete(key);
        if (desiredItems.has(pending.itemId)) {
          syncedIds.add(pending.itemId);
        }
      }
    }

    for (const [key, pending] of Array.from(this.pendingRemoves.entries())) {
      if (pending.agentId !== agentId) {
        continue;
      }
      if (!postItems.has(pending.itemId)) {
        this.pendingRemoves.delete(key);
      }
    }

    if (syncedIds.size === 0) {
      this.syncedToComposerIds.delete(agentId);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.unsubscribeStore();
    this.syncedToComposerIds.clear();
    this.pendingUpserts.clear();
    this.pendingRemoves.clear();
    this.pendingStoreRemovals.clear();
  }

  private readCurrentItems(
    composer: PluginComposer,
  ): Map<string, PluginAttachmentItem> {
    const items = new Map<string, PluginAttachmentItem>();
    for (const attachment of composer.attachments) {
      if (attachment.sourceId === this.sourceId) {
        items.set(attachment.item.id, attachment.item);
      }
    }
    return items;
  }

  private getOrCreateSyncedSet(agentId: string): Set<string> {
    let set = this.syncedToComposerIds.get(agentId);
    if (!set) {
      set = new Set<string>();
      this.syncedToComposerIds.set(agentId, set);
    }
    return set;
  }
}
