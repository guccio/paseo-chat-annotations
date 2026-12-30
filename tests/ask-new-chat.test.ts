import type { PaseoAgent, PaseoAgentConfig } from "@getpaseo/client";
import type {
  PluginTabLocation,
  PluginTabPlacement,
  PluginWorkspaceLayoutState,
} from "@getpaseo/plugin/client";
import { describe, expect, it, vi } from "vitest";
import { askInNewChat, type AskInNewChatDeps } from "../client/ask-new-chat";
import type {
  WebDocument,
  WebElement,
  WebEvent,
  WebNode,
  WebShadowRoot,
  WebWindow,
} from "../client/web/dom-types";
import type { SelectionSnapshot } from "../client/web/selection";
import {
  createSelectionToolbar,
  type ToolbarTranslateFn,
} from "../client/web/toolbar";

function makeAgent(overrides: Partial<PaseoAgent> = {}): PaseoAgent {
  return {
    id: "agent-src",
    provider: "claude",
    cwd: "/repo",
    workspaceId: "ws-1",
    model: "claude-sonnet-4-5",
    currentModeId: "plan",
    thinkingOptionId: "high",
    availableModes: [],
    pendingPermissions: [],
    persistence: null,
    capabilities: {} as PaseoAgent["capabilities"],
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    lastUserMessageAt: null,
    status: "idle",
    title: "Source chat",
    labels: {},
    ...overrides,
  };
}

interface MockDepsOptions {
  agent?: PaseoAgent | null;
  newAgentId?: string;
  listModels?: ReturnType<typeof vi.fn>;
  layoutState?: PluginWorkspaceLayoutState;
  openResult?: PluginTabLocation;
  moveResult?: PluginTabLocation;
  openError?: Error;
  moveError?: Error;
  focusError?: Error;
  createError?: Error;
}

function makeDeps(options: MockDepsOptions = {}) {
  const agent = options.agent === undefined ? makeAgent() : options.agent;
  const newAgentId = options.newAgentId ?? "agent-new";
  const create = options.createError
    ? vi.fn(async (_opts: { config: PaseoAgentConfig; prompt?: string }) => {
        throw options.createError;
      })
    : vi.fn(async (_opts: { config: PaseoAgentConfig; prompt?: string }) => ({
        id: newAgentId,
      }));
  const ref = vi.fn((_workspaceId: string) => ({
    agents: { create },
  }));

  const defaultLayoutState: PluginWorkspaceLayoutState = {
    panes: [
      {
        id: "pane-1",
        kind: "main",
        tabIds: ["tab-src"],
        activeTabId: "tab-src",
      },
    ],
    tabs: [
      {
        id: "tab-src",
        paneId: "pane-1",
        panelId: "paseo/agent",
        params: { agentId: "agent-src" },
        locations: ["workspace"],
        title: "Source",
        modified: false,
      },
    ],
    focusedPaneId: "pane-1",
    focusedTabId: "tab-src",
    explorer: { visible: false },
  };

  const open = vi.fn(
    (
      _target: { panelId: string; params?: Record<string, string | number | undefined> },
      _opts?: { placement?: PluginTabPlacement },
    ): PluginTabLocation => {
      if (options.openError) {
        throw options.openError;
      }
      return options.openResult ?? { tabId: "tab-new", paneId: "pane-2" };
    },
  );
  const move = vi.fn(
    (_tabId: string, _placement: PluginTabPlacement): PluginTabLocation => {
      if (options.moveError) {
        throw options.moveError;
      }
      return options.moveResult ?? { tabId: "tab-new", paneId: "pane-2" };
    },
  );
  const focus = vi.fn((_tabId: string) => {
    if (options.focusError) {
      throw options.focusError;
    }
  });
  const workspaceLayout = vi.fn((_workspaceId: string) => ({
    get: () => options.layoutState ?? defaultLayoutState,
    open,
    move,
    focus,
  }));

  const deps = {
    client: {
      paseo: {
        workspaces: { ref },
        ...(options.listModels
          ? { providers: { listModels: options.listModels } }
          : {}),
      },
      workspaceLayout,
    },
    agentDirectory: {
      getAgent: vi.fn((id: string) => (agent && agent.id === id ? agent : null)),
    },
  } as unknown as AskInNewChatDeps;

  return { deps, ref, create, workspaceLayout, open, move, focus };
}

