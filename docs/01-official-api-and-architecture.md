# Official API Matrix & Architecture Notes

Last verified against `https://paseo.sh/docs/plugins/reference.md` and local Paseo `0.23.0` on `2026-12-29`.

## 1. Official Paseo `0.23.0` APIs Replacing Old Hacks

| Capability | Brittle Legacy Approach | Official Paseo `0.23.0` API |
| --- | --- | --- |
| Multi-host ownership | Scrape `pluginRegistry` via `globalThis.__r` | `client.paseo.agents.list({ subscribe: {} })` |
| Insert text / read prompt | `textarea[data-composer-input]` + `execCommand` | `client.composers({ agentId })` / `useComposers()` → `prompt`, `setPrompt(text)`, `insertText(text)` |
| Focus composer | `input.focus()` on queried `<textarea>` | `composer.focus({ selection? })` (also navigates to tab/workspace on running agents) |
| Attach quotes that submit with native Enter / Send | Probe `useDraftStore` or hijack `keydown`/Send button | `addAttachmentSource` + `composer.addAttachment()` / `removeAttachment()` *(verify UX & payload in Stage 1)* |
| Composer indicator & popover | Custom DOM overlay | `client.addComposerPill` or `client.addComposerPillItem` + React Native UI (`@getpaseo/plugin/client/ui`) |
| Direct send ("Send now") | Synthetic composer submit | `paseo.agents.ref(agentId).send(text, { activeTurnBehavior })` |
| "Ask in new chat" | N/A or internal routing | `paseo.workspaces.ref(workspaceId).agents.create(...)` + `navigation.openAgent` *(verify availability in `0.23.0`)* |
| Annotation persistence | LocalStorage or private files | `server.handle(rpc, handler)` + plugin data directory (new in `0.23.0`) |

## 2. Capabilities Still Without Official APIs

1. **Chat text-selection action bar**: Paseo has no plugin hook for "user selected text in the chat transcript" (`getpaseo/paseo#14680` was closed as `not_planned`, directing feature requests to Discussion `#7566`).
2. **Pre-submit composer hook**: There is no `composer.submit.before` hook. Using `addAttachmentSource` + `composer.addAttachment()` (or `insertText()`) avoids needing to intercept Enter / Send altogether.

### Minimal Isolated DOM Boundary Rule

Only place unavoidable selection-reading UI in `client/web/`:
- Gate every export on `Platform.OS === "web" && typeof document !== "undefined"`.
- Render the floating selection bar inside a **shadow root** on `document.body`; keep any comment `<textarea>` slotted in light DOM so Paseo's global keyboard shortcuts treat it as editable (documented pattern in both `quote-notes` and `paseo-annotations`).
- Centralize all host selectors in a single `client/web/selectors.ts` file:
  - `[data-testid="agent-chat-scroll"]`
  - `[data-message-id]`
  - `[data-testid="user-message"]` / `[data-testid="assistant-message"]`
  - `[data-testid^="workspace-pane-"]`
  - `[data-paseo-markdown-tag="pre"]` / `[data-paseo-markdown-tag="code"]` / `data-paseo-markdown-language`
  - `[data-pmono]`
- Use the host's copy handler (synthetic `ClipboardEvent("copy")` with a private `DataTransfer`, if still supported in `0.23.0`) to preserve Markdown when available, falling back to `selection.toString()`.
- **Do NOT touch:** `globalThis.__r`, `document.scripts`, `useDraftStore`, `pluginRegistry`, `textarea[data-composer-input]`, ProseMirror DOM, or native Send button clicks.

## 3. Open Checks for the Planning Phase (Verify Before Coding)

These items were **not yet tested at runtime** on Paseo `0.23.0` and should be confirmed by the flagship planning session or a quick Stage 0 spike:

1. **Delivery / UX model (primary decision):**
   - **Option A — Composer Attachment (`addAttachmentSource` + `composer.addAttachment`)**: Adding an annotation immediately puts a structured quote/comment attachment chip in the composer; pressing native **Enter / Send** naturally sends it with the user's message. *Need to verify*: how Paseo `0.23.0` renders plugin resource attachments in the composer tray, whether editing comments works cleanly, and what text arrives at the agent on send.
   - **Option B — Pending Store + `N annotations` Pill (`addComposerPillItem`)**: Annotations stay in the plugin's store (not occupying the composer tray); user clicks **Send now** inside the pill popover (`paseo.agents.ref().send()`), or clicks "Insert into prompt" (`composer.insertText()`).
   - **Option C — Hybrid**: Store annotations in the plugin store for editing/inline markers AND sync/attach to composer or offer a single-click insert/attach.
2. **Host identity / multi-host scoping of DOM selections**:
   - Without `workspace-tab-agent_`, confirm how reliably `client/web` can map a selected `[data-testid="agent-chat-scroll"]` element to `(serverId, agentId)` in Paseo `0.23.0` (e.g., React fiber `memoizedProps.agentId` vs `data-*` attributes vs `client.composers({ focused: true })`). Verify in both single-pane and split-pane layouts!
3. **Paseo `0.23.0` protected-host RPC permissions**:
   - `0.23.0` release notes state: *"Required `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts, with caller-scoped access and audit hooks"*. Verify how this affects collaborator vs owner access and whether plugin storage RPCs need any special declaration.
4. **Plugin data directory API**:
   - `0.23.0` release notes mention *"Added a plugin data directory, host identity, async startup lifecycle"*. Check exact API in the installed `0.23.0` SDK types instead of hard-coding `~/.paseo/...` paths.
5. **Markdown copy event behavior**:
   - Confirm whether Paseo `0.23.0`'s assistant message copy handler still responds to synthetic `ClipboardEvent("copy")`.
6. **Optional scope — inline highlights & `Ask in new chat`**:
   - Decide whether inline CSS Custom Highlight badges (like `paseo-annotations`) belong in MVP or Phase 2.
   - Decide whether `navigation.openAgent` (new in `0.23.0`) replaces dispatching `paseo:web-notification-click`.
7. **Plugin metadata & branding**:
   - Finalize `paseo-plugin.json` `id`, `name`, `requirements.paseo` (`>=0.23.0` if using `0.23.0`-only APIs), license (`MIT`), and bilingual copy (`en` / `zh-CN`).
