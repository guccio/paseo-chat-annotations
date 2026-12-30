# Phased Development & Review Plan (Finalized in Stage 0)

Last updated: `2026-12-30` (Stage 6 reviewed & accepted; ready for Stage 7 3-host rollout).

## 1. Collaboration Contract (Fast Execution + Flagship Review)

- **Execution sessions (fast model, e.g., Gemini Helium)**:
  - Execute **strictly 1 Stage per conversation**.
  - Read `AGENTS.md`, `docs/01-official-api-and-architecture.md`, and ONLY the target Stage section below.
  - Touch **ONLY** files listed under that Stage's **Allowed Files**.
  - Run every **Objective Verification Command** before committing; fix all failures first.
  - Commit with a focused message, push immediately to `origin/main`, and write a concise handoff summary (changed files, exact command outputs, any deviation or blocker).
- **Review sessions (flagship model, e.g., Gemini Neon)**:
  - Review **strictly 1 Stage per conversation** against `AGENTS.md`, `docs/01`, and actual Paseo `0.23.0` runtime behavior.
  - Fix minor issues directly (small follow-up commit, pushed immediately).
  - Update the **Stage Status Table** below (`done` / `blocked` / verified evidence) and push before starting the next Stage.

## 2. Stage Status Table

| Stage | Goal | Status | Commit / Verified Evidence |
| --- | --- | --- | --- |
| 0 | Ruthless audit, `0.23.0` runtime/SDK verification, locked architecture & plan | `done` | `2026-12-29` — verified `@getpaseo/plugin@0.23.0`, `@getpaseo/client@0.23.0`, `app-dist`, `app.asar`; all 3 product decisions locked (A/A/A) |
| 1 | Plugin scaffold, manifest, shared schemas, prompt formatter & unit tests | `done` | `f20de65` + review fix `db2525b` — `npm run typecheck` exit 0, `npm test` 16/16 passed, no `"DOM"` in `tsconfig.json`, `annotations.host-info` verified vs `@getpaseo/plugin@0.23.0` `dist/rpc.js`, added `@types/node`/`@types/react`/`react-native` devDeps for Stages 2–5 |
| 2 | Daemon JSON persistence (`server.dataDir`), RPC handlers, real Paseo `0.23.0` load test | `done` | `147f048` + review fix `dc2373a` — `npm run typecheck` exit 0, `npm test` 29/29 passed (16 shared + 13 server-store/handlers), `rg` audits 0 hits (no `"DOM"`, no forbidden hacks, no `server.paseo`), live `paseo plugin reload chat-annotations` & `paseo plugin ls chat-annotations` `STATUS: running` with empty `ERROR`, clean stop/ready logs, `~/.paseo/plugin-data/chat-annotations` verified; review fix added `loadPromise` failure reset + Windows transient `EPERM`/`EACCES`/`EBUSY` rename retry |
| 3 | Client core: i18n (`en`/`zh-CN`), host/agent directory, client store & composer attachment sync | `done` | `92beaa7` + review fix `390ae84` — `npm run typecheck` exit 0, `npm test` 45/45 passed (16 shared + 13 server-store + 16 composer-sync/store/directory), `rg` audits 0 hits (DOM, forbidden hacks, `"DOM"` in `tsconfig.json`), live `paseo plugin reload chat-annotations` & `paseo plugin ls chat-annotations` `STATUS: running` with empty `ERROR`, clean stop/ready logs; review fix replaced ephemeral `mutatingKeys` with convergence-tracked `pendingUpserts`/`pendingRemoves`/`pendingStoreRemovals` for immutable/intermediate `PluginComposer` snapshots and narrowed `AnnotationStore.loadAgent` staleness check to per-agent revision. *(Manual GUI check pending user visual confirmation: Paseo Desktop composer `+` menu shows localized `"Chat Annotations"` / `"聊天注释"`.)* |
| 4 | Cross-platform RN composer pill & management popover (edit/delete/clear/Send now/Insert text) | `done` | `21fe463` + review fix `60cab49` — `npm run typecheck` exit 0, `npm test` 45/45 passed, `rg` audits 0 hits (DOM, forbidden hacks, `"DOM"` in `tsconfig.json`, hardcoded colors), `en`/`zh-CN` 26-key exact parity, live `paseo plugin reload chat-annotations` & `paseo plugin ls chat-annotations` `STATUS: running` with empty `ERROR`, clean stop/ready logs; review fix matched `@getpaseo/client@0.23.0` exact non-agent queue error (`without an agent sender` / `HostFeatureUnsupportedError`), added synchronous `busyRef` guard against same-frame double-taps, reordered `handleInsertAsText` to `close()` before best-effort `composer.focus()` with separate `clearFailed` toast, and chained `composerSync.syncAgent(agentId)` after `loadAgent` resolves even when empty. *(Manual GUI check pending user visual confirmation — best verified alongside Stage 5 once selection toolbar can create annotations interactively.)* |
| 5 | Minimal web selection boundary (`client/web/`), zero-fiber target resolver & shadow-DOM toolbar | `done` | `86a46a9` + review fixes `e913256`, `90821c0` + UX polish `25c056b` — `npm run typecheck` exit 0 (no `"DOM"` in `tsconfig.json`), `npm test` 57/57 passed (4 suites incl. 12 in `tests/target-resolver.test.ts`), DOM audit (excl. `client/web/**`) 0 hits, forbidden-hack audit 0 hits, `en`/`zh-CN` 40-key exact parity, `quote-notes` disabled, double live `paseo plugin reload chat-annotations` confirmed `STATUS: running` with empty `ERROR` and 0 new `main.log` cleanup errors; review fixes caught & fixed `PluginTranslationRuntime` stop-before-cleanup throw (`e913256`) and detached `i18n.t` `this` binding (`90821c0`); `25c056b` placed toolbar below selection with `[data-bcselectionbar]` flip avoidance for `better-paseo` and added `hasDraft()` outside-click draft protection. |
| 6 | "Ask in new chat" (`agents.create` + `workspaceLayout.open`) & E2E edge-case hardening | `done` | `8e2522d` (reviewed `2026-12-30`, 0 fixes needed) — `npm run typecheck` exit 0 (no `"DOM"` in `tsconfig.json`), `npm test` 71/71 passed across 5 suites (incl. 14 in `tests/ask-new-chat.test.ts`), DOM audit (excl. `client/web/**`) 0 hits, forbidden-hack audit (incl. `paseo:web-notification-click`) 0 hits, all 7 RPCs have explicit `permissions`, `en`/`zh-CN` 42-key exact parity, live double `paseo plugin reload chat-annotations` confirmed `STATUS: running`, empty `ERROR`, clean stop/ready logs, `main.log` 0 new errors (`1416 -> 1416`), and `beside` `openTab`/`moveTab` semantics verified directly against Paseo `0.23.0` runtime. *(Manual Desktop GUI E2E checklist listed for user visual confirmation.)* |
| 7 | 3-host rollout (2× macOS `0.23.0` + Windows `0.23`), disable `quote-notes`, cross-host verification | `pending` | — |
| 8A | *(Post-MVP — Desktop Priority 1)* Apache-2.0 migration (`NOTICE.md`), optional `textAnchor` schema & ZCode-adapted Range/line-rect engine | `planned` | Approved `2026-12-30` — adapts `zai-org/ZCode` `textAnchor.ts` algorithm for Paseo DOM without `"DOM"` lib |
| 8B | *(Post-MVP — Desktop Priority 2)* ZCode-style non-intrusive Shadow-DOM marks overlay (solid/dashed underlines, 18px numbered corner badges, active-draft tint) | `planned` | Approved `2026-12-30` — `document.body` clipped overlay, zero Paseo DOM mutation |
| 8C | *(Post-MVP — Desktop Priority 3)* Badge click in-place edit/delete, 6-second Undo & session-scoped sent-state gray hover preview | `planned` | Approved `2026-12-30` |
| 9 | *(Post-MVP — Mobile, strictly last)* Mobile native batch annotations (Tap-to-Quote + Paste in RN bottom sheet) | `optional` | Approved `2026-12-30` (D1=M1, D2=In-Sheet, D3=Popover parity, D4=Skip); moved strictly after Desktop Stages 8A–8C per user priority; spec in `docs/proposals/mobile-native-batch-annotations.md` |
| 10 | *(Optional / Post-MVP)* Paseo Plugin Registry publication prep (`OVERVIEW.md`, icons, screenshots, Apache-2.0 + `NOTICE.md`) | `optional` | — |

