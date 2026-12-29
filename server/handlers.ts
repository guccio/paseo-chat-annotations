import type {
  PluginAttachmentSearchPayload,
  RpcInput,
  RpcOutput,
} from "@getpaseo/plugin";
import type { PluginHookPayload, PluginServerHost } from "@getpaseo/plugin/server";
import { buildAttachmentItem } from "../shared/format";
import type {
  annotationsAddRpc,
  annotationsClearRpc,
  annotationsHostInfoRpc,
  annotationsListRpc,
  annotationsRemoveRpc,
  annotationsSearchRpc,
  annotationsUpdateRpc,
} from "../shared/rpc";
import type { AnnotationStore } from "./store";

export interface AnnotationRpcHandlers {
  hostInfo: (
    input: RpcInput<typeof annotationsHostInfoRpc>,
  ) => Promise<RpcOutput<typeof annotationsHostInfoRpc>>;
  list: (
    input: RpcInput<typeof annotationsListRpc>,
  ) => Promise<RpcOutput<typeof annotationsListRpc>>;
  search: (
    input: RpcInput<typeof annotationsSearchRpc>,
  ) => Promise<PluginAttachmentSearchPayload>;
  add: (
    input: RpcInput<typeof annotationsAddRpc>,
  ) => Promise<RpcOutput<typeof annotationsAddRpc>>;
  update: (
    input: RpcInput<typeof annotationsUpdateRpc>,
  ) => Promise<RpcOutput<typeof annotationsUpdateRpc>>;
  remove: (
    input: RpcInput<typeof annotationsRemoveRpc>,
  ) => Promise<RpcOutput<typeof annotationsRemoveRpc>>;
  clear: (
    input: RpcInput<typeof annotationsClearRpc>,
  ) => Promise<RpcOutput<typeof annotationsClearRpc>>;
}

export function createAnnotationHandlers(
  store: AnnotationStore,
  host: PluginServerHost,
): AnnotationRpcHandlers {
  return {
    async hostInfo() {
      return {
        hostId: host.id,
        hostLabel: host.label,
      };
    },

    async list({ agentId }) {
      const annotations = await store.list(agentId);
      return { annotations };
    },

    async search({ query }) {
      const matches = await store.search(query);
      return {
        items: matches.map((annotation, idx) =>
          buildAttachmentItem({
            annotation,
            hostId: host.id,
            index: idx + 1,
          }),
        ),
      };
    },

    async add(input) {
      return store.add(input);
    },

    async update(input) {
      return store.update(input);
    },

    async remove(input) {
      return store.remove(input);
    },

    async clear({ agentId }) {
      return store.clear(agentId);
    },
  };
}

export function createArchiveCleanupHandler(store: AnnotationStore) {
  return async ({ agent }: PluginHookPayload<"agent.archive.after">) => {
    try {
      await store.clear(agent.id);
    } catch (error) {
      console.error(
        `[chat-annotations] Failed to clear annotations for archived agent "${agent.id}".`,
        error,
      );
    }
  };
}