describe("askInNewChat", () => {
  it("inherits provider/model, modeId, and thinkingOptionId and opens beside", async () => {
    const { deps, ref, create, open, move, focus } = makeDeps();

    const result = await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "line 1\nline 2",
      comment: "Why does this happen?",
    });

    expect(ref).toHaveBeenCalledWith("ws-1");
    expect(create).toHaveBeenCalledWith({
      config: {
        provider: "claude/claude-sonnet-4-5",
        modeId: "plan",
        thinkingOptionId: "high",
      },
      prompt: "> line 1\n> line 2\n\nWhy does this happen?",
    });
    expect(open).toHaveBeenCalledWith(
      { panelId: "paseo/agent", params: { agentId: "agent-new" } },
      { placement: { type: "beside" } },
    );
    expect(move).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    expect(result).toEqual({
      agentId: "agent-new",
      tabId: "tab-new",
      paneId: "pane-2",
    });
  });

  it("formats a pure quote when comment is empty", async () => {
    const { deps, create } = makeDeps();

    await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "const x = 1;",
      comment: "   ",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: "> const x = 1;",
      }),
    );
  });

  it("omits null, undefined, or blank modeId and thinkingOptionId", async () => {
    const { deps, create } = makeDeps({
      agent: makeAgent({
        currentModeId: null,
        thinkingOptionId: "   ",
      }),
    });

    await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "hello",
      comment: "explain",
    });

    const callConfig = create.mock.calls[0]?.[0].config;
    expect(callConfig).toEqual({ provider: "claude/claude-sonnet-4-5" });
    expect("modeId" in callConfig!).toBe(false);
    expect("thinkingOptionId" in callConfig!).toBe(false);
  });

  it("falls back to runtimeInfo.model when agent.model is null", async () => {
    const { deps, create } = makeDeps({
      agent: makeAgent({
        model: null,
        runtimeInfo: {
          provider: "claude",
          sessionId: "sess-1",
          model: "claude-opus-4-1",
        },
      }),
    });

    await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "hello",
      comment: "",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          provider: "claude/claude-opus-4-1",
        }),
      }),
    );
  });

  it("falls back to providers.listModels default model when agent has no model", async () => {
    const listModels = vi.fn(async () => ({
      provider: "codex",
      models: [
        { provider: "codex", id: "gpt-5-mini", label: "Mini", isSelectable: true },
        {
          provider: "codex",
          id: "gpt-5",
          label: "GPT-5",
          isDefault: true,
          isSelectable: true,
        },
      ],
    }));
    const { deps, create } = makeDeps({
      agent: makeAgent({
        provider: "codex",
        model: null,
        currentModeId: null,
        thinkingOptionId: undefined,
      }),
      listModels,
    });

    await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "hello",
      comment: "check",
    });

    expect(listModels).toHaveBeenCalledWith("codex", { cwd: "/repo" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        config: { provider: "codex/gpt-5" },
      }),
    );
  });

  it("preserves model ids that contain slashes", async () => {
    const { deps, create } = makeDeps({
      agent: makeAgent({
        provider: "openrouter",
        model: "anthropic/claude-3.5-sonnet",
      }),
    });

    await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "q",
      comment: "c",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          provider: "openrouter/anthropic/claude-3.5-sonnet",
        }),
      }),
    );
  });

  it("moves and focuses the tab beside when Paseo auto-created it in the original pane", async () => {
    const { deps, open, move, focus } = makeDeps({
      openResult: { tabId: "tab-new", paneId: "pane-1" },
      moveResult: { tabId: "tab-new", paneId: "pane-2" },
    });

    const result = await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "hello",
      comment: "follow up",
    });

    expect(open).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledWith("tab-new", { type: "beside" });
    expect(focus).toHaveBeenCalledWith("tab-new");
    expect(result).toEqual({
      agentId: "agent-new",
      tabId: "tab-new",
      paneId: "pane-2",
    });
  });

  it("moves when open lands in an unfocused source split pane", async () => {
    const splitState: PluginWorkspaceLayoutState = {
      panes: [
        { id: "pane-1", kind: "main", tabIds: ["tab-1"], activeTabId: "tab-1" },
        { id: "pane-2", kind: "main", tabIds: ["tab-src"], activeTabId: "tab-src" },
      ],
      tabs: [
        {
          id: "tab-1",
          paneId: "pane-1",
          panelId: "paseo/agent",
          params: { agentId: "agent-other" },
          locations: ["workspace"],
          title: "Other",
          modified: false,
        },
        {
          id: "tab-src",
          paneId: "pane-2",
          panelId: "paseo/agent",
          params: { agentId: "agent-src" },
          locations: ["workspace"],
          title: "Source",
          modified: false,
        },
      ],
      focusedPaneId: "pane-1",
      focusedTabId: "tab-1",
      explorer: { visible: false },
    };

    const { deps, move, focus } = makeDeps({
      layoutState: splitState,
      openResult: { tabId: "tab-new", paneId: "pane-2" },
      moveResult: { tabId: "tab-new", paneId: "pane-3" },
    });

    await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "hello",
      comment: "",
    });

    expect(move).toHaveBeenCalledWith("tab-new", { type: "beside" });
    expect(focus).toHaveBeenCalledWith("tab-new");
  });

  it("does not call move on compact/phone layout where paneId is null", async () => {
    const { deps, move } = makeDeps({
      openResult: { tabId: "tab-new", paneId: null },
    });

    const result = await askInNewChat(deps, {
      agentId: "agent-src",
      workspaceId: "ws-1",
      quote: "hello",
      comment: "",
    });

    expect(move).not.toHaveBeenCalled();
    expect(result).toEqual({
      agentId: "agent-new",
      tabId: "tab-new",
      paneId: null,
    });
  });

  it("swallows layout open/move errors after the new agent is created", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const openFail = makeDeps({ openError: new Error("layout boom") });
      const res1 = await askInNewChat(openFail.deps, {
        agentId: "agent-src",
        workspaceId: "ws-1",
        quote: "hello",
        comment: "",
      });
      expect(res1).toEqual({ agentId: "agent-new", tabId: null, paneId: null });

      const moveFail = makeDeps({
        openResult: { tabId: "tab-new", paneId: "pane-1" },
        moveError: new Error("move boom"),
      });
      const res2 = await askInNewChat(moveFail.deps, {
        agentId: "agent-src",
        workspaceId: "ws-1",
        quote: "hello",
        comment: "",
      });
      expect(res2).toEqual({
        agentId: "agent-new",
        tabId: "tab-new",
        paneId: "pane-1",
      });
      expect(warnSpy).toHaveBeenCalledTimes(2);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("throws when source agent is missing, model cannot be resolved, or input is empty", async () => {
    const missingAgent = makeDeps({ agent: null });
    await expect(
      askInNewChat(missingAgent.deps, {
        agentId: "agent-src",
        workspaceId: "ws-1",
        quote: "hello",
        comment: "",
      }),
    ).rejects.toThrow(/no longer available/);

    const missingModel = makeDeps({
      agent: makeAgent({ model: null }),
      listModels: vi.fn(async () => ({ provider: "claude", models: [] })),
    });
    await expect(
      askInNewChat(missingModel.deps, {
        agentId: "agent-src",
        workspaceId: "ws-1",
        quote: "hello",
        comment: "",
      }),
    ).rejects.toThrow(/Cannot determine model/);

    const emptyInput = makeDeps();
    await expect(
      askInNewChat(emptyInput.deps, {
        agentId: "agent-src",
        workspaceId: "ws-1",
        quote: "   ",
        comment: "  ",
      }),
    ).rejects.toThrow(/without a quote or comment/);
  });
});