---

## 3. Detailed Stage Specifications

### Stage 1 — Plugin Scaffold, Shared Schemas & Formatter

- **Inputs**: `AGENTS.md`, `docs/01-official-api-and-architecture.md` (§1, §3.4, §3.6).
- **Allowed Files**:
  - `paseo-plugin.json`
  - `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `LICENSE` (MIT)
  - `shared/types.ts` (Zod schemas & TypeScript types for `Annotation`, `AnnotationRole`, limits constants)
  - `shared/format.ts` (pure functions: `formatSingleAnnotation`, `formatAnnotationsBundle`, `buildAttachmentItem`, quote snippet helper)
  - `shared/rpc.ts` (`defineRpc` contracts with explicit `permissions` + `defineAttachmentSource` contract)
  - `tests/shared.test.ts` (Vitest unit tests covering Zod validation, bounds, Markdown quote escaping/fences, single & multi formatting, `paseo://` URL validity under `PluginAttachmentItemSchema`)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT create `index.server.ts`, `server/`, `index.client.tsx`, or `client/` yet.
  - Do NOT add `"DOM"` to `tsconfig.json` `lib`.
  - Do NOT install into Paseo yet.
  - Do NOT add runtime dependencies beyond Paseo's provided host modules (`@getpaseo/plugin`, `zod`, etc. as `devDependencies`, plus `vitest` in `devDependencies`).
- **Objective Acceptance Checks**:
  1. `npm install` succeeds cleanly with `@getpaseo/plugin@0.23.0`.
  2. `npm run typecheck` (`tsc --noEmit`) exits `0`.
  3. `npm test` (`vitest run`) exits `0` with tests covering: empty comment, multiline quote, fenced code block quote, CRLF normalization, CJK quote, max-length rejection, and `PluginAttachmentItemSchema.parse(...)` passing with `paseo://h/.../agent/...` URL.
  4. `rg '"DOM"' tsconfig.json` returns no matches; `tsconfig.json` includes `"resolveJsonModule": true`.
