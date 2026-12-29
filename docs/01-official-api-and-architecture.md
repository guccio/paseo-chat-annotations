# Locked Architecture & Paseo `0.23.0` API Contract

Last verified: `2026-12-29` against `@getpaseo/plugin@0.23.0`, `@getpaseo/client@0.23.0`, `https://paseo.sh/docs/reference/plugins.md`, and local Paseo `0.23.0` Desktop/daemon.

> **Truthfulness legend:**
> - **Verified fact**: Confirmed directly against `@getpaseo/plugin@0.23.0` `.d.ts`, `paseo.sh/docs/reference/plugins.md`, or local `0.23.0` runtime artifacts.
> - **Locked decision**: Finalized architectural choice for implementation.
> - **Pending user sign-off**: Product UX preference with a recommended default; confirm before locking final UX behavior.

---

## 1. Plugin Identity & Manifest (Locked Decision)

| Field | Locked Value | Notes |
| --- | --- | --- |
| `id` | `"chat-annotations"` | Clean lowercase-hyphen ID for CLI (`paseo plugin reload chat-annotations`) and future registry slug |
| `name` | `"Chat Annotations"` | Display name in Settings → Plugins (`translations["zh-CN"].name`: `"聊天注释"`) |
| `description` | `"Select text in agent chats to attach comments, send with your next prompt, or ask in a new chat."` | Localized in `zh-CN` |
| `requirements` | `{ "paseo": ">=0.23.0" }` | Verified: uses `server.dataDir`, `server.host`, `defineTranslations`, `addComposerPillItem`, `addAttachmentSource`, `client.composers()`, `client.workspaceLayout()`, and RPC `permissions` — all verified live in `0.23.0` |
| License | `MIT` | Standard permissive license; record any MIT-derived design/algorithm attribution in `NOTICE.md` if reused |

---

## 2. Official Paseo `0.23.0` APIs Used (Verified Facts)

| Capability | Exact Verified `0.23.0` API | Source Verified |
| --- | --- | --- |
| Host identity (server) | `server.host` (`{ id: string; label: string }`) | `@getpaseo/plugin@0.23.0` `dist/server/contracts.d.ts` |
| Persistent plugin storage | `server.dataDir` (`<PASEO_HOME>/plugin-data/<pluginId>`, pre-created, survives reload/disable/remove) | `dist/server/contracts.d.ts` + `app.asar` |
| Typed RPC with RBAC | `defineRpc({ name, permissions, input, output })` + `server.handle(...)` + `client.rpc(...)` / `useRpc(...)` | `dist/rpc.d.ts` |
| Owned agent directory | `client.paseo.agents.list({ subscribe: {} })` | `@getpaseo/client@0.23.0` `dist/index.d.ts` |
| Workspace pane/tab layout | `client.workspaceLayout(workspaceId).get()` / `.open({ panelId: "paseo/agent", params: { agentId } }, { placement })` | `dist/client/workspace-layout.d.ts` |
| Composer read/write/attachments | `client.composers({ agentId })` / `useComposers({ agentId })` → `prompt`, `insertText`, `focus`, `attachments`, `addAttachment`, `removeAttachment` | `dist/client/composer.d.ts` |
| Native attachment source | `defineAttachmentSource({ id, title, icon, pickerTitle, searchPlaceholder, search })` + `client.addAttachmentSource(...)` | `dist/attachments.d.ts` + `index-*.js` `@8020741` |
| Composer pill + popover | `client.addComposerPillItem({ id, title, Component })` + `<ComposerPill />` + `openPopover(Content)` (`PluginComposerPillPopoverProps`) | `dist/client/contracts.d.ts` + `dist/client/ui.d.ts` |
| Direct send ("Send now") | `paseo.agents.ref(agentId).send(text, { activeTurnBehavior: "queue" })` *(fallback without option if older host rejects)* | `@getpaseo/client@0.23.0` `dist/daemon-client-core.d.ts` |
| Ask in new chat | `paseo.workspaces.ref(workspaceId).agents.create({ config, prompt })` + `client.workspaceLayout(workspaceId).open(...)` | `@getpaseo/client@0.23.0` `dist/index.d.ts` |
| Runtime i18n | `defineTranslations({ resources: { en, "zh-CN": zhCN } })` + `useTranslation(messages)` + `client.i18n.t(messages, key)` | `dist/client/translations.d.ts` + `index-*.js` |
| Error feedback | `useToast()` in React surfaces (and clean inline error banner in web toolbar) | `dist/client/ui.d.ts` |

