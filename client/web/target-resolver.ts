import type { PluginWorkspaceLayoutState } from "@getpaseo/plugin/client";
import type { WebElement, WebNode } from "./dom-types";
import { SELECTORS } from "./selectors";

export interface ResolvedWorkspaceDeckId {
  serverId: string;
  workspaceId: string;
}

export interface SelectionTarget {
  serverId: string;
  workspaceId: string;
  agentId: string;
  paneId: string | null;
  chatScrollEl: WebElement;
  deckEntryEl: WebElement;
}

export interface TargetResolverContext {
  getHostId: () => string | null;
  hasAgent: (agentId: string) => boolean;
  getWorkspaceLayout: (workspaceId: string) => {
    get(): PluginWorkspaceLayoutState;
  };
  countVisibleChatScrolls?: (deckEntryEl: WebElement) => number;
}

const ELEMENT_NODE = 1;

export function asElement(node: WebNode | null | undefined): WebElement | null {
  if (!node) {
    return null;
  }
  if (node.nodeType === ELEMENT_NODE) {
    return node as WebElement;
  }
  return node.parentElement ?? null;
}

export function isEditableOrToolbarElement(element: WebElement): boolean {
  if (element.isContentEditable === true) {
    return true;
  }
  if (element.closest(SELECTORS.PLUGIN_TOOLBAR_ROOT)) {
    return true;
  }
  if (element.closest(SELECTORS.EDITABLE)) {
    return true;
  }
  return false;
}

export function parseWorkspaceDeckEntryTestId(
  testId: string | null | undefined,
): ResolvedWorkspaceDeckId | null {
  if (!testId || !testId.startsWith(SELECTORS.WORKSPACE_DECK_PREFIX)) {
    return null;
  }
  const rest = testId.slice(SELECTORS.WORKSPACE_DECK_PREFIX.length);
  const colonIndex = rest.indexOf(":");
  if (colonIndex <= 0 || colonIndex >= rest.length - 1) {
    return null;
  }
  return {
    serverId: rest.slice(0, colonIndex),
    workspaceId: rest.slice(colonIndex + 1),
  };
}

export function parseWorkspacePaneTestId(
  testId: string | null | undefined,
): string | null {
  if (!testId || !testId.startsWith(SELECTORS.WORKSPACE_PANE_PREFIX)) {
    return null;
  }
  const paneId = testId.slice(SELECTORS.WORKSPACE_PANE_PREFIX.length);
  return paneId.length > 0 ? paneId : null;
}

function readAgentIdFromTab(
  layout: PluginWorkspaceLayoutState,
  tabId: string | null,
): string | null {
  if (!tabId) {
    return null;
  }
  const tab = layout.tabs.find((entry) => entry.id === tabId);
  if (!tab || tab.panelId !== SELECTORS.AGENT_PANEL_ID) {
    return null;
  }
  const agentId = tab.params.agentId;
  return typeof agentId === "string" && agentId.length > 0 ? agentId : null;
}

/**
 * Resolves the owning `(serverId, workspaceId, agentId)` for a DOM text
 * selection strictly from verified host `data-testid` attributes, official
 * `client.workspaceLayout(workspaceId).get()`, and `agentDirectory` ownership.
 *
 * Works for unfocused split panes and Explorer agent tabs without React fiber
 * walking or JS bundle scraping.
 */
export function resolveSelectionTarget(
  anchorNode: WebNode | null | undefined,
  focusNode: WebNode | null | undefined,
  context: TargetResolverContext,
): SelectionTarget | null {
  const myHostId = context.getHostId();
  if (!myHostId) {
    return null;
  }

  const anchorEl = asElement(anchorNode);
  const focusEl = asElement(focusNode);
  if (!anchorEl || !focusEl) {
    return null;
  }

  if (
    isEditableOrToolbarElement(anchorEl) ||
    isEditableOrToolbarElement(focusEl)
  ) {
    return null;
  }

  const anchorChat = anchorEl.closest(SELECTORS.CHAT_SCROLL);
  const focusChat = focusEl.closest(SELECTORS.CHAT_SCROLL);
  if (!anchorChat || !focusChat || anchorChat !== focusChat) {
    return null;
  }

  const deckEntryEl = anchorChat.closest(SELECTORS.WORKSPACE_DECK_ENTRY);
  if (!deckEntryEl) {
    return null;
  }

  const parsedDeck = parseWorkspaceDeckEntryTestId(
    deckEntryEl.getAttribute(SELECTORS.TEST_ID_ATTR),
  );
  if (!parsedDeck) {
    return null;
  }

  // Strict multi-host gate: only the owning host's plugin instance responds.
  if (parsedDeck.serverId !== myHostId) {
    return null;
  }

  let layout: PluginWorkspaceLayoutState;
  try {
    layout = context.getWorkspaceLayout(parsedDeck.workspaceId).get();
  } catch {
    return null;
  }

  let agentId: string | null = null;
  let paneId: string | null = null;

  // Path B checked first in case a future layout nests Explorer inside a pane wrapper.
  const explorerEl = anchorChat.closest(SELECTORS.EXPLORER_SIDEBAR);
  if (explorerEl) {
    const explorerPane = layout.panes.find((pane) => pane.kind === "explorer");
    if (!explorerPane) {
      return null;
    }
    paneId = explorerPane.id;
    agentId = readAgentIdFromTab(layout, explorerPane.activeTabId);
    if (!agentId) {
      return null;
    }
  } else {
    // Path A: normal / split pane (works even when the split pane is unfocused).
    const paneEl = anchorChat.closest(SELECTORS.WORKSPACE_PANE);
    if (paneEl) {
      const parsedPaneId = parseWorkspacePaneTestId(
        paneEl.getAttribute(SELECTORS.TEST_ID_ATTR),
      );
      if (!parsedPaneId) {
        return null;
      }
      const pane = layout.panes.find((entry) => entry.id === parsedPaneId);
      if (!pane) {
        return null;
      }
      paneId = pane.id;
      agentId = readAgentIdFromTab(layout, pane.activeTabId);
      if (!agentId) {
        return null;
      }
    } else {
      // Path C: safe fallback only when unambiguously a single main pane & single chat scroll.
      const mainPanes = layout.panes.filter((pane) => pane.kind === "main");
      if (mainPanes.length !== 1) {
        return null;
      }
      if (context.countVisibleChatScrolls) {
        if (context.countVisibleChatScrolls(deckEntryEl) !== 1) {
          return null;
        }
      }
      paneId = mainPanes[0]!.id;
      agentId =
        readAgentIdFromTab(layout, mainPanes[0]!.activeTabId) ??
        readAgentIdFromTab(layout, layout.focusedTabId);
      if (!agentId) {
        return null;
      }
    }
  }

  if (!context.hasAgent(agentId)) {
    return null;
  }

  return {
    serverId: parsedDeck.serverId,
    workspaceId: parsedDeck.workspaceId,
    agentId,
    paneId,
    chatScrollEl: anchorChat,
    deckEntryEl,
  };
}