interface FakeEl extends WebElement {
  parentElement: WebElement | null;
  isConnected: boolean;
  shadowRoot: WebShadowRoot | null;
  children: FakeEl[];
  attrs: Map<string, string>;
  listeners: Map<string, Array<(event: WebEvent) => void>>;
  value?: string;
  type?: string;
  disabled?: boolean;
  emit(type: string, event?: Partial<WebEvent>): void;
}

function makeFakeElement(tagName: string): FakeEl {
  const attrs = new Map<string, string>();
  const styles = new Map<string, string>();
  const listeners = new Map<string, Array<(event: WebEvent) => void>>();
  const children: FakeEl[] = [];

  const el: FakeEl = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    parentElement: null,
    textContent: "",
    id: "",
    className: "",
    slot: "",
    isContentEditable: false,
    shadowRoot: null,
    isConnected: true,
    children,
    attrs,
    listeners,
    style: {
      backgroundColor: "",
      color: "",
      cssText: "",
      setProperty(name: string, value: string) {
        styles.set(name, value);
      },
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    removeAttribute(name: string) {
      attrs.delete(name);
    },
    closest() {
      return null;
    },
    matches() {
      return false;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 120, bottom: 36, width: 120, height: 36 };
    },
    appendChild(node: WebNode) {
      const child = node as FakeEl;
      child.parentElement = el;
      children.push(child);
      return node;
    },
    remove() {
      el.isConnected = false;
    },
    attachShadow(): WebShadowRoot {
      const shadowRoot: WebShadowRoot = {
        host: el,
        innerHTML: "",
        appendChild(node: WebNode) {
          return el.appendChild(node);
        },
        querySelector() {
          return null;
        },
        contains(node: WebNode | null) {
          return children.includes(node as FakeEl);
        },
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {
          return true;
        },
      };
      el.shadowRoot = shadowRoot;
      return shadowRoot;
    },
    addEventListener(type: string, listener: (event: WebEvent) => void) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    removeEventListener(type: string, listener: (event: WebEvent) => void) {
      const list = listeners.get(type) ?? [];
      listeners.set(
        type,
        list.filter((item) => item !== listener),
      );
    },
    dispatchEvent() {
      return true;
    },
    emit(type: string, overrides: Partial<WebEvent> = {}) {
      const event: WebEvent = {
        type,
        target: el,
        defaultPrevented: false,
        bubbles: true,
        cancelable: true,
        preventDefault() {},
        stopPropagation() {},
        ...overrides,
      };
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
  };

  return el;
}