- **Fast-Model Execution Prompt Key Points**:
  - Pin `@getpaseo/plugin` to `0.23.0` and set `requirements.paseo` to `">=0.23.0"` in `paseo-plugin.json` with `id: "chat-annotations"`.
  - Every `defineRpc` MUST set `permissions` (`["workspace.read"]` or `["workspace.write"]`).
  - Keep `shared/` strictly runtime-neutral (no Node imports, no React/RN imports, no `/client` or `/server` SDK imports).

---

### Stage 2 — Daemon Persistence, RPC Server & Local Load Smoke Test

- **Inputs**: Stage 1 committed & reviewed; `docs/01` (§3.4).
- **Allowed Files**:
  - `server/store.ts` (`AnnotationStore`: reads/writes `path.join(dataDir, "annotations.json")`, schema v1, serialized write queue, atomic temp-file + rename, corrupt-file backup & recovery, per-agent cap 50)
  - `server/handlers.ts` (RPC handler implementations for `annotations.host-info`, `list`, `search`, `add`, `update`, `remove`, `clear`)
  - `index.server.ts` (async entry initializing `AnnotationStore(server.dataDir)`, registering all RPC handlers, registering non-blocking `agent.archive.after` cleanup hook, returning cleanup)
  - `index.client.tsx` (minimal valid stub returning `() => {}` so Paseo compiles both entries)
  - `tests/server-store.test.ts` (Vitest tests using `os.tmpdir()`: CRUD, persistence across re-open, concurrent write serialization, corrupt JSON backup & recovery, max-50 limit, archive pruning)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT write any UI, `client/` modules, or DOM code.
  - Do NOT touch `~/.paseo/plugins/` or disable `quote-notes` yet.
  - Do NOT call `server.paseo` inside caller-triggered RPC handlers (use `context.paseo` if any Paseo API is ever needed).
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`.
  2. `npm test` exits `0` (all Stage 1 + Stage 2 tests pass).
  3. Install locally and verify live daemon load:
     - `paseo plugin install /Users/guccio/Dev/paseo-chat-annotations` (or `paseo plugin reload chat-annotations` if already installed)
     - `paseo plugin ls chat-annotations` shows `STATUS: running` and empty `ERROR`.
     - `paseo plugin logs chat-annotations` shows clean startup with zero uncaught errors.
- **Fast-Model Execution Prompt Key Points**:
  - Use `server.dataDir` and `server.host` directly (verified live on `0.23.0`).
  - Use `node:fs/promises`, `node:path`, `node:crypto` only inside `server/` and `index.server.ts`.
  - Wrap `agent.archive.after` hook handler in `try/catch` and `async` so it never throws.

---

### Stage 3 — Client Runtime Core (i18n, Host/Agent Directory, Store & Composer Sync)

- **Inputs**: Stage 2 committed & reviewed; `docs/01` (§3.1, §3.2, §3.7).
- **Allowed Files**:
  - `client/locales/en.json`, `client/locales/zh-CN.json`
  - `client/messages.ts` (`defineTranslations`)
  - `client/agent-directory.ts` (owns `client.paseo.agents.list({ subscribe: {} })` + `annotations.host-info` RPC; exposes `getHostId()`, `getAgent(agentId)`, `hasAgent(agentId)`, clean `dispose()`)
  - `client/annotation-store.ts` (reactive per-agent annotation cache synced with daemon RPCs, subscribable by React components via `useSyncExternalStore`)
  - `client/composer-sync.ts` (implements the zero-race composer attachment sync state machine: startup re-attach, edit via `removeAttachment`+`addAttachment` inside `mutatingKeys` guard, `present → absent` reconciliation to delete sent/dismissed items)
  - `index.client.tsx` (wires `addAttachmentSource`, `agentDirectory`, `annotationStore`, `composerSync`, and returns full cleanup)
  - `tests/composer-sync.test.ts` (Vitest unit tests with mocked `PluginComposer` covering: initial empty composer re-attach, add → chip attached, edit → no spurious deletion, native submit/dismiss `present → absent` → RPC remove triggered, unmount cleanup)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT create `client/pill.tsx` or `client/web/` yet.
  - Zero DOM globals (`document`, `window`, `localStorage`, HTML tags) anywhere in `client/`.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`.
  2. `npm test` exits `0` (all Stage 1–3 tests pass).
  3. Cross-platform DOM audit returns **0 hits**:
     ```bash
     rg -n "document\.|window\.|localStorage|navigator\.|<(div|span|p|a|button|input|textarea|select|option|form|label|img|svg|path|canvas|video|audio|ul|ol|li|h[1-6]|table|thead|tbody|tr|td|th|section|article|header|footer|main|nav|aside|pre|code|strong|em|br|hr)[ />]|</[a-z]+>|className=|onClick=" client/ index.client.tsx
     ```
  4. `paseo plugin reload chat-annotations && paseo plugin ls chat-annotations` shows `running` with no errors; in Paseo Desktop, composer `+` menu shows the localized `"Chat Annotations"` / `"聊天注释"` attachment source.
- **Fast-Model Execution Prompt Key Points**:
  - Follow Locked Product Decision #1 (**1 composer attachment chip per annotation**) in `client/composer-sync.ts`.
  - Pass `messages.message(...)` for `defineAttachmentSource` titles/placeholders so Paseo updates them live on language switch.
  - Ensure `agentDirectory.dispose()` releases the `agents.list` owned subscription on plugin cleanup.

