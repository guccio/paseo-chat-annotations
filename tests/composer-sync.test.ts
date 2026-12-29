import type {
  OwnedSubscription,
  PaseoAgent,
  PaseoAgentListResult,
  PaseoAgentUpdate,
} from "@getpaseo/client";
import type { PluginAttachmentItem } from "@getpaseo/plugin";
import type {
  PluginClientContext,
  PluginComposer,
  PluginComposerAttachment,
} from "@getpaseo/plugin/client";
import { describe, expect, it, vi } from "vitest";
import { AgentDirectory } from "../client/agent-directory";
import {
  AnnotationStore,
  EMPTY_ANNOTATIONS,
} from "../client/annotation-store";
import { ComposerSyncController } from "../client/composer-sync";
import { ATTACHMENT_SOURCE_ID, type Annotation } from "../shared/types";

function makeAnnotation(overrides: Partial<Annotation> = {}): Annotation {
  const now = 1_700_000_000_000;
  return {
    id: overrides.id ?? "ann-1",
    agentId: overrides.agentId ?? "agent-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    messageId: overrides.messageId,
    role: overrides.role ?? "assistant",
    quote: overrides.quote ?? "Quoted line",
    comment: overrides.comment ?? "First comment",
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

interface MockComposerHandle {
  composer: PluginComposer;
  items: PluginComposerAttachment[];
  addCalls: Array<{ sourceId: string; item: PluginAttachmentItem }>;
  removeCalls: Array<{ sourceId: string; itemId: string }>;
  setOnRemove(fn: ((itemId: string) => void) | null): void;
  snapshot(): PluginComposer;
  clearChips(): void;
  dismissChip(itemId: string): void;
}

function createMockComposer(options: {
  initial?: PluginComposerAttachment[];
  /** When false, addAttachment/removeAttachment mutate backing list only on snapshot(). */
  live?: boolean;
} = {}): MockComposerHandle {
  const live = options.live ?? true;
  const items: PluginComposerAttachment[] = [...(options.initial ?? [])];
  const addCalls: Array<{ sourceId: string; item: PluginAttachmentItem }> = [];
  const removeCalls: Array<{ sourceId: string; itemId: string }> = [];
  let onRemove: ((itemId: string) => void) | null = null;

  const makeObject = (
    attached: readonly PluginComposerAttachment[],
  ): PluginComposer => ({
    context: "agent",
    prompt: "",
    get attachments() {
      return live ? items : attached;
    },
    agent: {
      provider: "claude",
      model: "claude-sonnet",
      mode: null,
      thinking: null,
      options: {},
      metadata: {},
    },
    setPrompt: vi.fn(),
    insertText: vi.fn(),
    focus: vi.fn(async () => {}),
    addAttachment: vi.fn((input) => {
      addCalls.push(input);
      if (!items.some((a) => a.sourceId === input.sourceId && a.item.id === input.item.id)) {
        items.push(input);
      }
    }),
    removeAttachment: vi.fn((input) => {
      removeCalls.push(input);
      const idx = items.findIndex(
        (a) => a.sourceId === input.sourceId && a.item.id === input.itemId,
      );
      if (idx >= 0) {
        items.splice(idx, 1);
      }
      onRemove?.(input.itemId);
    }),
    setProvider: vi.fn(async () => {}),
    setModel: vi.fn(async () => {}),
    setMode: vi.fn(async () => {}),
    setThinking: vi.fn(async () => {}),
    setOptions: vi.fn(async () => {}),
    setMetadata: vi.fn(async () => {}),
  });

  return {
    composer: makeObject([...items]),
    items,
    addCalls,
    removeCalls,
    setOnRemove(fn) {
      onRemove = fn;
    },
    snapshot() {
      return makeObject([...items]);
    },
    clearChips() {
      items.length = 0;
    },
    dismissChip(itemId: string) {
      const idx = items.findIndex((a) => a.item.id === itemId);
      if (idx >= 0) {
        items.splice(idx, 1);
      }
    },
  };
}

function createFakeRpc(seed: Annotation[] = []) {
  const byAgent = new Map<string, Annotation[]>();
  for (const ann of seed) {
    const list = byAgent.get(ann.agentId) ?? [];
    list.push(ann);
    byAgent.set(ann.agentId, list);
  }
  const calls: Array<{ name: string; input: unknown }> = [];
  let seq = 1;

  const rpc: PluginClientContext["rpc"] = async (contract, input) => {
    calls.push({ name: contract.name, input });
    if (contract.name === "annotations.host-info") {
      return { hostId: "host-a", hostLabel: "Host A" } as never;
    }
    if (contract.name === "annotations.list") {
      const { agentId } = input as { agentId?: string };
      if (agentId) {
        return { annotations: [...(byAgent.get(agentId) ?? [])] } as never;
      }
      const all: Annotation[] = [];
      for (const list of byAgent.values()) {
        all.push(...list);
      }
      return { annotations: all } as never;
    }
    if (contract.name === "annotations.add") {
      const data = input as Omit<Annotation, "id" | "createdAt" | "updatedAt"> & {
        id?: string;
      };
      const ann = makeAnnotation({
        ...data,
        id: data.id ?? `ann-gen-${seq++}`,
        createdAt: 100 + seq,
        updatedAt: 100 + seq,
      });
      const list = [...(byAgent.get(ann.agentId) ?? []), ann];
      byAgent.set(ann.agentId, list);
      return { annotation: ann, annotations: list } as never;
    }
    if (contract.name === "annotations.update") {
      const { agentId, id, comment } = input as {
        agentId: string;
        id: string;
        comment: string;
      };
      const list = (byAgent.get(agentId) ?? []).map((item) =>
        item.id === id ? { ...item, comment, updatedAt: item.updatedAt + 1 } : item,
      );
      byAgent.set(agentId, list);
      const updated = list.find((item) => item.id === id)!;
      return { annotation: updated, annotations: list } as never;
    }
    if (contract.name === "annotations.remove") {
      const { agentId, ids } = input as { agentId: string; ids: string[] };
      const idSet = new Set(ids);
      const list = (byAgent.get(agentId) ?? []).filter(
        (item) => !idSet.has(item.id),
      );
      byAgent.set(agentId, list);
      return { annotations: list } as never;
    }
    if (contract.name === "annotations.clear") {
      const { agentId } = input as { agentId: string };
      byAgent.set(agentId, []);
      return { annotations: [] } as never;
    }
    throw new Error(`Unexpected RPC: ${contract.name}`);
  };

  return { rpc, calls, byAgent };
}

function makeFakeAgent(overrides: Partial<PaseoAgent> = {}): PaseoAgent {
  return {
    id: "agent-1",
    provider: "claude",
    cwd: "/repo",
    workspaceId: "ws-1",
    model: "claude-sonnet",
    status: "idle",
    archivedAt: null,
    createdAt: "2026-12-29T00:00:00.000Z",
    updatedAt: "2026-12-29T00:00:00.000Z",
    lastActivityAt: "2026-12-29T00:00:00.000Z",
    ...overrides,
  } as PaseoAgent;
}

describe("ComposerSyncController", () => {
  it("re-attaches persisted annotations into an initially empty composer without deleting", async () => {
    const a1 = makeAnnotation({ id: "a1", comment: "First note" });
    const a2 = makeAnnotation({ id: "a2", comment: "Second note" });
    const { rpc, calls } = createFakeRpc([a1, a2]);
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer();

    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.composer,
    });

    await store.loadAll();

    expect(mock.items).toHaveLength(2);
    expect(mock.items[0]?.item.id).toBe("a1");
    expect(mock.items[0]?.item.identifier).toBe("#1");
    expect(mock.items[0]?.item.title).toBe("First note");
    expect(mock.items[0]?.item.url).toBe("paseo://h/host-a/agent/agent-1");
    expect(mock.items[1]?.item.id).toBe("a2");
    expect(mock.items[1]?.item.identifier).toBe("#2");
    expect(calls.filter((c) => c.name === "annotations.remove")).toHaveLength(0);

    sync.dispose();
    store.dispose();
  });

  it("attaches a new chip when an annotation is added", async () => {
    const { rpc } = createFakeRpc();
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer();
    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.composer,
    });

    await store.loadAll();
    expect(mock.items).toHaveLength(0);

    await store.add({
      agentId: "agent-1",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "const x = 1;",
      comment: "Rename x",
    });

    expect(mock.items).toHaveLength(1);
    expect(mock.items[0]?.sourceId).toBe(ATTACHMENT_SOURCE_ID);
    expect(mock.items[0]?.item.identifier).toBe("#1");
    expect(mock.items[0]?.item.title).toBe("Rename x");

    sync.dispose();
    store.dispose();
  });

  it("replaces chip on edit inside mutatingKeys guard without triggering spurious remove RPC", async () => {
    const a1 = makeAnnotation({ id: "a1", comment: "Old comment" });
    const { rpc, calls } = createFakeRpc([a1]);
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer();

    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.composer,
    });

    await store.loadAll();
    expect(mock.items[0]?.item.title).toBe("Old comment");

    // Simulate a host that synchronously re-enters reconcile during removeAttachment.
    mock.setOnRemove(() => {
      sync.reconcile("agent-1", mock.composer);
    });

    await store.update({
      agentId: "agent-1",
      id: "a1",
      comment: "Updated comment",
    });

    expect(mock.removeCalls).toEqual([
      { sourceId: ATTACHMENT_SOURCE_ID, itemId: "a1" },
    ]);
    expect(mock.items).toHaveLength(1);
    expect(mock.items[0]?.item.title).toBe("Updated comment");
    expect(calls.filter((c) => c.name === "annotations.remove")).toHaveLength(0);

    sync.dispose();
    store.dispose();
  });

  it("triggers remove RPC when a confirmed chip transitions present -> absent", async () => {
    const a1 = makeAnnotation({ id: "a1", comment: "Note 1" });
    const a2 = makeAnnotation({ id: "a2", comment: "Note 2" });
    const { rpc, calls } = createFakeRpc([a1, a2]);
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer();

    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.composer,
    });

    await store.loadAll();
    expect(mock.items.map((x) => x.item.identifier)).toEqual(["#1", "#2"]);

    // Dismiss chip #1 with `×`
    mock.dismissChip("a1");
    sync.reconcile("agent-1", mock.composer);
    // Repeated reconcile before RPC resolves must not double-fire remove.
    sync.reconcile("agent-1", mock.composer);

    await vi.waitFor(() => {
      expect(store.getByAgent("agent-1").map((a) => a.id)).toEqual(["a2"]);
    });

    const removeCalls = calls.filter((c) => c.name === "annotations.remove");
    expect(removeCalls).toHaveLength(1);
    expect(removeCalls[0]?.input).toEqual({ agentId: "agent-1", ids: ["a1"] });
    // Remaining chip is renumbered cleanly to #1 without deleting a2.
    expect(mock.items).toHaveLength(1);
    expect(mock.items[0]?.item.id).toBe("a2");
    expect(mock.items[0]?.item.identifier).toBe("#1");

    // Native submit clears the remaining chip.
    mock.clearChips();
    sync.reconcile("agent-1", mock.composer);
    await vi.waitFor(() => {
      expect(store.getByAgent("agent-1")).toHaveLength(0);
    });
    expect(calls.filter((c) => c.name === "annotations.remove")).toHaveLength(2);

    sync.dispose();
    store.dispose();
  });

  it("does not delete items when an immutable composer snapshot has not yet shown the added chip", async () => {
    const a1 = makeAnnotation({ id: "a1", comment: "Deferred" });
    const { rpc, calls } = createFakeRpc([a1]);
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer({ live: false });

    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.snapshot(),
    });

    await store.loadAll();
    expect(mock.addCalls).toHaveLength(1);

    // Reconcile again with a stale empty snapshot before the host renders the chip.
    const staleEmpty = { ...mock.composer, attachments: [] as const };
    sync.reconcile("agent-1", staleEmpty);
    expect(calls.filter((c) => c.name === "annotations.remove")).toHaveLength(0);

    // Host renders with the chip -> confirmed synced.
    sync.reconcile("agent-1", mock.snapshot());
    expect(calls.filter((c) => c.name === "annotations.remove")).toHaveLength(0);

    // Now the chip disappears -> remove RPC fires.
    mock.clearChips();
    sync.reconcile("agent-1", mock.snapshot());
    await vi.waitFor(() => {
      expect(calls.filter((c) => c.name === "annotations.remove")).toHaveLength(1);
    });

    sync.dispose();
    store.dispose();
  });

  it("does not wipe existing composer chips before the store finishes loading", () => {
    const { rpc } = createFakeRpc();
    const store = new AnnotationStore({ rpc });
    const a1 = makeAnnotation({ id: "draft-chip" });
    const mock = createMockComposer({
      initial: [
        {
          sourceId: ATTACHMENT_SOURCE_ID,
          item: {
            id: a1.id,
            identifier: "#1",
            title: "Existing draft",
            url: "paseo://h/host-a/agent/agent-1",
            text: "> quote",
            resourceType: "chat-annotation",
          },
        },
      ],
    });

    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.composer,
    });

    sync.reconcile("agent-1", mock.composer);
    expect(mock.removeCalls).toHaveLength(0);
    expect(mock.items).toHaveLength(1);

    sync.dispose();
    store.dispose();
  });

  it("waits until hostId is available before attaching chips", async () => {
    const a1 = makeAnnotation({ id: "a1" });
    const { rpc } = createFakeRpc([a1]);
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer();
    let hostId: string | null = null;

    const sync = new ComposerSyncController({
      store,
      getHostId: () => hostId,
      resolveComposer: () => mock.composer,
    });

    await store.loadAll();
    expect(mock.addCalls).toHaveLength(0);

    hostId = "host-ready";
    sync.syncAll();
    expect(mock.items).toHaveLength(1);
    expect(mock.items[0]?.item.url).toBe("paseo://h/host-ready/agent/agent-1");

    sync.dispose();
    store.dispose();
  });

  it("stops reacting after dispose()", async () => {
    const { rpc } = createFakeRpc();
    const store = new AnnotationStore({ rpc });
    const mock = createMockComposer();
    const sync = new ComposerSyncController({
      store,
      getHostId: () => "host-a",
      resolveComposer: () => mock.composer,
    });

    await store.loadAll();
    sync.dispose();

    await store.add({
      agentId: "agent-1",
      workspaceId: "ws-1",
      role: "assistant",
      quote: "After dispose",
      comment: "",
    });
    sync.reconcile("agent-1", mock.composer);

    expect(mock.addCalls).toHaveLength(0);
    expect(mock.removeCalls).toHaveLength(0);

    store.dispose();
  });
});

