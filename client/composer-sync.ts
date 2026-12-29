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
 * RPCs) and Paseo's composer attachment chips.
 *
 * `@getpaseo/plugin@0.23.0` exposes `client.composers(selector)` as a
 * synchronous snapshot lookup without a `subscribe()` method, so reactive
 * composer updates are driven by Stage 4 React components calling
 * `reconcile(agentId, composer)` via `useComposers({ agentId })`, as well as
 * store notifications handled automatically here.
 */
export class ComposerSyncController {
  private readonly store: ComposerSyncOptions["store"];
  private readonly getHostId: () => string | null;
  private readonly resolveComposer: (agentId: string) => PluginComposer | null;
  private readonly sourceId: string;
  private readonly onError?: (error: unknown) => void;

  /** Annotation item IDs confirmed present in the composer tray for each agent. */
  private readonly syncedToComposerIds = new Map<string, Set<string>>();
  /** Keys (`${agentId}\0${itemId}`) currently undergoing local remove/re-add. */
  private readonly mutatingKeys = new Set<string>();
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
   *   a `mutatingKeys` edit window (native submit or chip `×`): delete via store.
   * - When an annotation's rendered chip content changed (e.g., comment edit or
   *   index renumber): remove + re-add inside a `mutatingKeys` guard because
   *   `addAttachment` deduplicates by `id` without updating in place.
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
      desiredItems.set(
        annotation.id,
        buildAttachmentItem({ annotation, hostId, index: i + 1 }),
      );
    }

    const currentItems = this.readCurrentItems(composer);
    const syncedIds = this.getOrCreateSyncedSet(agentId);

    // 1. Detect items confirmed present before that are now absent (submitted
    //    via native Enter/Send or dismissed with `×`), ignoring mutating keys.
    const removedIds: string[] = [];
    for (const syncedId of Array.from(syncedIds)) {
      if (currentItems.has(syncedId)) {
        continue;
      }
      if (this.mutatingKeys.has(makeMutationKey(agentId, syncedId))) {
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
      }
      Promise.resolve(this.store.remove({ agentId, ids: removedIds })).catch(
        (error: unknown) => {
          if (!this.disposed) {
            this.onError?.(error);
          }
        },
      );
    }

    // 2. Any item currently observed in the composer that matches a desired
    //    annotation is now confirmed present.
    for (const itemId of currentItems.keys()) {
      if (desiredItems.has(itemId)) {
        syncedIds.add(itemId);
      }
    }

    // 3. Remove stale composer chips that are no longer in the authoritative
    //    store (only once the store is loaded for this agent to avoid wiping
    //    drafts during cold start).
    if (this.store.isLoaded(agentId)) {
      for (const itemId of Array.from(currentItems.keys())) {
        if (desiredItems.has(itemId)) {
          continue;
        }
        const key = makeMutationKey(agentId, itemId);
        if (this.mutatingKeys.has(key)) {
          continue;
        }
        this.mutatingKeys.add(key);
        try {
          composer.removeAttachment({ sourceId: this.sourceId, itemId });
          syncedIds.delete(itemId);
        } catch (error) {
          if (!this.disposed) {
            this.onError?.(error);
          }
        } finally {
          this.mutatingKeys.delete(key);
        }
      }
    }

    // 4. Attach missing annotations or replace edited/renumbered ones.
    for (const [itemId, desiredItem] of desiredItems) {
      const key = makeMutationKey(agentId, itemId);
      if (this.mutatingKeys.has(key)) {
        continue;
      }

      const existingItem = currentItems.get(itemId);
      if (!existingItem) {
        this.mutatingKeys.add(key);
        try {
          composer.addAttachment({ sourceId: this.sourceId, item: desiredItem });
        } catch (error) {
          if (!this.disposed) {
            this.onError?.(error);
          }
        } finally {
          this.mutatingKeys.delete(key);
        }
        continue;
      }

      if (!attachmentItemsEqual(existingItem, desiredItem)) {
        this.mutatingKeys.add(key);
        try {
          composer.removeAttachment({ sourceId: this.sourceId, itemId });
          composer.addAttachment({ sourceId: this.sourceId, item: desiredItem });
        } catch (error) {
          if (!this.disposed) {
            this.onError?.(error);
          }
        } finally {
          this.mutatingKeys.delete(key);
        }
      }
    }

    // 5. Re-read live attachments once after mutations so synchronous hosts
    //    (and unit-test mocks) confirm newly attached chips immediately.
    const postItems = this.readCurrentItems(composer);
    for (const itemId of postItems.keys()) {
      if (desiredItems.has(itemId)) {
        syncedIds.add(itemId);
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
    this.mutatingKeys.clear();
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