---

### Stage 4 — Cross-Platform Composer Pill & Management Popover

- **Inputs**: Stage 3 committed & reviewed; `docs/01` (§3.1, §3.7).
- **Allowed Files**:
  - `client/pill.tsx` (`AnnotationsPill` + `AnnotationsPopover` using `ComposerPill`, `ScrollView`, `TextInput`, `useToast` from `@getpaseo/plugin/client/ui`, `useTranslation`, `useAgent`, `useComposers`)
  - `client/locales/en.json`, `client/locales/zh-CN.json` (only if extra UI strings are needed)
  - `index.client.tsx` (register `client.addComposerPillItem`)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT touch `server/`, `shared/`, or create `client/web/` yet.
  - Zero HTML elements, `className`, `onClick`, hardcoded colors, or DOM globals.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`.
  2. `npm test` exits `0`.
  3. Cross-platform DOM audit (`rg` command from Stage 3) returns **0 hits**.
  4. `paseo plugin reload chat-annotations && paseo plugin ls chat-annotations` shows `running`.
  5. Manual/UI check (light + dark theme, wide + compact width):
     - Pill returns `null` when agent has 0 pending annotations.
     - Popover supports inline comment edit, single delete, clear all, **Send now** (with `activeTurnBehavior: "queue"` and safe fallback), and **Insert as text** (`composer.insertText` + `composer.focus()`).
     - All colors come from `theme.colors`, font sizes from `theme.fontSize` with numeric fallbacks.
- **Fast-Model Execution Prompt Key Points**:
  - Use `<View style={{ flex: 1, minHeight: 0 }}>` + `<ScrollView style={{ flex: 1 }}>` from `@getpaseo/plugin/client/ui` so desktop popover and mobile bottom sheet both scroll cleanly.
  - Handle async failures via `useToast().error(...)` — never swallow errors silently.

---

### Stage 5 — Minimal Isolated Web Selection Boundary & Shadow-DOM Toolbar

- **Inputs**: Stage 4 committed & reviewed; `docs/01` (§3.2, §3.3).
- **Allowed Files**:
  - `client/web/dom-types.ts` (local narrow DOM declarations only — NO `/// <reference lib="dom" />`)
  - `client/web/selectors.ts` (single constant table of verified `0.23.0` host selectors)
  - `client/web/target-resolver.ts` (deck `serverId:workspaceId` + pane `paneId` / explorer + `client.workspaceLayout(workspaceId).get()` + `agentDirectory` ownership gate — ZERO fiber walking!)
  - `client/web/selection.ts` (synthetic `ClipboardEvent("copy")` Markdown extraction + `selection.toString()` fallback, messageId & role detection, clamping selection rect to viewport)
  - `client/web/toolbar.ts` (Shadow-DOM floating action bar + light-DOM slotted `<textarea>` for IME & Paseo shortcut safety, Enter/Cmd+Enter submit, Escape/outside-click dismiss, dark/light styling)
  - `client/web/index.ts` (mounts listeners strictly behind `Platform.OS === "web" && typeof globalThis.document !== "undefined"`, returns full cleanup)
  - `index.client.tsx` (wires `installWebSelectionToolbar(...)` and calls its cleanup on unload)
  - `tests/target-resolver.test.ts` (Vitest unit tests with mocked DOM ancestors & `workspaceLayout.get()`: single pane, split pane unfocused selection, Explorer agent tab, wrong host rejected, non-agent tab rejected)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT implement "Ask in new chat" action logic yet (leave its callback prop optional/wired in Stage 6).
  - Do NOT implement inline CSS Custom Highlight tinting.
  - Do NOT add `"DOM"` to `tsconfig.json`.
  - Do NOT touch `__reactFiber$`, `globalThis.__r`, `document.scripts`, `data-composer-input`, or ProseMirror DOM.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0` (with NO `"DOM"` in `tsconfig.json`).
  2. `npm test` exits `0` (including `tests/target-resolver.test.ts`).
  3. Cross-platform DOM audit excluding `client/web/` returns **0 hits**:
     ```bash
     rg -n "document\.|window\.|localStorage|navigator\.|<(div|span|p|a|button|input|textarea|select|option|form|label|img|svg|path|canvas|video|audio|ul|ol|li|h[1-6]|table|thead|tbody|tr|td|th|section|article|header|footer|main|nav|aside|pre|code|strong|em|br|hr)[ />]|</[a-z]+>|className=|onClick=" client/ index.client.tsx --glob '!client/web/**'
     ```
  4. Forbidden-hack audit returns **0 hits** across the entire repo source:
     ```bash
     rg -n "__reactFiber|__reactProps|globalThis\.__r|document\.scripts|data-composer-input|pluginRegistry|useDraftStore" index.client.tsx index.server.ts client/ server/ shared/
     ```
  5. Live test on local Paseo Desktop `0.23.0` (after `paseo plugin disable quote-notes` and `paseo plugin reload chat-annotations`):
     - Selecting text in an assistant or user message shows one themed floating toolbar.
     - Typing CJK/IME in the comment textarea works without triggering Paseo shortcuts (`Space`, `Escape` during composition).
     - Submitting adds the annotation to the daemon store, displays the composer attachment chip AND increments the `N annotations` pill.
     - Pressing native **Enter / Send** delivers the prompt + annotation attachment to the agent and clears the chip & pill.
- **Fast-Model Execution Prompt Key Points**:
  - Guard `Escape` / `Enter` with `event.isComposing || event.keyCode === 229` so CJK IME works cleanly.
  - Keep `<textarea>` in light DOM via `<slot name="input">` inside the shadow root so Paseo's global keybinding `editable` check recognizes it natively.
  - Always clean up `selectionchange` / `mouseup` / `keyup` / `keydown` / `pointerdown` / `scroll` listeners and remove the shadow host element on cleanup.

---

### Stage 6 — "Ask in New Chat" & End-to-End Edge-Case Hardening

- **Inputs**: Stage 5 committed & reviewed; `docs/01` (§3.5).
- **Allowed Files**:
  - `client/ask-new-chat.ts` (creates a new agent in the same workspace inheriting `provider`, `model`, `mode`, `thinking` via `client.paseo.workspaces.ref(workspaceId).agents.create(...)`, then reveals/positions it in a side split pane with `client.workspaceLayout(workspaceId).open(..., { placement: { type: "beside" } })` + `.move(tabId, { type: "beside" })` per Locked Product Decision #2)
  - `client/web/toolbar.ts` (wire "Ask in new chat" button + busy/error state)
  - `client/web/index.ts`, `index.client.tsx` (connect `askInNewChat` callback)
  - `client/locales/en.json`, `client/locales/zh-CN.json` (any added strings)
  - `tests/ask-new-chat.test.ts` (Vitest unit tests mocking `workspaces.ref().agents.create` & `workspaceLayout().open/move`)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT dispatch `paseo:web-notification-click`.
  - Do NOT implement Stage 8 highlights yet.
- **Objective Acceptance Checks**:
  1. `npm run typecheck`, `npm test`, DOM audit, and forbidden-hack audit all pass.
  2. Live E2E test checklist on local Paseo `0.23.0`:
     - Single-pane chat + split-pane chat (including selecting text inside the *unfocused* split pane!).
     - Assistant message with fenced code block & Markdown table (preserves Markdown via synthetic `copy`).
     - User message quote + empty comment submission.
     - CJK text selection + CJK IME comment input.
     - "Ask in new chat" creates new agent in same workspace with formatted quote+question and opens/focuses its tab cleanly.
     - Reload plugin (`paseo plugin reload chat-annotations`) — pending annotations persist and re-attach cleanly without duplicate toolbars or leaked listeners.
     - Dark theme + light theme + `en` and `zh-CN` language switch.

---

### Stage 7 — 3-Host Rollout & Multi-Host Verification

- **Inputs**: Stage 6 reviewed & approved, all changes pushed to `origin/main`; `docs/03-environment-and-deployment.md`.
- **Allowed Files**:
  - `docs/03-environment-and-deployment.md` (record verified host versions, disable/install status, cross-host test evidence)
  - `docs/02-phased-plan-and-workflow.md` (update Stage 7 status)
  - Minor cross-OS bug fixes only if uncovered during Windows/second-Mac verification.
- **Objective Acceptance Checks**:
  1. Disable `quote-notes` on all 3 hosts (local macOS `vmac-mini`, second macOS `0.23.0`, Windows `0.23`).
  2. Install `github:guccio/paseo-chat-annotations --ref main` (or local path on dev Mac, GitHub on the other 2 hosts) and confirm `paseo plugin ls` reports `running` on all 3 hosts.
  3. With all 3 hosts connected simultaneously in Paseo Desktop:
     - Select text in a chat on Host 1 → exactly 1 toolbar appears, attaches to Host 1's agent.
     - Select text in a chat on Host 2 → exactly 1 toolbar appears, attaches to Host 2's agent.
     - Select text in a chat on Host 3 (Windows) → exactly 1 toolbar appears, attaches to Host 3's agent.
     - Test native Enter/Send, Pill edit/Send now, and Ask in new chat on both macOS and Windows clients.

---

### Stage 8A *(Post-MVP — Desktop Priority 1)* — Apache-2.0 Migration, `textAnchor` Schema & Range/Line-Rect Engine

- **Inputs**: Stages 1–7 committed & reviewed; `docs/01-official-api-and-architecture.md` (§1, §3.8).
- **Allowed Files**:
  - `LICENSE` (replace MIT with official Apache License 2.0 text)
  - `NOTICE.md` (new: attribution to `zai-org/ZCode` under Apache-2.0 + preserved upstream notice details)
  - `package.json` (`"license": "Apache-2.0"`, add `"NOTICE.md"` to `"files"`)
  - `shared/types.ts` (add optional `AnnotationTextAnchorSchema`: `{ start: nonneg int, end: pos int (end > start), normalizedText: non-empty string }`, optional `textAnchor` field on `AnnotationSchema` & `AddAnnotationInputSchema`; keep `ANNOTATION_STORE_VERSION = 1` backward compatible!)
  - `server/store.ts`, `server/handlers.ts` (pass through & persist optional `textAnchor` cleanly)
  - `client/annotation-store.ts` (accept optional `textAnchor` in `add()`)
  - `client/web/dom-types.ts` (add minimal structural types needed for `TreeWalker`, `Range.getClientRects()`, `Range.isPointInRange()`, `createRange()`, `getComputedStyle`)
  - `client/web/text-anchor.ts` (adapted from `zai-org/ZCode` `packages/ui/src/selection-comment/textAnchor.ts` with Apache-2.0 modification header: `normalizeSelectionText`, `describeSelectionTextAnchor`, `resolveSelectionTextAnchor`, `getSelectionLineRects` anchored to Paseo message root — NO `[data-conversation-selectable]`, NO `diffs-container` Shadow DOM assumptions, NO `"DOM"` in `tsconfig.json`)
  - `client/web/selection.ts`, `client/web/index.ts` (capture optional `textAnchor` when creating a selection and pass it to `annotationStore.add(...)`)
  - `tests/text-anchor.test.ts` (Vitest unit tests with lightweight mock DOM nodes/ranges covering: offset capture & restore with duplicate phrases in one message, verification mismatch returning `null`, cross-element inline formatting merging on same visual line, separate table cells NOT merging, scrollable `<pre>` clipping, `<li>` list-marker left extension, backward-compatible store loading without `textAnchor`)
  - `tests/shared.test.ts` (add test asserting legacy `annotations.json` without `textAnchor` parses cleanly under `AnnotationStoreDataSchema`)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT build the visual overlay DOM (`marks-overlay.ts`) or badge click editing yet (deferred to Stages 8B & 8C).
  - Do NOT bump `ANNOTATION_STORE_VERSION` (must remain `1` so existing persisted annotations stay intact).
  - Do NOT add `"DOM"` to `tsconfig.json` or write `/// <reference lib="dom" />`.
  - Do NOT touch `client/pill.tsx` or any mobile UI.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0` (no `"DOM"` in `tsconfig.json`).
  2. `npm test` exits `0` (all prior tests + `tests/text-anchor.test.ts` + backward-compatibility schema test).
  3. Cross-platform DOM audit excluding `client/web/` returns **0 hits**; forbidden-hack audit returns **0 hits**.
  4. `LICENSE` is Apache-2.0, `NOTICE.md` exists and is listed in `package.json` `files`, `client/web/text-anchor.ts` contains clear Apache-2.0 attribution/modification notice.
  5. `paseo plugin reload chat-annotations && paseo plugin ls chat-annotations` shows `STATUS: running`, empty `ERROR`.

---

### Stage 8B *(Post-MVP — Desktop Priority 2)* — ZCode-Style Non-Intrusive Marks Overlay (Underlines, Badges & Draft Tint)

- **Inputs**: Stage 8A committed & reviewed; `docs/01-official-api-and-architecture.md` (§3.8).
- **Allowed Files**:
  - `client/web/dom-types.ts` (add `ResizeObserver` / `MutationObserver` / `requestAnimationFrame` narrow types if not yet present)
  - `client/web/selectors.ts` (add any mark-container or scrollable-code selector constants if needed)
  - `client/web/marks-overlay.ts` (dedicated `document.body` Shadow DOM overlay host `data-paseo-chat-annotations-marks-root` scoped per `hostId`, `position: fixed; overflow: hidden; pointer-events: none` clipping frame aligned to each owned `[data-testid="agent-chat-scroll"]`'s `getBoundingClientRect()`:
    - Solid underline for annotations with non-empty comment; dashed underline for quote-only annotations.
    - 18px circular/pill numbered corner badge (`#1..#N` matching composer annotation order) with ONLY the upper ~14px protruding above the text line accepting `pointer-events: auto` (so body text selection is never obstructed).
    - Temporary soft background tint over the frozen selection's line rects while the comment editor is open (retaining visual context after focusing `<textarea>` collapses native browser selection).
    - rAF-coalesced re-measurement on `chatScroll` passive scroll, capture-phase scroll inside `<pre>`/tables, `ResizeObserver`/window resize, and `MutationObserver` on `chatScroll` for virtualized row mount/unmount & streaming updates.
    - Multi-host + split-pane safe via `target-resolver.ts`; clean full teardown on `dispose()` without calling `client.i18n.t()`!)
  - `client/web/toolbar.ts` (expose active draft anchor/rect lifecycle callback so `marks-overlay.ts` paints/clears the temporary draft tint cleanly)
  - `client/web/index.ts` (wire `MarksOverlayController` lifecycle, subscribe to `annotationStore`, clean up on unload)
  - `tests/marks-overlay.test.ts` (Vitest unit tests covering: solid vs dashed variant classification, viewport clipping math, multi-host skipping of foreign `serverId` scroll containers, unmounted row returning no mark without error, clean `dispose()` removing listeners/observers/host)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT mutate Paseo's `[data-testid="agent-chat-scroll"]` DOM subtree (overlay MUST live on `document.body`).
  - Do NOT implement badge-click edit mode, 6-second Undo, or sent-state gray hover badges yet (Stage 8C).
  - Do NOT call `client.i18n.t()` inside cleanup/disposed paths; never detach `client.i18n.t`.
  - Do NOT add `"DOM"` to `tsconfig.json`.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`; `npm test` exits `0` (including `tests/marks-overlay.test.ts`).
  2. Cross-platform DOM audit (excl. `client/web/**`) & forbidden-hack audit both return **0 hits**.
  3. Live Desktop `0.23.0` E2E verification (light + dark theme, single-pane + split-pane):
     - Opening the comment editor paints a soft temporary tint on the selected text while typing in `<textarea>`; closing clears it.
     - Saved annotations render solid underline (with comment) or dashed underline (quote-only) + 18px `#1..#N` corner badge.
     - Scrolling chat clips marks cleanly at the chat viewport edges (no bleed over header/composer); virtualized rows unmount/remount cleanly without ghost marks.
     - Selecting text right underneath/across an underlined passage works normally without the badge blocking selection.
     - Double `paseo plugin reload chat-annotations` leaves zero leaked overlay roots and zero `main.log` errors.

---

### Stage 8C *(Post-MVP — Desktop Priority 3)* — Badge In-Place Edit/Delete, 6-Second Undo & Sent-State Gray Hover Preview

- **Inputs**: Stage 8B committed & reviewed; `docs/01-official-api-and-architecture.md` (§3.8).
- **Allowed Files**:
  - `client/web/toolbar.ts` (add **edit mode** anchored to clicked badge rect: pre-filled comment, clearing comment saves as quote-only without deleting, explicit **Delete** button; add compact 6-second **Undo** toast/pill inside Shadow DOM)
  - `client/web/marks-overlay.ts` (wire badge click → `onActivateBadge(annotationId, badgeRect)`; render session-scoped **sent-state muted gray numbered badges** with hover tooltip showing original comment/quote, capped at 30 per agent in memory)
  - `client/web/index.ts` (coordinate badge edit/delete, 6-second Undo re-adding with preserved `id` + `textAnchor`, and capture sent annotations into session-scoped `sentMarks` right before `Send now` / native composer submit reconciliation)
  - `client/composer-sync.ts`, `client/pill.tsx` *(minimal read-only/callback hook only if needed to notify `sentMarks` on `Send now` or composer submit — keep zero DOM in both files!)*
  - `client/locales/en.json`, `client/locales/zh-CN.json` (localized edit/delete/undo/sent-hover labels, exact key parity)
  - `tests/sent-marks-undo.test.ts` (Vitest unit tests covering: 6-second undo window restore & timeout expiry, sent-marks per-agent cap 30, clearing comment in edit mode preserves quote-only instead of deleting)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT persist sent-state marks to daemon `annotations.json` (strictly session-scoped in client memory).
  - Do NOT introduce any DOM globals into `client/composer-sync.ts` or `client/pill.tsx`.
  - Do NOT add `"DOM"` to `tsconfig.json`.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`; `npm test` exits `0` (including `tests/sent-marks-undo.test.ts`).
  2. Cross-platform DOM audit (excl. `client/web/**`) & forbidden-hack audit both return **0 hits**; `en`/`zh-CN` exact key parity.
  3. Live Desktop `0.23.0` E2E verification:
     - Clicking `#1` badge opens in-place edit popover; editing comment updates both underline (solid/dashed) and composer chip; clearing comment keeps quote-only.
     - Deleting from badge editor removes the mark & composer chip and shows a 6-second **Undo** bar; clicking Undo restores the annotation, underline, badge, and composer chip.
     - Sending annotations (via native Enter/Send or Pill **Send now**) transitions their marks to muted gray badges; hovering a gray badge displays the sent comment/quote tooltip.
     - Reloading plugin clears session-scoped gray marks cleanly with zero errors.

---

### Stage 9 *(Post-MVP — Mobile, Strictly After Desktop Stages 8A–8C)* — Mobile Native Batch Annotations (Tap-to-Quote + Paste)

> Full rationale & API verification: [docs/proposals/mobile-native-batch-annotations.md](./proposals/mobile-native-batch-annotations.md) (peer-reviewed & locked `2026-12-30`: D1=M1, D2=In-Sheet, D3=All-platform `+ Add` inside Popover, D4=No `/annotate` slash command; reordered strictly after Desktop Stages 8A–8C per user priority `2026-12-30`).

- **Inputs**: Stages 1–8C committed & reviewed (mobile is explicitly last priority after desktop features).
- **Allowed Files**:
  - `client/markdown-blocks.ts` (pure Markdown block segmenter: fenced code blocks ` ``` `/`~~~` atomic, tables atomic, lists, heading merged with immediately following plain paragraph when present else standalone, paragraphs; zero RN/DOM/third-party deps)
  - `client/mobile-picker.tsx` (React Native Tap-to-Quote recent-message picker + Paste/Custom mode + collapsible editable quote trimmer pre-clamped to `MAX_QUOTE_LENGTH` + `Add & Continue` batch loop; factory-injected dependencies, zero module-level singletons)
  - `client/pill.tsx` (show compact `Annotate` / `批注` pill when `layout.platform !== "web"` and `pendingCount === 0`, keeping Desktop `return null` at 0 pending; add Queue ↔ Add view switcher inside `AnnotationsPopover` bottom sheet with `+ Add` button available on all platforms once popover is open)
  - `client/locales/en.json`, `client/locales/zh-CN.json` (localized strings for mobile picker, block badges, filter chips, refresh/load-older, truncation & error states)
  - `tests/markdown-blocks.test.ts` (Vitest unit tests for Markdown block segmentation, unclosed fences, nested backticks, tables, CJK, heading grouping, truncation, empty input)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT touch `server/`, `shared/rpc.ts`, `shared/types.ts`, `client/web/`, or `index.client.tsx` (no `addScreen`, no `/annotate` slash command — verified in `0.23.0` that Paseo blocks plugin slash commands whenever the composer already has attachments!).
  - Do NOT add external npm dependencies (no Markdown AST parser, no native clipboard package).
  - Do NOT background-poll or subscribe to `timeline` when the Add view is closed; fetch on-demand via `paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit: 50, projection: "projected", wholeTurns: true, signal })` with guarded `AbortController` cleanup, `payload.error` handling, `epoch` change reset on "Load older", and manual Refresh button.
  - Do NOT use `react-native`'s raw `TextInput` or `ScrollView` inside the bottom sheet — import `TextInput`, `ScrollView`, `FlatList` from `@getpaseo/plugin/client/ui` so Paseo handles native keyboard raising and sheet gestures.
  - Do NOT add `"DOM"` to `tsconfig.json` or use any DOM globals/HTML tags.
- **Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`.
  2. `npm test` exits `0` (all prior tests + `tests/markdown-blocks.test.ts`).
  3. Cross-platform DOM audit excluding `client/web/` returns **0 hits**; forbidden-hack audit returns **0 hits**.
  4. `paseo plugin reload chat-annotations && paseo plugin ls chat-annotations` shows `STATUS: running` with empty `ERROR`.
  5. Real mobile device E2E check (iOS / Android Paseo App): 0-pending mobile pill visible (Desktop still hidden at 0 pending), recent assistant messages load & segment cleanly, `Add & Continue` queues multiple annotations without closing picker, soft keyboard does not cover `TextInput`, Paste/Custom works via OS paste, Queue view shows `#1..#N`, both **Send now** and native **Send** deliver & clear chips/pill, cross-device sync with Desktop verified.

---

### Stage 10 *(Optional / Post-MVP)* — Paseo Plugin Registry Publication

- **Scope**: `OVERVIEW.md`, `OVERVIEW.zh-CN.md` (plain facts, sentence case, zero `paseo plugin add` / `npm install` commands per `publishing.md`), `assets/icon.png`, English default `media` + `translations["zh-CN"].media` screenshots, verified `Apache-2.0` `LICENSE` + `NOTICE.md` (crediting `zai-org/ZCode`), `package.json` `files` audit (`npm pack --dry-run`), and PR to Paseo Plugin Registry (`getpaseo/plugins`).

---

## 4. Reusable Prompt Templates & Structured Commit Handoff

Use these templates across execution (fast model) and review (flagship model) conversations so structured handoff metadata lives directly in Git commit messages and each side automatically emits the copy-pasteable next prompt (ping-pong handoff: Executor → Review Prompt → Reviewer → Next Stage Execution Prompt).

### 通用执行提示词模板（快速模型）

```markdown
请先阅读 AGENTS.md、docs/01-official-api-and-architecture.md 和 docs/02-phased-plan-and-workflow.md 中的 Stage <N> 规范。

本次会话只执行 Stage <N>：
- 严格只创建/修改 Stage <N>「Allowed Files」列出的文件，严禁越界、严禁提前做后续 Stage、严禁修改 ~/.paseo/plugins/ 下的受管目录。
- 严格遵守 Stage <N> 的「Explicit Non-Goals & Forbidden Actions」以及 AGENTS.md 护栏。
- 完成后亲自运行 Stage <N> 的全部「Objective Acceptance Checks」验收命令，全部通过后再提交。
- 提交到 origin/main 时，必须在 git commit message 正文中包含结构化交接块（供下一轮评审直接读取，无需用户转发）：
  - Verified: <逐条列出已跑命令与结果>
  - Unverified: <列出未验证项，例如 GUI 目视检查；若无则写 none>
  - Handoff / Deviations: <列出与计划的偏差、临时权衡或 Stage N+1 衔接点；若无则写 none>
- 推送完成后，在回复末尾按 docs/02-phased-plan-and-workflow.md 第 4 节的「通用评审提示词模板」，填入 Stage <N> 与本次提交的 short commit hash，直接输出一段可复制粘贴给旗舰模型的评审提示词。
```

### 通用评审提示词模板（旗舰模型）

```markdown
你是本仓库（paseo-chat-annotations）的旗舰评审者，现在只验收 Stage <N>（commit <commit-hash>）。

请按以下顺序完成评审：
1. 阅读 AGENTS.md、docs/01-official-api-and-architecture.md 和 docs/02-phased-plan-and-workflow.md 中的 Stage <N> 规范。
2. 运行 git log -n 5 与 git show <Stage N commit>：务必同时阅读 commit message 正文里的 Verified / Unverified / Handoff 交接块以及完整代码 diff。
3. 严格核查：文件白名单、禁止事项、架构护栏（无 bundle 抓取、无 __reactFiber$、无 data-composer-input、tsconfig 无 "DOM"、RPC 显式 permissions、多 Host 隔离禁 module-level 单例、跨端安全、异步/快照竞态）。
4. 亲自重跑 Stage <N> 全部客观验收命令，不轻信口头汇报；对于 Unverified 中的 GUI 检查项，若无法自动化验证，请明确列出需要我肉眼确认的清单。
5. 小问题直接修复并立即 commit + push 到 origin/main；验收通过后更新 docs/02-phased-plan-and-workflow.md 状态表并 push。
6. 最后直接给我一段可复制粘贴给快速模型执行的「Stage <N+1> 执行提示词」（必须保留：① git commit message 结构化交接块要求；② 执行者推送后直接输出带 commit hash 的 Stage <N+1> 评审提示词的要求；③ 本轮评审发现的注意事项）。
```
