import type { PluginWorkspaceLayoutState } from "@getpaseo/plugin/client";
import { describe, expect, it } from "vitest";
import type { WebElement, WebNode } from "../client/web/dom-types";
import { SELECTORS } from "../client/web/selectors";
import {
  parseWorkspaceDeckEntryTestId,
  parseWorkspacePaneTestId,
  resolveSelectionTarget,
  type TargetResolverContext,
} from "../client/web/target-resolver";

interface FakeElementConfig {
  tagName?: string;
  attrs?: Record<string, string>;
  isContentEditable?: boolean;
  parent?: WebElement | null;
}

function makeElement(config: FakeElementConfig = {}): WebElement {
  const attrs = new Map<string, string>(Object.entries(config.attrs ?? {}));
  const tagName = (config.tagName ?? "DIV").toUpperCase();

  const matchesSimpleSelector = (selector: string): boolean => {
    const trimmed = selector.trim();
    if (trimmed === SELECTORS.CHAT_SCROLL) {
      return attrs.get("data-testid") === "agent-chat-scroll";
    }
    if (trimmed === SELECTORS.WORKSPACE_DECK_ENTRY) {
      return (attrs.get("data-testid") ?? "").startsWith(
        SELECTORS.WORKSPACE_DECK_PREFIX,
      );
    }
    if (trimmed === SELECTORS.WORKSPACE_PANE) {
      return (attrs.get("data-testid") ?? "").startsWith(
        SELECTORS.WORKSPACE_PANE_PREFIX,
      );
    }
    if (trimmed === SELECTORS.EXPLORER_SIDEBAR) {
      return attrs.get("data-testid") === "workspace-explorer-sidebar";
    }
    if (trimmed === SELECTORS.PLUGIN_TOOLBAR_ROOT) {
      return attrs.has(SELECTORS.PLUGIN_TOOLBAR_ROOT_ATTR);
    }
    if (trimmed === SELECTORS.EDITABLE) {
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
        return true;
      }
      const ce = attrs.get("contenteditable");
      return ce !== undefined && ce !== "false";
    }
    return false;
  };

  const element: WebElement = {
    nodeType: 1,
    tagName,
    parentElement: config.parent ?? null,
    textContent: null,
    id: "",
    className: "",
    slot: "",
    isContentEditable: config.isContentEditable ?? false,
    shadowRoot: null,
    style: {
      backgroundColor: "",
      color: "",
      cssText: "",
      setProperty() {},
    },
    getAttribute(name: string): string | null {
      return attrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string): void {
      attrs.set(name, value);
    },
    removeAttribute(name: string): void {
      attrs.delete(name);
    },
    closest(selector: string): WebElement | null {
      let current: WebElement | null = element;
      while (current) {
        if (current.matches?.(selector)) {
          return current;
        }
        current = current.parentElement;
      }
      return null;
    },
    matches(selector: string): boolean {
      return matchesSimpleSelector(selector);
    },
    querySelector(): WebElement | null {
      return null;
    },
    querySelectorAll(): ArrayLike<WebElement> {
      return [];
    },
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
    },
    appendChild(node: WebNode): WebNode {
      return node;
    },
    remove() {},
    attachShadow() {
      throw new Error("not implemented in mock");
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };

  return element;
}

function makeTextNode(parent: WebElement): WebNode {
  return {
    nodeType: 3,
    parentElement: parent,
    textContent: "selected text",
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };
}

