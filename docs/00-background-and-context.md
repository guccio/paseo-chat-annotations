# Background & Verified Context

Last verified: `2026-12-29` on macOS (local Paseo Desktop & daemon `0.23.0`, upgraded from `0.22.4` on `2026-12-29`).

## 1. User Problem Statement

- The user uses Paseo across **3 hosts** (including this local Mac and a Windows machine) and relies heavily on Codex-style chat text annotations (select text in a chat → attach a comment → send with prompt or ask in a new chat).
- On `2026-12-29`, after upgrading local Paseo Desktop to `0.23.0`:
  - `Codex Style Annotations` (`quote-notes`) stopped showing its floating menu when selecting text in **all chats** — including chats on older remote hosts.
  - The user also confirmed on a Windows machine: the menu worked on the older Paseo version and stopped appearing immediately after upgrading that machine to `0.23`.
- Goal: build a clean, durable replacement plugin using Paseo `0.23.0+` official APIs, deploy it across all 3 hosts, and consider publishing it to the Paseo Plugin Registry.

## 2. Why `quote-notes` (`Codex Style Annotations`) Broke on Paseo `0.23.0`

**Verified installation state (local Mac, `2026-12-29`):**
- Plugin ID: `quote-notes`
- Source: `https://github.com/xzthemeofsss/paseo-plugins.git` (`plugins.paseo.sh/xzthemeofsss/quote-notes`)
- Installed commit: `5ce9252` (on top of `v0.2.2` / `24f16a4`, which was still `origin/HEAD` on `2026-12-29`)
- Manifest requirement: `requirements.paseo: ">=0.11.4"`
- Other installed plugins on this host: `better-paseo` (`b60318a`), `project-groups` (`85e7b37`).

**Verified failure #1 — initialization aborts silently (why the menu never appears):**
- `~/Library/Logs/Paseo/main.log` logged repeated warnings on `2026-12-29`:
  ```text
  [warn]  annotation_initialization_failed [object Object]
  ```
- In `client/web.ts:431-439`, `installSelectionBar()` awaits `discoverInstallationOwner()` before calling `installOwnedSelectionBar()`. When it rejects, no DOM overlay or selection listener is ever mounted, and the error is only logged via `console.warn`.
- In `client/host-draft-bridge.ts:373-390`, `discoverInstallationOwner()` fetches `<script>` URLs sequentially and checks `if (!source.includes("pluginRegistry")) continue;`, then runs `resolveModuleIds(source, { registry: ["pluginRegistry", "useInstalledPlugins"] })`.
- In Paseo `0.23.0`'s `/Applications/Paseo.app/Contents/Resources/app-dist/index.html`, script order is:
  1. `__expo-metro-runtime-ed4c1cfa6193d76fc294130e42bd1916.js`
  2. `__common-e5e8f25a82c9ffd9e67d8363984eb412.js` — **contains `"pluginRegistry"` (via `useHostFeature(t,"pluginRegistry")`), does NOT contain `"useInstalledPlugins"`**
  3. `index-64078b428f74cebbc7542c5dda7698b9.js` — contains both exports (module `803`)
- Reproduced directly with Node against the local `0.23.0` bundle: scanning `__common-*.js` throws `当前 Paseo 的 registry 契约不明确 (matches=0)` before the loop ever reaches `index-*.js`.
- **Why remote/older hosts were also broken:** Client plugin bundles run inside the local **Desktop `0.23.0` renderer**, so regardless of which remote host owns a chat, the plugin scans the local `0.23.0` `app-dist` scripts and fails identically.

**Verified failure #2 — removed composer `<textarea>` selector:**
- Paseo replaced `<textarea data-composer-input>` with a Tiptap/ProseMirror `contenteditable` rich-text `PromptEditor` (see upstream `getpaseo/paseo#14680`, closed as `not_planned` with pointer to Discussion `#7566`).
- Verified across all 32 `.js` files in local `0.23.0` `app-dist`: `data-composer-input` and `composer-input` have **0 occurrences**.
- `quote-notes` hard-codes `textarea[data-composer-input]` and `instanceof HTMLTextAreaElement` in both `client/web.ts` and `client/host-draft-bridge.ts`, so writing quotes to the chat composer would also fail even after fixing initialization.