---

## 3. Core Architecture Decisions

### 3.1 Delivery & Send Model — **Refined Option C (Dual-Surface Hybrid)** (Locked Decision)

Why pure Option A and pure Option B were both rejected during Stage 0 audit:
- **Why pure Option A fails**: Verified in `0.23.0` `index-*.js` (`@12954326`, `@8057242`) that clicking a `plugin_resource` attachment chip in the composer tray ALWAYS invokes `openExternalUrl(item.url)` (cannot open an edit popover), `PluginAttachmentItem` requires a valid `url: z.url()`, and `addAttachment` deduplicates by `item.id` without updating in place.
- **Why pure Option B is inferior UX**: Keeping annotations only in a pill popover breaks the primary Codex/Cursor mental model — typing a prompt and pressing native **Enter / Send** would silently leave annotations behind unless the user remembers to click "Send now" inside the pill popover.

**Locked Hybrid Design (Refined Option C):**

1. **Authoritative Store (Daemon + Client Mirror)**:
   - Pending annotations per `agentId` are persisted in `path.join(server.dataDir, "annotations.json")` via daemon RPCs and mirrored in a reactive client store (`client/annotation-store.ts`).
2. **Native Enter / Send Integration (`addAttachmentSource` + `composer.addAttachment`)**:
   - Register one attachment source `id: "chat-annotations"` (`icon: "MessageSquareQuote"`).
   - Its `search` RPC returns saved annotations for the current host (so mobile/native users can also search/attach saved annotations via the composer `+` menu).
   - Whenever an annotation is created or edited for `agentId`, `client/composer-sync.ts` syncs it into `client.composers({ agentId })` using `composer.addAttachment(...)` (on edit: `removeAttachment` then `addAttachment`, since `addAttachment` deduplicates without replacing).
   - `item.url` is set to the officially documented navigable in-app URL `paseo://h/${encodeURIComponent(hostId)}/agent/${encodeURIComponent(agentId)}` (passes `z.url()`, never opens an external browser if clicked).
   - On native **Enter / Send**, Paseo's `pluginResourceAttachmentToAgentAttachment` converts each attachment to `{ type: "text", mimeType: "text/plain", title, text, externalResource }`, sends it cleanly with the user's typed message, renders a native attachment pill on the user message bubble, and clears the composer tray automatically.
   - **Zero-Race Composer Reconciliation State Machine**:
     - Track `syncedToComposerIds: Map<agentId, Set<itemId>>` and `mutatingKeys: Set<string>` in memory.
     - On initial load / reconnect: if the daemon store has pending annotations that are NOT yet in `composer.attachments`, **re-attach** them to `composer` (never treat initial empty composer state as a deletion!).
     - Only when an `itemId` that WAS confirmed present in `composer.attachments` transitions from `present → absent` (and is NOT inside a local `mutatingKeys` edit window) — whether caused by the user pressing native **Enter / Send** OR clicking `×` on the composer chip — remove that annotation from the daemon store!