function makeContext(
  overrides: Partial<TargetResolverContext> & {
    layout?: PluginWorkspaceLayoutState;
    ownedAgents?: readonly string[];
    hostId?: string | null;
  } = {},
): TargetResolverContext {
  const owned = new Set(overrides.ownedAgents ?? ["agt_1", "agt_2", "agt_exp"]);
  const layout: PluginWorkspaceLayoutState = overrides.layout ?? {
    panes: [
      {
        id: "pane_1",
        kind: "main",
        tabIds: ["tab_1"],
        activeTabId: "tab_1",
      },
    ],
    tabs: [
      {
        id: "tab_1",
        paneId: "pane_1",
        panelId: "paseo/agent",
        params: { agentId: "agt_1" },
        locations: ["workspace"],
        title: "Agent 1",
        modified: false,
      },
    ],
    focusedPaneId: "pane_1",
    focusedTabId: "tab_1",
    explorer: { visible: false },
  };

  return {
    getHostId: overrides.getHostId ?? (() => ("hostId" in overrides ? overrides.hostId! : "srv_A")),
    hasAgent: overrides.hasAgent ?? ((id) => owned.has(id)),
    getWorkspaceLayout:
      overrides.getWorkspaceLayout ??
      (() => ({
        get: () => layout,
      })),
    countVisibleChatScrolls: overrides.countVisibleChatScrolls,
  };
}

describe("target-resolver testID parsers", () => {
  it("parses workspace-deck-entry-<serverId>:<workspaceId> strictly", () => {
    expect(parseWorkspaceDeckEntryTestId("workspace-deck-entry-srv_A:ws_123")).toEqual({
      serverId: "srv_A",
      workspaceId: "ws_123",
    });
    expect(parseWorkspaceDeckEntryTestId("workspace-deck-entry-srv_A:ws:with:colon")).toEqual({
      serverId: "srv_A",
      workspaceId: "ws:with:colon",
    });
    expect(parseWorkspaceDeckEntryTestId("workspace-deck-entry-:ws_1")).toBeNull();
    expect(parseWorkspaceDeckEntryTestId("workspace-deck-entry-srv_A:")).toBeNull();
    expect(parseWorkspaceDeckEntryTestId("workspace-deck-entry-missingcolon")).toBeNull();
    expect(parseWorkspaceDeckEntryTestId("other-prefix-srv_A:ws_1")).toBeNull();
    expect(parseWorkspaceDeckEntryTestId(null)).toBeNull();
  });

  it("parses workspace-pane-<paneId>", () => {
    expect(parseWorkspacePaneTestId("workspace-pane-pane_left")).toBe("pane_left");
    expect(parseWorkspacePaneTestId("workspace-pane-")).toBeNull();
    expect(parseWorkspacePaneTestId("other-pane")).toBeNull();
  });
});