**Verified non-conflict:**
- Checked `better-paseo` (`b60318a`) and `project-groups` (`85e7b37`): neither references `quote-notes`, `data-paseo-quote`, or `pluginRegistry`. The failure is strictly inside `quote-notes`'s own initialization.

**Upstream status as of `2026-12-29`:**
- `xzthemeofsss/paseo-plugins` `main` is still at `v0.2.2` (`24f16a4`).
- Open PR `#16` / Issue `#15` only address split `0.22.x` terminal/diff/editor chunks (`host-source-bridge.ts`), not merged and not covering the `0.23.0` `__common-*.js` ordering bug or rich-text composer.

## 3. Audit of `neunzig-zehn/paseo-annotations` (`b921586`)

Checked on `2026-12-29` (`pushed_at: 2026-10-08`, `@getpaseo/plugin: 0.11.1`, `requirements.paseo: ">=0.11.1"`, MIT license, open issues `#1`, `#2`, `#3`):

**What it does well (design worth keeping / learning from):**
- Zero JS bundle scraping (no `globalThis.__r`, no `document.scripts` scanning, no `useDraftStore` probing).
- Multi-host ownership via official `client.paseo.agents.list({ subscribe: {} })` (`client/agents.ts`).
- Plugin-owned server storage via RPC (`listAnnotations`, `saveAnnotations`, `removeAnnotations`).
- Composer pill via official `addComposerPill` with a **Send now** button calling official `paseo.agents.ref(agentId).send(...)` (`client/pill.tsx`).
- **Ask in new chat** via official `paseo.workspaces.ref(workspaceId).agents.create(...)` (`client/actions.ts`).
- Chat-only scope (does not attempt terminal/diff/editor interception).

**Verified selector status in Paseo `0.23.0` `app-dist`:**

| Selector / Token | Present in `0.23.0` `index-*.js` | Role in `paseo-annotations` |
| --- | --- | --- |
| `agent-chat-scroll` | Yes | Chat transcript container |
| `data-message-id` | Yes | Transcript row anchor |
| `user-message` / `assistant-message` | Yes | Message role detection |
| `message-input-root` | Yes | Composer outer container |
| `workspace-pane-` | Yes | Split-pane boundary |
| `workspace-deck-entry-` | Yes | Active server/workspace fallback |
| `data-paseo-markdown-tag` / `data-paseo-markdown-language` | Yes | Markdown code-block hints |
| `data-pmono` | Yes | Monospace surface detection |
| `paseo:web-notification-click` | Yes | Open newly created chat tab |
| `@paseo:app-settings` / `@paseo:settings` | Yes | Default send behavior lookup |
| `@getpaseo/plugin/client/react-native` | Yes | Legacy compatibility import |
| `data-composer-input` | **No (0 hits across 32 files)** | Breaks `send-hook.ts`, `composerAround`, `focusComposerWhenShown` |
| `workspace-tab-agent_` | **No** (fallback only) | Primary path uses React fiber `memoizedProps.agentId` (untested at runtime on `0.23.0`) |

**Takeaway:**
- `paseo-annotations` is much cleaner architecturally than `quote-notes`, and its pill-based **Send now** flow avoids `data-composer-input`.
- However, its automatic send hook (`client/web/send-hook.ts`) and `<textarea>` editing helpers (`insertIntoComposer` / `deleteFromComposer`) are definitely broken on `0.23.0`.
- It also has unverified runtime assumptions (`agentIdFromFiber` depth `120`, open issue `#3` on matching wrong word, open issue `#1` on multi-host passage tinting) and depends on `@getpaseo/plugin: 0.11.1`.