function collectByTag(root: FakeEl, tagName: string): FakeEl[] {
  const result: FakeEl[] = [];
  const target = tagName.toUpperCase();
  for (const child of root.children) {
    if (child.tagName === target) {
      result.push(child);
    }
    result.push(...collectByTag(child, target));
  }
  return result;
}

describe("createSelectionToolbar ask-in-new-chat flow", () => {
  function setupToolbar(options: {
    onSubmitAnnotation?: () => Promise<void>;
    onAskInNewChat?: (input: {
      snapshot: SelectionSnapshot;
      comment: string;
    }) => Promise<void>;
  }) {
    const body = makeFakeElement("body");
    const doc = {
      body,
      documentElement: null,
      createElement: (tag: string) => makeFakeElement(tag),
      addEventListener() {},
      removeEventListener() {},
    } as unknown as WebDocument;

    const win = {
      innerWidth: 1200,
      innerHeight: 800,
      getSelection: () => null,
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
    } as unknown as WebWindow;

    const tCalls: Array<{ key: string; options?: unknown }> = [];
    const t: ToolbarTranslateFn = ((key: string, opts?: unknown) => {
      tCalls.push({ key, options: opts });
      if (opts && typeof opts === "object" && "message" in opts) {
        return `${key}:${String((opts as { message: string }).message)}`;
      }
      return key;
    }) as ToolbarTranslateFn;

    const controller = createSelectionToolbar({
      document: doc,
      window: win,
      getHostId: () => "host-1",
      t,
      onSubmitAnnotation: options.onSubmitAnnotation ?? (async () => {}),
      onAskInNewChat: options.onAskInNewChat,
    });

    const snapshot: SelectionSnapshot = {
      target: {
        serverId: "host-1",
        workspaceId: "ws-1",
        paneId: "pane-1",
        agentId: "agent-src",
        deckEntryEl: makeFakeElement("div"),
        chatScrollEl: makeFakeElement("div"),
      },
      role: "assistant",
      quote: "Quoted passage",
      anchorRect: {
        top: 100,
        left: 200,
        right: 360,
        bottom: 124,
        width: 160,
        height: 24,
      },
    };

    controller.showCompact(snapshot);
    const hostEl = body.children[0]!;
    const buttons = collectByTag(hostEl, "button");
    const textarea = collectByTag(hostEl, "textarea")[0]!;
    const errorBanner = hostEl.children
      .flatMap((c) => collectByTag(c, "div"))
      .find((d) => d.getAttribute("role") === "alert")!;

    // DOM order: [0] compact Comment, [1] compact Ask, [2] editor Ask, [3] Cancel, [4] Add
    return {
      controller,
      tCalls,
      snapshot,
      compactCommentBtn: buttons[0]!,
      compactAskBtn: buttons[1]!,
      editorAskBtn: buttons[2]!,
      cancelBtn: buttons[3]!,
      submitBtn: buttons[4]!,
      textarea,
      errorBanner,
    };
  }

  it("shows toolbar.askingInNewChat (not toolbar.adding) while ask is in flight and reports toolbar.errors.askFailed", async () => {
    let rejectAsk!: (error: Error) => void;
    const onAskInNewChat = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectAsk = reject;
        }),
    );

    const ui = setupToolbar({ onAskInNewChat });
    ui.compactAskBtn.emit("click");

    expect(ui.controller.isBusy()).toBe(true);
    expect(ui.compactAskBtn.textContent).toBe("toolbar.askingInNewChat");
    expect(ui.editorAskBtn.textContent).toBe("toolbar.askingInNewChat");
    expect(ui.submitBtn.textContent).toBe("toolbar.add");
    expect(ui.compactAskBtn.disabled).toBe(true);
    expect(ui.submitBtn.disabled).toBe(true);

    rejectAsk(new Error("daemon offline"));
    await Promise.resolve();
    await Promise.resolve();

    expect(ui.controller.isBusy()).toBe(false);
    expect(ui.controller.getMode()).toBe("editor");
    expect(ui.errorBanner.getAttribute("data-visible")).toBe("true");
    expect(ui.errorBanner.textContent).toBe(
      "toolbar.errors.askFailed:daemon offline",
    );
    expect(
      ui.tCalls.some((call) => call.key === "toolbar.errors.addFailed"),
    ).toBe(false);
    expect(ui.compactAskBtn.textContent).toBe("toolbar.askInNewChat");
  });

  it("preserves editor draft and hasDraft() when ask fails in editor mode", async () => {
    const onAskInNewChat = vi.fn(async () => {
      throw new Error("create failed");
    });

    const ui = setupToolbar({ onAskInNewChat });
    ui.compactCommentBtn.emit("click");
    ui.textarea.value = "  Follow-up question  ";
    expect(ui.controller.hasDraft()).toBe(true);

    ui.editorAskBtn.emit("click");
    await Promise.resolve();
    await Promise.resolve();

    expect(onAskInNewChat).toHaveBeenCalledWith({
      snapshot: ui.snapshot,
      comment: "Follow-up question",
    });
    expect(ui.controller.getMode()).toBe("editor");
    expect(ui.controller.hasDraft()).toBe(true);
    expect(ui.textarea.value).toBe("  Follow-up question  ");
    expect(ui.errorBanner.textContent).toBe(
      "toolbar.errors.askFailed:create failed",
    );
  });

  it("guards against stale in-flight ask completion and never calls t() during dispose", async () => {
    let resolveAsk!: () => void;
    const onAskInNewChat = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAsk = resolve;
        }),
    );

    const ui = setupToolbar({ onAskInNewChat });
    ui.compactAskBtn.emit("click");
    const callsBeforeDispose = ui.tCalls.length;

    ui.controller.dispose();
    expect(ui.tCalls.length).toBe(callsBeforeDispose);

    resolveAsk();
    await Promise.resolve();
    await Promise.resolve();
    expect(ui.tCalls.length).toBe(callsBeforeDispose);
  });
});