describe("resolveSelectionTarget", () => {
  it("resolves a single-pane agent chat selection", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const pane = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane });
    const msg = makeElement({ attrs: { "data-testid": "assistant-message" }, parent: chat });
    const text = makeTextNode(msg);

    const target = resolveSelectionTarget(text, text, makeContext());
    expect(target).not.toBeNull();
    expect(target?.serverId).toBe("srv_A");
    expect(target?.workspaceId).toBe("ws_1");
    expect(target?.agentId).toBe("agt_1");
    expect(target?.paneId).toBe("pane_1");
    expect(target?.chatScrollEl).toBe(chat);
  });

  it("resolves selection inside an UNFOCUSED split pane", () => {
    const layout: PluginWorkspaceLayoutState = {
      panes: [
        { id: "pane_left", kind: "main", tabIds: ["tab_left"], activeTabId: "tab_left" },
        { id: "pane_right", kind: "main", tabIds: ["tab_right"], activeTabId: "tab_right" },
      ],
      tabs: [
        {
          id: "tab_left",
          paneId: "pane_left",
          panelId: "paseo/agent",
          params: { agentId: "agt_1" },
          locations: ["workspace"],
          title: "Left",
          modified: false,
        },
        {
          id: "tab_right",
          paneId: "pane_right",
          panelId: "paseo/agent",
          params: { agentId: "agt_2" },
          locations: ["workspace"],
          title: "Right",
          modified: false,
        },
      ],
      focusedPaneId: "pane_left",
      focusedTabId: "tab_left",
      explorer: { visible: false },
    };

    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const rightPane = makeElement({
      attrs: { "data-testid": "workspace-pane-pane_right" },
      parent: deck,
    });
    const rightChat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: rightPane });
    const text = makeTextNode(rightChat);

    const target = resolveSelectionTarget(text, text, makeContext({ layout }));
    expect(target?.agentId).toBe("agt_2");
    expect(target?.paneId).toBe("pane_right");
  });

  it("resolves an agent tab hosted inside the Explorer sidebar", () => {
    const layout: PluginWorkspaceLayoutState = {
      panes: [
        { id: "pane_main", kind: "main", tabIds: ["tab_main"], activeTabId: "tab_main" },
        { id: "pane_exp", kind: "explorer", tabIds: ["tab_exp"], activeTabId: "tab_exp" },
      ],
      tabs: [
        {
          id: "tab_main",
          paneId: "pane_main",
          panelId: "paseo/agent",
          params: { agentId: "agt_1" },
          locations: ["workspace"],
          title: "Main",
          modified: false,
        },
        {
          id: "tab_exp",
          paneId: "pane_exp",
          panelId: "paseo/agent",
          params: { agentId: "agt_exp" },
          locations: ["explorer"],
          title: "Explorer Agent",
          modified: false,
        },
      ],
      focusedPaneId: "pane_main",
      focusedTabId: "tab_main",
      explorer: { visible: true },
    };

    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const explorer = makeElement({
      attrs: { "data-testid": "workspace-explorer-sidebar" },
      parent: deck,
    });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: explorer });
    const text = makeTextNode(chat);

    const target = resolveSelectionTarget(text, text, makeContext({ layout }));
    expect(target?.agentId).toBe("agt_exp");
    expect(target?.paneId).toBe("pane_exp");
  });

  it("rejects selections belonging to a different connected host", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_B:ws_1" } });
    const pane = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane });
    const text = makeTextNode(chat);

    expect(resolveSelectionTarget(text, text, makeContext({ hostId: "srv_A" }))).toBeNull();
  });

  it("rejects when own hostId is not yet known", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const pane = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane });
    const text = makeTextNode(chat);

    expect(resolveSelectionTarget(text, text, makeContext({ hostId: null }))).toBeNull();
  });

  it("rejects non-agent tabs even inside a valid workspace pane", () => {
    const layout: PluginWorkspaceLayoutState = {
      panes: [{ id: "pane_1", kind: "main", tabIds: ["tab_file"], activeTabId: "tab_file" }],
      tabs: [
        {
          id: "tab_file",
          paneId: "pane_1",
          panelId: "paseo/file",
          params: { path: "README.md" },
          locations: ["workspace"],
          title: "README.md",
          modified: false,
        },
      ],
      focusedPaneId: "pane_1",
      focusedTabId: "tab_file",
      explorer: { visible: false },
    };

    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const pane = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane });
    const text = makeTextNode(chat);

    expect(resolveSelectionTarget(text, text, makeContext({ layout }))).toBeNull();
  });

  it("rejects agent IDs not owned by agentDirectory", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const pane = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane });
    const text = makeTextNode(chat);

    expect(
      resolveSelectionTarget(text, text, makeContext({ ownedAgents: ["agt_other"] })),
    ).toBeNull();
  });

  it("rejects cross-pane selections, editable inputs, and toolbar-internal selections", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const pane1 = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const pane2 = makeElement({ attrs: { "data-testid": "workspace-pane-pane_2" }, parent: deck });
    const chat1 = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane1 });
    const chat2 = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane2 });

    expect(
      resolveSelectionTarget(makeTextNode(chat1), makeTextNode(chat2), makeContext()),
    ).toBeNull();

    const editable = makeElement({ tagName: "DIV", attrs: { contenteditable: "true" }, parent: chat1 });
    expect(resolveSelectionTarget(editable, editable, makeContext())).toBeNull();

    const toolbarRoot = makeElement({
      attrs: { [SELECTORS.PLUGIN_TOOLBAR_ROOT_ATTR]: "true" },
      parent: chat1,
    });
    expect(resolveSelectionTarget(toolbarRoot, toolbarRoot, makeContext())).toBeNull();
  });

  it("uses Path C fallback only when there is unambiguously 1 main pane and 1 visible chat scroll", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: deck });
    const text = makeTextNode(chat);

    // Allowed when 1 main pane and 1 visible chat scroll.
    expect(
      resolveSelectionTarget(
        text,
        text,
        makeContext({ countVisibleChatScrolls: () => 1 }),
      )?.agentId,
    ).toBe("agt_1");

    // Still resolves the single main pane's active agent tab even if Explorer holds focus.
    const explorerFocusedLayout: PluginWorkspaceLayoutState = {
      panes: [
        { id: "pane_1", kind: "main", tabIds: ["tab_1"], activeTabId: "tab_1" },
        { id: "pane_exp", kind: "explorer", tabIds: ["tab_file"], activeTabId: "tab_file" },
      ],
      tabs: [
        {
          id: "tab_1",
          paneId: "pane_1",
          panelId: "paseo/agent",
          params: { agentId: "agt_1" },
          locations: ["workspace"],
          title: "Agent 1",
          modified: false,
        },
        {
          id: "tab_file",
          paneId: "pane_exp",
          panelId: "paseo/file",
          params: { path: "README.md" },
          locations: ["explorer"],
          title: "README.md",
          modified: false,
        },
      ],
      focusedPaneId: "pane_exp",
      focusedTabId: "tab_file",
      explorer: { visible: true },
    };
    expect(
      resolveSelectionTarget(
        text,
        text,
        makeContext({
          layout: explorerFocusedLayout,
          countVisibleChatScrolls: () => 1,
        }),
      )?.agentId,
    ).toBe("agt_1");

    // Rejected when multiple chat scrolls are visible.
    expect(
      resolveSelectionTarget(
        text,
        text,
        makeContext({ countVisibleChatScrolls: () => 2 }),
      ),
    ).toBeNull();

    // Rejected when multiple main panes exist without workspace-pane ancestor.
    const multiPaneLayout: PluginWorkspaceLayoutState = {
      panes: [
        { id: "pane_1", kind: "main", tabIds: ["tab_1"], activeTabId: "tab_1" },
        { id: "pane_2", kind: "main", tabIds: ["tab_2"], activeTabId: "tab_2" },
      ],
      tabs: [
        {
          id: "tab_1",
          paneId: "pane_1",
          panelId: "paseo/agent",
          params: { agentId: "agt_1" },
          locations: ["workspace"],
          title: "1",
          modified: false,
        },
        {
          id: "tab_2",
          paneId: "pane_2",
          panelId: "paseo/agent",
          params: { agentId: "agt_2" },
          locations: ["workspace"],
          title: "2",
          modified: false,
        },
      ],
      focusedPaneId: "pane_1",
      focusedTabId: "tab_1",
      explorer: { visible: false },
    };
    expect(
      resolveSelectionTarget(
        text,
        text,
        makeContext({ layout: multiPaneLayout, countVisibleChatScrolls: () => 1 }),
      ),
    ).toBeNull();
  });

  it("handles workspaceLayout().get() throwing cleanly", () => {
    const deck = makeElement({ attrs: { "data-testid": "workspace-deck-entry-srv_A:ws_1" } });
    const pane = makeElement({ attrs: { "data-testid": "workspace-pane-pane_1" }, parent: deck });
    const chat = makeElement({ attrs: { "data-testid": "agent-chat-scroll" }, parent: pane });
    const text = makeTextNode(chat);

    const ctx = makeContext({
      getWorkspaceLayout: () => ({
        get() {
          throw new Error("workspace unavailable");
        },
      }),
    });
    expect(resolveSelectionTarget(text, text, ctx)).toBeNull();
  });
});
