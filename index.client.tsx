import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AgentDirectory } from "./client/agent-directory";
import { AnnotationStore } from "./client/annotation-store";
import { askInNewChat } from "./client/ask-new-chat";
import { ComposerSyncController } from "./client/composer-sync";
import { messages } from "./client/messages";
import { createAnnotationsPill } from "./client/pill";
import { installWebSelectionToolbar } from "./client/web";
import { annotationsSearchRpc } from "./shared/rpc";
import { ATTACHMENT_SOURCE_ID } from "./shared/types";

export default function contribute(client: PluginClientContext) {
  let disposed = false;

  const removeAttachmentSource = client.addAttachmentSource({
    id: ATTACHMENT_SOURCE_ID,
    title: messages.message("attachmentSource.title"),
    icon: "MessageSquareQuote",
    pickerTitle: messages.message("attachmentSource.pickerTitle"),
    searchPlaceholder: messages.message("attachmentSource.searchPlaceholder"),
    search: annotationsSearchRpc,
  });

  const agentDirectory = new AgentDirectory({
    client,
    onError: (error) => {
      console.error("[chat-annotations] agent directory error:", error);
    },
  });

  const annotationStore = new AnnotationStore({
    rpc: client.rpc,
  });

  const composerSync = new ComposerSyncController({
    store: annotationStore,
    getHostId: () => agentDirectory.getHostId(),
    resolveComposer: (agentId) => client.composers({ agentId })[0] ?? null,
    onError: (error) => {
      console.error("[chat-annotations] composer sync error:", error);
    },
  });

  const { AnnotationsPill } = createAnnotationsPill({
    store: annotationStore,
    composerSync,
  });

  const removeComposerPill = client.addComposerPillItem({
    id: "annotations",
    title: messages.message("pill.title"),
    Component: AnnotationsPill,
  });

  const removeWebSelectionToolbar = installWebSelectionToolbar({
    client,
    agentDirectory,
    onAddAnnotation: async (input) => {
      await annotationStore.add(input);
    },
    onAskInNewChat: async (input) => {
      await askInNewChat({ client, agentDirectory }, input);
    },
  });

  let lastHostId: string | null = agentDirectory.getHostId();
  const unsubscribeDirectory = agentDirectory.subscribe(() => {
    const nextHostId = agentDirectory.getHostId();
    if (nextHostId && nextHostId !== lastHostId) {
      lastHostId = nextHostId;
      composerSync.syncAll();
    }
  });

  void Promise.all([
    agentDirectory.start(),
    annotationStore.loadAll().catch((error: unknown) => {
      if (!disposed) {
        console.error("[chat-annotations] failed to load annotations:", error);
      }
    }),
  ]).then(() => {
    if (!disposed) {
      composerSync.syncAll();
    }
  });

  return () => {
    disposed = true;
    removeWebSelectionToolbar();
    removeComposerPill();
    unsubscribeDirectory();
    composerSync.dispose();
    annotationStore.dispose();
    agentDirectory.dispose();
    removeAttachmentSource();
  };
}
