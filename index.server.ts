import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  createAnnotationHandlers,
  createArchiveCleanupHandler,
} from "./server/handlers";
import { AnnotationStore } from "./server/store";
import {
  annotationsAddRpc,
  annotationsClearRpc,
  annotationsHostInfoRpc,
  annotationsListRpc,
  annotationsRemoveRpc,
  annotationsSearchRpc,
  annotationsUpdateRpc,
} from "./shared/rpc";

export default async function contribute(server: PluginServerContext) {
  const store = new AnnotationStore(server.dataDir);
  await store.load();

  const handlers = createAnnotationHandlers(store, server.host);

  server.handle(annotationsHostInfoRpc, (input) => handlers.hostInfo(input));
  server.handle(annotationsListRpc, (input) => handlers.list(input));
  server.handle(annotationsSearchRpc, (input) => handlers.search(input));
  server.handle(annotationsAddRpc, (input) => handlers.add(input));
  server.handle(annotationsUpdateRpc, (input) => handlers.update(input));
  server.handle(annotationsRemoveRpc, (input) => handlers.remove(input));
  server.handle(annotationsClearRpc, (input) => handlers.clear(input));

  const stopArchiveHook = server.addHook(
    "agent.archive.after",
    createArchiveCleanupHandler(store),
  );

  return async () => {
    stopArchiveHook();
    await store.flush();
  };
}