3. **Management & Power-Action Surface (`addComposerPillItem`)**:
   - Mounts a declarative `<ComposerPill icon="MessageSquareQuote" label={...} />` above the composer whenever `pendingCount > 0` (returns `null` when `0`, leaving no gap).
   - Clicking the pill opens a cross-platform React Native popover (`PluginComposerPillPopoverProps`) with:
     - Scrollable list (`ScrollView` from `@getpaseo/plugin/client/ui`) showing quote preview + comment for each pending annotation.
     - Inline comment **Edit** (persists via RPC and re-syncs composer attachment), **Delete** single item, and **Clear all**.
     - **"Send now"** button: calls `paseo.agents.ref(agentId).send(formattedText, { activeTurnBehavior: "queue" })` (one-click send when the user has no extra prompt to type; if the user already typed text in `composer.prompt`, combines `composer.prompt` + annotations and clears `composer.setPrompt("")`, then clears attachments & pending store).
     - **"Insert as text"** fallback button: calls `composer.insertText(formattedText)` + removes synced attachments + `await composer.focus()` for users who want raw Markdown directly inside the prompt editor.

> **Pending User Sign-Off #1 (Attachment Chip Granularity):**
> - **Default (Recommended):** **1 composer attachment chip per annotation** (`identifier: "#1"`, `title: comment || quoteSnippet`). Lets users see each comment chip directly in the composer tray and dismiss individual ones with `×` (Paseo's `CompactAttachments` auto-collapses when many chips accumulate).
> - **Alternative:** **1 aggregated bundle chip per agent** (`identifier: "×N"`, `title: "N chat annotations"`). Ultra-minimal tray, but individual removal requires opening the pill popover.

---

### 3.2 Multi-Host & Split-Pane Ownership Resolution — **Zero-Fiber Deterministic Algorithm** (Locked Decision)

Because all connected hosts' client plugin bundles execute inside the same desktop/browser window, every installation runs a strict ownership gate before showing any UI:

1. **Know own `hostId`**: On client startup, call `annotations.hostInfo` RPC (which returns `server.host` = `{ id, label }`). Also subscribe to `client.paseo.agents.list({ subscribe: {} })` to maintain a live `Map<agentId, PaseoAgent>` of agents owned by this host (providing `workspaceId`, `provider`, `model`, `currentModeId`, `thinkingOptionId`).
2. **Resolve DOM selection target (`client/web/target-resolver.ts`)** — ZERO `__reactFiber$`, ZERO `__r`:
   - Confirm selection anchor & focus are inside the same `[data-testid="agent-chat-scroll"]` container (and not inside editable inputs/composers or our own shadow root).
   - Walk up to nearest `[data-testid^="workspace-deck-entry-"]` → parse `serverId` and `workspaceId` (split on the first `:` after the prefix `workspace-deck-entry-`).
   - **Host Gate**: If `serverId !== myHostId`, return `null` immediately. Only the owning host's plugin instance proceeds!
   - **Pane → Agent Resolution via Official `client.workspaceLayout(workspaceId).get()`**:
     - Path A (Normal / Split Pane — works even in an *unfocused* split pane!): Find ancestor `[data-testid^="workspace-pane-"]` → strip prefix to get `paneId` → find `pane = layout.panes.find(p => p.id === paneId)` → find `tab = layout.tabs.find(t => t.id === pane.activeTabId)` → if `tab?.panelId === "paseo/agent"` and `typeof tab.params.agentId === "string"`, use `tab.params.agentId`.
     - Path B (Explorer Agent Tab): If ancestor matches `[data-testid="workspace-explorer-sidebar"]`, find `pane = layout.panes.find(p => p.kind === "explorer")` → resolve its `activeTabId` the same way.
     - Path C (Safe Fallback for future DOM layout shifts): Check `layout.tabs.find(t => t.id === layout.focusedTabId)` — ONLY if that single workspace has exactly one visible `agent-chat-scroll` or `layout.panes.filter(p => p.kind === "main").length === 1`. Never guess blindly across split panes!
   - **Final Ownership Verification**: Confirm `agentDirectory.has(agentId)` (owned by this host). If unknown or archived, abort cleanly.

---

### 3.3 Minimal Isolated DOM Boundary (`client/web/`) (Locked Decision)

- **No `"DOM"` in `tsconfig.json` and no `/// <reference lib="dom" />`**.
- All browser/DOM code lives exclusively under `client/web/`:
  - `client/web/dom-types.ts` — narrow structural interfaces for only the DOM APIs we actually use (`Document`, `Selection`, `Range`, `Element`, `HTMLElement`, `ShadowRoot`, `ClipboardEvent`, `DataTransfer`, `DOMRect`).
  - `client/web/selectors.ts` — **single constant table** of all Paseo `0.23.0` host selectors:
    - `CHAT_SCROLL = '[data-testid="agent-chat-scroll"]'`
    - `MESSAGE_ROW = '[data-message-id]'`
    - `USER_MESSAGE = '[data-testid="user-message"]'`
    - `ASSISTANT_MESSAGE = '[data-testid="assistant-message"]'`
    - `WORKSPACE_DECK_PREFIX = 'workspace-deck-entry-'`
    - `WORKSPACE_PANE_PREFIX = 'workspace-pane-'`
    - `EXPLORER_SIDEBAR = '[data-testid="workspace-explorer-sidebar"]'`
    - `MARKDOWN_TAG_ATTR = 'data-paseo-markdown-tag'`
    - `MARKDOWN_LANG_ATTR = 'data-paseo-markdown-language'`
  - `client/web/target-resolver.ts` — pure resolution logic from DOM element + `workspaceLayout.get()` + `myHostId`.
  - `client/web/selection.ts` — selection geometry, message role (`user` | `assistant` | `unknown`), messageId, and Markdown extraction via synthetic `new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })` against Paseo `0.23.0`'s verified `AssistantSelectionCopySurface` (`onCopy`), falling back cleanly to `selection.toString()`.
  - `client/web/toolbar.ts` — floating selection bar rendered inside a `ShadowRoot` attached to a dedicated host element on `document.body` (`data-paseo-chat-annotations-root`), with the comment `<textarea>` slotted in light DOM (`<slot name="input">`) so Paseo's global keyboard shortcuts (`editable: false` guard) and CJK IME composition work without interference. Reads live theme colors from Paseo's CSS variables / plugin `theme` callback so dark & light themes stay crisp.
  - `client/web/index.ts` — single entry gated on `Platform.OS === "web" && typeof globalThis.document !== "undefined"`; returns full idempotent cleanup removing all listeners and shadow host.
- **Strictly Forbidden**: `globalThis.__r`, `document.scripts`, `__reactFiber$`, `useDraftStore`, `pluginRegistry`, `textarea[data-composer-input]`, ProseMirror DOM mutation, synthetic Enter/Send button clicks.

---

### 3.4 Daemon Persistence, Schema & Protected-Host RPC Permissions (Locked Decision)

- **Storage path**: `path.join(server.dataDir, "annotations.json")` (`server.dataDir` verified live in `0.23.0`, survives reload/disable/update/remove).
- **Write safety**: In-process serialized promise queue + atomic write (`annotations.json.tmp.<pid>.<nonce>` → `fs.rename`), schema `version: 1`, corrupt-file backup (`annotations.corrupt.<ts>.json`) + clean recovery.
- **Bounds / Limits**: Max `50` pending annotations per agent, max `8,000` chars per quote, max `4,000` chars per comment; prune empty agent entries automatically; also register non-blocking `server.addHook("agent.archive.after", ...)` to clean up annotations for archived agents.
- **Annotation Data Model (`shared/types.ts`)**:
  ```ts
  {
    id: string;                 // crypto.randomUUID() / nanoid-free safe ID
    agentId: string;
    workspaceId: string;
    messageId?: string;
    role: "assistant" | "user" | "unknown";
    quote: string;              // extracted Markdown or plain text
    comment: string;            // user's comment (may be empty for pure quote)
    createdAt: number;
    updatedAt: number;
  }
  ```
- **RPC Contracts & Explicit Permissions (`shared/rpc.ts`)**:
  - `annotations.hostInfo` — `permissions: ["workspace.read"]` — returns `{ hostId, hostLabel }`.
  - `annotations.list` — `permissions: ["workspace.read"]` — input `{ agentId?: string }` → returns `{ annotations }`.
  - `annotations.search` — `permissions: ["workspace.read"]` — conforms to `PluginAttachmentSearchPayloadSchema` for `defineAttachmentSource`.
  - `annotations.add` — `permissions: ["workspace.write"]` — adds one annotation, returns `{ annotation, annotations }`.
  - `annotations.update` — `permissions: ["workspace.write"]` — updates comment by `{ agentId, id, comment }`, returns `{ annotation, annotations }`.
  - `annotations.remove` — `permissions: ["workspace.write"]` — removes by `{ agentId, ids: string[] }`, returns `{ annotations }`.
  - `annotations.clear` — `permissions: ["workspace.write"]` — clears `{ agentId }`, returns `{ annotations: [] }`.

---

### 3.5 "Ask in New Chat" Behavior (Locked API, 1 Pending UX Sign-Off)

- Uses official `client.paseo.workspaces.ref(workspaceId).agents.create({ config, prompt })` inheriting the source agent's `provider`, `model`, `mode` (`currentModeId`), and `thinking` (`thinkingOptionId`) when available (falling back cleanly to `{ provider }` if any field is null/unset).
- Opens/positions the new agent tab via official `client.workspaceLayout(workspaceId).open({ panelId: "paseo/agent", params: { agentId: newAgent.id } }, { placement })` (plus `.move(tabId, placement)` if Paseo auto-created the tab in the focused pane before `open` ran — verified requirement from `plugins-reference.md` line 4197).

> **Pending User Sign-Off #2 ("Ask in New Chat" Tab Placement):**
> - **Default (Recommended):** `placement: { type: "beside" }` — opens the follow-up chat in a side split pane so you keep the original chat visible on the left.
> - **Alternative:** `placement: { type: "focused" }` — opens as a new tab in the current pane without splitting.

---

### 3.6 Prompt Formatting (`shared/format.ts`) (Locked Decision)

Keep agent-facing prompt formatting clean, predictable, and safe against nested Markdown fences:
- For a single annotation with comment:
  ```markdown
  > <quote lines prefixed with "> ">

  <comment>
  ```
- For a pure quote (empty comment):
  ```markdown
  > <quote lines prefixed with "> ">
  ```
- For multiple annotations (e.g., **Send now**, **Insert as text**, or aggregated bundle): numbered sections separated by blank lines with a short header (`Regarding the following excerpts:` / neutral structured blocks).
- Never mutate raw code inside quotes; normalize `\r\n` → `\n` and trim outer blank lines.

---

### 3.7 i18n & Cross-Platform Degradation (Locked Decision)

- Official runtime translations: `defineTranslations({ resources: { en, "zh-CN": zhCN } })` in `client/messages.ts` with `"resolveJsonModule": true` in `tsconfig.json`.
- React Native surfaces (`client/pill.tsx`) use `useTranslation(messages)`; host descriptors (`addComposerPillItem`, `addAttachmentSource`) use `messages.message(...)`; the web selection toolbar uses `client.i18n.t(messages, ...)`.
- **Cross-platform behavior**:
  - Desktop (macOS / Windows Electron) & Web browser (`Platform.OS === "web"`): Full selection toolbar + composer attachments + composer pill popover + Ask in new chat.
  - iOS / Android (`Platform.OS !== "web"`): `client/web` is a clean no-op; RN composer pill popover and `+` attachment source remain fully functional and crash-free (zero DOM globals outside `client/web/`).

---

### 3.8 Inline Highlights Scope (Pending User Sign-Off #3)

> **Pending User Sign-Off #3 (Inline CSS Custom Highlight Timing):**
> - **Default (Recommended):** Defer inline CSS Custom Highlight API tinting to **Stage 8 (Post-MVP)** so Stages 1–7 deliver rock-solid selection, commenting, native Enter/Send, pill editing, and Ask-in-new-chat across all 3 hosts first (avoiding virtualized-list reflow & wrong-word matching bugs seen in `paseo-annotations` issues #1 and #3).
> - **Alternative:** Pull Stage 8 ahead of Stage 7 (3-host rollout).