describe("AnnotationStore snapshot stability", () => {
  it("returns stable references when unchanged for useSyncExternalStore", async () => {
    const a1 = makeAnnotation({ id: "a1" });
    const { rpc } = createFakeRpc([a1]);
    const store = new AnnotationStore({ rpc });

    expect(store.getByAgent("missing")).toBe(EMPTY_ANNOTATIONS);
    expect(store.getByAgent("missing")).toBe(store.getByAgent("other"));

    await store.loadAgent("agent-1");
    const first = store.getByAgent("agent-1");
    const versionAfterFirst = store.getVersion();

    // Reloading identical data must preserve array reference and version.
    await store.loadAgent("agent-1");
    expect(store.getByAgent("agent-1")).toBe(first);
    expect(store.getVersion()).toBe(versionAfterFirst);

    store.dispose();
  });
});

describe("AgentDirectory lifecycle", () => {
  it("loads host-info and agents concurrently, syncs updates, and releases subscription on dispose", async () => {
    const release = vi.fn(async () => {});
    const unsubscribeSnapshot = vi.fn();
    const unsubscribeUpdates = vi.fn();
    let updateHandler: ((update: PaseoAgentUpdate) => void) | null = null;

    const fakeSubscription: OwnedSubscription<PaseoAgentListResult> = {
      subscriptionId: "sub-1",
      ready: Promise.resolve({} as never),
      closed: Promise.resolve(),
      subscribe: vi.fn(() => unsubscribeSnapshot),
      release,
    };

    const { rpc } = createFakeRpc();
    const directory = new AgentDirectory({
      client: {
        rpc,
        paseo: {
          agents: {
            list: vi.fn(async () => ({
              requestId: "req-1",
              subscriptionId: "sub-1",
              subscription: fakeSubscription,
              entries: [{ agent: makeFakeAgent({ id: "agent-1" }), project: null }],
              pageInfo: { hasMore: false, nextCursor: null },
            })),
            subscribe: vi.fn((handler: (update: PaseoAgentUpdate) => void) => {
              updateHandler = handler;
              return unsubscribeUpdates;
            }),
          },
        } as unknown as PluginClientContext["paseo"],
      },
    });

    await directory.start();
    expect(directory.getHostId()).toBe("host-a");
    expect(directory.getHostLabel()).toBe("Host A");
    expect(directory.hasAgent("agent-1")).toBe(true);
    expect(directory.getAgent("agent-1")?.workspaceId).toBe("ws-1");

    // Live upsert and remove
    updateHandler!({
      kind: "upsert",
      agent: makeFakeAgent({ id: "agent-2", workspaceId: "ws-2" }),
    } as PaseoAgentUpdate);
    expect(directory.hasAgent("agent-2")).toBe(true);

    updateHandler!({
      kind: "remove",
      agentId: "agent-1",
    } as PaseoAgentUpdate);
    expect(directory.hasAgent("agent-1")).toBe(false);

    directory.dispose();
    expect(unsubscribeUpdates).toHaveBeenCalledTimes(1);
    expect(unsubscribeSnapshot).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(directory.hasAgent("agent-2")).toBe(false);
  });

  it("releases late subscription cleanly when disposed before start() finishes", async () => {
    const release = vi.fn(async () => {});
    const unsubscribeUpdates = vi.fn();
    let resolveList!: (value: unknown) => void;

    const fakeSubscription: OwnedSubscription<PaseoAgentListResult> = {
      subscriptionId: "sub-late",
      ready: Promise.resolve({} as never),
      closed: Promise.resolve(),
      subscribe: vi.fn(() => () => {}),
      release,
    };

    const { rpc } = createFakeRpc();
    const directory = new AgentDirectory({
      client: {
        rpc,
        paseo: {
          agents: {
            list: vi.fn(
              () =>
                new Promise((resolve) => {
                  resolveList = resolve;
                }),
            ),
            subscribe: vi.fn(() => unsubscribeUpdates),
          },
        } as unknown as PluginClientContext["paseo"],
      },
    });

    const startPromise = directory.start();
    directory.dispose();
    expect(unsubscribeUpdates).toHaveBeenCalledTimes(1);

    resolveList({
      requestId: "req-late",
      subscriptionId: "sub-late",
      subscription: fakeSubscription,
      entries: [{ agent: makeFakeAgent({ id: "agent-late" }), project: null }],
      pageInfo: { hasMore: false, nextCursor: null },
    });

    await startPromise;
    expect(release).toHaveBeenCalledTimes(1);
    expect(directory.hasAgent("agent-late")).toBe(false);
  });
});
