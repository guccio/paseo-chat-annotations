import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import type { AnnotationRole } from "../../shared/types";
import type { AgentDirectory } from "../agent-directory";
import { messages } from "../messages";
import type {
  WebClipboardEventCtor,
  WebDataTransferCtor,
  WebDocument,
  WebElement,
  WebEvent,
  WebGlobals,
  WebKeyboardEvent,
  WebWindow,
} from "./dom-types";
import { SELECTORS } from "./selectors";
import { readSelectionSnapshot } from "./selection";
import {
  createSelectionToolbar,
  isImeComposing,
  type ToolbarTranslateFn,
} from "./toolbar";

export interface WebAnnotationPayload {
  agentId: string;
  workspaceId: string;
  messageId?: string;
  role: AnnotationRole;
  quote: string;
  comment: string;
}

export interface InstallWebSelectionToolbarOptions {
  client: Pick<PluginClientContext, "i18n" | "workspaceLayout">;
  agentDirectory: Pick<AgentDirectory, "getHostId" | "hasAgent">;
  onAddAnnotation: (input: WebAnnotationPayload) => Promise<void>;
  /**
   * Optional callback for "Ask in new chat". When omitted, the button is not
   * rendered.
   */
  onAskInNewChat?: (input: WebAnnotationPayload) => Promise<void>;
}

const SELECTION_CHANGE_DEBOUNCE_MS = 40;
const POINTER_OR_KEY_DEBOUNCE_MS = 10;

const SELECTION_KEYS = new Set([
  "Shift",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function isSelectionNavigationKey(event: WebKeyboardEvent): boolean {
  return event.shiftKey || SELECTION_KEYS.has(event.key);
}

function readWebGlobals(): WebGlobals | null {
  const scope = globalThis as {
    document?: WebDocument;
    window?: WebWindow;
    ClipboardEvent?: WebClipboardEventCtor;
    DataTransfer?: WebDataTransferCtor;
  };
  if (!scope.document || !scope.window) {
    return null;
  }
  return {
    document: scope.document,
    window: scope.window,
    ClipboardEvent: scope.ClipboardEvent,
    DataTransfer: scope.DataTransfer,
  };
}

function countVisibleChatScrolls(deckEntryEl: WebElement): number {
  const matches = deckEntryEl.querySelectorAll(SELECTORS.CHAT_SCROLL);
  let visibleCount = 0;
  for (let i = 0; i < matches.length; i += 1) {
    const el = matches[i];
    if (!el) {
      continue;
    }
    const clientRects = el.getClientRects?.();
    if (clientRects && clientRects.length > 0) {
      visibleCount += 1;
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      visibleCount += 1;
    }
  }
  return visibleCount;
}

/**
 * Installs the isolated web selection toolbar for a single Paseo host plugin
 * instance. Returns a clean no-op on native platforms (`ios` / `android`).
 *
 * Strictly zero module-level mutable state: every invocation owns its own
 * listeners, timer, and Shadow-DOM root, guaranteeing multi-host isolation.
 */
export function installWebSelectionToolbar(
  options: InstallWebSelectionToolbarOptions,
): () => void {
  if (
    Platform.OS !== "web" ||
    typeof (globalThis as { document?: unknown }).document === "undefined"
  ) {
    return () => {};
  }

  const globals = readWebGlobals();
  if (!globals) {
    return () => {};
  }

  const { document: doc, window: win } = globals;
  const { client, agentDirectory } = options;

  const t: ToolbarTranslateFn = ((key: string, opts?: unknown) => {
    // Call `client.i18n.t` as a method on `client.i18n` (never extract it into a
    // bare function variable): `PluginTranslationRuntime.prototype.t` reads
    // `this.resolve(...)` and throws if `this` is detached.
    const i18n = client.i18n as {
      t(bundle: typeof messages, k: string, o?: unknown): string;
    };
    return opts === undefined
      ? i18n.t(messages, key)
      : i18n.t(messages, key, opts);
  }) as ToolbarTranslateFn;

  const resolverContext = {
    getHostId: () => agentDirectory.getHostId(),
    hasAgent: (agentId: string) => agentDirectory.hasAgent(agentId),
    getWorkspaceLayout: (workspaceId: string) =>
      client.workspaceLayout(workspaceId),
    countVisibleChatScrolls,
  };

  const toPayload = (
    snapshot: {
      target: { workspaceId: string; agentId: string };
      messageId?: string;
      role: AnnotationRole;
      quote: string;
    },
    comment: string,
  ): WebAnnotationPayload => ({
    agentId: snapshot.target.agentId,
    workspaceId: snapshot.target.workspaceId,
    ...(snapshot.messageId ? { messageId: snapshot.messageId } : {}),
    role: snapshot.role,
    quote: snapshot.quote,
    comment,
  });

  const toolbar = createSelectionToolbar({
    document: doc,
    window: win,
    getHostId: () => agentDirectory.getHostId(),
    t,
    onSubmitAnnotation: ({ snapshot, comment }) =>
      options.onAddAnnotation(toPayload(snapshot, comment)),
    ...(options.onAskInNewChat
      ? {
          onAskInNewChat: ({ snapshot, comment }) =>
            options.onAskInNewChat!(toPayload(snapshot, comment)),
        }
      : {}),
  });

  let disposed = false;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let pointerDownActive = false;
  let pointerDownInsideToolbar = false;

  const clearPendingTimer = (): void => {
    if (pendingTimer !== null) {
      win.clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  };

  const evaluateSelection = (): void => {
    if (disposed || toolbar.getMode() === "editor" || toolbar.isBusy()) {
      return;
    }
    const snapshot = readSelectionSnapshot({
      window: win,
      resolverContext,
      ClipboardEvent: globals.ClipboardEvent,
      DataTransfer: globals.DataTransfer,
    });
    if (!snapshot) {
      if (toolbar.isVisible()) {
        toolbar.hide();
      }
      return;
    }
    toolbar.showCompact(snapshot);
  };

  const scheduleEvaluation = (delayMs: number): void => {
    if (disposed) {
      return;
    }
    clearPendingTimer();
    pendingTimer = win.setTimeout(() => {
      pendingTimer = null;
      evaluateSelection();
    }, delayMs);
  };

  const handleSelectionChange = (): void => {
    if (
      disposed ||
      toolbar.getMode() === "editor" ||
      toolbar.isBusy() ||
      pointerDownActive
    ) {
      return;
    }
    if (pointerDownInsideToolbar) {
      return;
    }
    scheduleEvaluation(SELECTION_CHANGE_DEBOUNCE_MS);
  };

  const handlePointerDown = (event: WebEvent): void => {
    if (disposed) {
      return;
    }
    if (toolbar.containsEventTarget(event)) {
      pointerDownInsideToolbar = true;
      pointerDownActive = false;
      clearPendingTimer();
      return;
    }
    pointerDownInsideToolbar = false;
    pointerDownActive = true;
    clearPendingTimer();
    if (toolbar.isVisible() && !toolbar.isBusy() && !toolbar.hasDraft()) {
      toolbar.hide();
    }
  };

  const resetPointerState = (): void => {
    pointerDownActive = false;
    pointerDownInsideToolbar = false;
  };

  const handleMouseUp = (event: WebEvent): void => {
    if (disposed) {
      return;
    }
    const wasInside = pointerDownInsideToolbar || toolbar.containsEventTarget(event);
    pointerDownInsideToolbar = false;
    pointerDownActive = false;
    if (wasInside || toolbar.getMode() === "editor" || toolbar.isBusy()) {
      return;
    }
    scheduleEvaluation(POINTER_OR_KEY_DEBOUNCE_MS);
  };

  const handleKeyUp = (event: WebEvent): void => {
    if (disposed || toolbar.getMode() === "editor" || toolbar.isBusy()) {
      return;
    }
    const keyEvent = event as WebKeyboardEvent;
    if (isImeComposing(keyEvent) || !isSelectionNavigationKey(keyEvent)) {
      return;
    }
    scheduleEvaluation(POINTER_OR_KEY_DEBOUNCE_MS);
  };

  const handleKeyDown = (event: WebEvent): void => {
    if (disposed || !toolbar.isVisible()) {
      return;
    }
    const keyEvent = event as WebKeyboardEvent;
    if (isImeComposing(keyEvent) || toolbar.isComposing()) {
      return;
    }
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      if (!toolbar.isBusy()) {
        toolbar.hide();
      }
    }
  };

  const handleScroll = (): void => {
    if (disposed || !toolbar.isVisible() || toolbar.isBusy()) {
      return;
    }
    if (toolbar.getMode() === "compact") {
      toolbar.hide();
    }
  };

  const handleResize = (): void => {
    if (disposed || !toolbar.isVisible()) {
      return;
    }
    if (toolbar.getMode() === "editor" || toolbar.isBusy()) {
      toolbar.reposition();
    } else {
      toolbar.hide();
    }
  };

  doc.addEventListener("selectionchange", handleSelectionChange);
  doc.addEventListener("pointerdown", handlePointerDown, true);
  win.addEventListener("mouseup", handleMouseUp, true);
  win.addEventListener("pointercancel", resetPointerState, true);
  win.addEventListener("blur", resetPointerState);
  doc.addEventListener("dragstart", resetPointerState, true);
  doc.addEventListener("contextmenu", resetPointerState, true);
  doc.addEventListener("keyup", handleKeyUp, true);
  doc.addEventListener("keydown", handleKeyDown, true);
  doc.addEventListener("scroll", handleScroll, { capture: true, passive: true });
  win.addEventListener("resize", handleResize);

  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    clearPendingTimer();
    doc.removeEventListener("selectionchange", handleSelectionChange);
    doc.removeEventListener("pointerdown", handlePointerDown, true);
    win.removeEventListener("mouseup", handleMouseUp, true);
    win.removeEventListener("pointercancel", resetPointerState, true);
    win.removeEventListener("blur", resetPointerState);
    doc.removeEventListener("dragstart", resetPointerState, true);
    doc.removeEventListener("contextmenu", resetPointerState, true);
    doc.removeEventListener("keyup", handleKeyUp, true);
    doc.removeEventListener("keydown", handleKeyDown, true);
    doc.removeEventListener("scroll", handleScroll, { capture: true, passive: true });
    win.removeEventListener("resize", handleResize);
    toolbar.dispose();
  };
}
