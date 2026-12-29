# Background & Verified Context

Last verified: `2026-12-29` (Stage 0 ruthless re-verification on macOS `vmac-mini`, Paseo Desktop & daemon `0.23.0`, `@getpaseo/plugin@0.23.0`, `@getpaseo/client@0.23.0`, and official docs `https://paseo.sh/docs/reference/plugins.md`).

## 1. User Problem Statement

- The user runs Paseo across **3 hosts**: 2 macOS hosts on `0.23.0` (including local `vmac-mini`) and 1 Windows host on `0.23`, and relies heavily on Codex-style chat text annotations (select text in a chat → attach a comment → send with prompt or ask in a new chat).
- On `2026-12-29`, after upgrading Paseo Desktop to `0.23.0`:
  - `Codex Style Annotations` (`quote-notes`) stopped showing its floating menu when selecting text in **all chats** — including chats on older remote hosts.
  - The same regression reproduced immediately on the Windows machine after upgrading to `0.23`.
- Goal: build a clean, durable replacement plugin using Paseo `0.23.0+` official APIs, deploy it across all 3 hosts first, and later evaluate Paseo Plugin Registry publication.

## 2. Why `quote-notes` (`Codex Style Annotations`) Broke on Paseo `0.23.0`

**Verified installation state (local Mac `vmac-mini`, `2026-12-29` via `paseo plugin ls`):**
- Plugin ID: `quote-notes`
- Source: `plugins.paseo.sh/xzthemeofsss/quote-notes` (`https://github.com/xzthemeofsss/paseo-plugins.git`)
- Installed revision: `5ce92527c99a328b28775c7d745f324f2cc84309`
- Other installed plugins on this host: `better-paseo` (`b60318aa...`), `project-groups` (`85e7b371...`).

**Verified failure #1 — initialization aborts silently (why the menu never appears):**
- `~/Library/Logs/Paseo/main.log` logged repeated `[warn] annotation_initialization_failed [object Object]` entries on `2026-12-29`.
- `quote-notes` scrapes `<script>` tags and `globalThis.__r` to locate internal Metro modules (`pluginRegistry` / `useInstalledPlugins`).
- In Paseo `0.23.0`'s `/Applications/Paseo.app/Contents/Resources/app-dist/_expo/static/js/web/`, `__common-e5e8f25a82c9ffd9e67d8363984eb412.js` loads before `index-64078b428f74cebbc7542c5dda7698b9.js` and contains `"pluginRegistry"` without `"useInstalledPlugins"`, causing initialization to reject before any selection listener mounts.
- Because client bundles execute inside the local Desktop `0.23.0` renderer, this breaks chats on remote/older hosts too.

**Verified failure #2 — removed composer `<textarea>` selector:**
- Paseo `0.23.0` replaced `<textarea data-composer-input>` with a ProseMirror/Tiptap `contenteditable` rich-text editor (`PromptEditor`).
- Verified across all `.js` bundles in `0.23.0` `app-dist`: `data-composer-input` has **0 occurrences**.

## 3. Audit of `neunzig-zehn/paseo-annotations` (`b921586`) & Stage 0 Re-Verification of `0.23.0` DOM

Checked against `/Applications/Paseo.app/Contents/Resources/app-dist/_expo/static/js/web/index-64078b428f74cebbc7542c5dda7698b9.js` on `2026-12-29`:

**What `paseo-annotations` got right:**
- Zero JS bundle scraping (`globalThis.__r`, `document.scripts`, `useDraftStore`).
- Multi-host ownership via official `client.paseo.agents.list({ subscribe: {} })`.
- Plugin-owned server persistence via RPC.
- Official `addComposerPill` / `paseo.agents.ref(agentId).send(...)` / `paseo.workspaces.ref(workspaceId).agents.create(...)`.
- Chat-only scope (no terminal/diff/editor DOM interception).

**What breaks or is obsolete in `paseo-annotations` on Paseo `0.23.0`:**
- `send-hook.ts` and composer insertion/focus helpers depend on `data-composer-input` (`0` occurrences in `0.23.0`).
- Relies on React fiber walking (`agentIdFromFiber` depth `120`) and `paseo:web-notification-click` custom event dispatch — **both are now completely unnecessary in `0.23.0`** (see verified DOM + `workspaceLayout` findings below).
- Targets legacy `@getpaseo/plugin: 0.11.1` (predating `client.composers()`, `addAttachmentSource`, `addComposerPillItem`, `workspaceLayout`, `server.dataDir`, `server.host`, `defineTranslations`, and protected-host RPC `permissions`).

**Verified `0.23.0` Desktop DOM & Runtime Facts (re-verified directly in `index-64078b428f74cebbc7542c5dda7698b9.js`):**

| Selector / Mechanism | Verified in `0.23.0` `index-*.js`? | Exact Verified Evidence & Role |
| --- | --- | --- |
| `[data-testid="agent-chat-scroll"]` | **Yes** (`@14043153`) | Chat transcript scroll container (`id="agent-chat-scroll-web-dom-virtualized"` or `web-dom-scroll`) |
| `[data-message-id]` | **Yes** (`@14042140`, `@14042448`) | History & live-head row wrapper (`data-history-row-id`, `data-message-id`, `data-plugin-row`) |
| `[data-testid="user-message"]` / `[data-testid="assistant-message"]` | **Yes** (`@13774457`, `@9866530`) | Message role detection |
| `[data-testid^="workspace-deck-entry-"]` | **Yes** (`@13575473`) | `<RetainedPanel testID={\`workspace-deck-entry-${n.serverId}:${n.workspaceId}\`} />` — gives **exact `(serverId, workspaceId)`** |
| `[data-testid^="workspace-pane-"]` | **Yes** (`@14697086`) | `<WorkspacePaneSurface testID={\`workspace-pane-${p}\`} />` — gives **exact `paneId`** (note: earlier draft only grepped string matches; verified actual `testID` render in Stage 0!) |
| `[data-testid="workspace-explorer-sidebar"]` | **Yes** (`@14689471`) | Explorer dock container when an agent tab is opened inside Explorer |
| `AssistantSelectionCopySurface` (`onCopy`) | **Yes** (`@14175450`, module `4504`) | React `onCopy` handler on `<div style={{ display: "contents" }}>` calls `createPromptSelectionText` / `createAssistantSelectionClipboardContent` and writes Markdown to `clipboardData.setData("text/plain", ...)` |
| `[data-paseo-markdown-tag]` | **Yes** (`@8387408`) | Markdown element metadata (`pre`, `code`, `img`, etc.) |
| `data-composer-input` | **No (0 occurrences)** | Removed when Paseo switched to ProseMirror/Tiptap `PromptEditor` |
| `workspace-tab-agent_` | **No** | Obsolete; replaced by `workspace-pane-<paneId>` + official `client.workspaceLayout(workspaceId).get()` |

## 4. Stage 0 Audit Corrections Over Earlier Draft Docs (`docs/01–03`)

During Stage 0 ruthless re-verification on `2026-12-29`, the following issues in the initial draft docs were identified and corrected:

1. **Docs URL fixed**: `https://paseo.sh/docs/plugins/reference.md` HTTP 301-redirects to canonical `https://paseo.sh/docs/reference/plugins.md`. Updated in `AGENTS.md` and `docs/01`.
2. **Pure Option A (`addAttachmentSource` alone) overturned**: Verified in `index-*.js` (`@12954326`, `@8057242`) and `attachments.d.ts` that `PluginAttachmentItem` requires `url: z.url()`, clicking a composer attachment chip always calls `openExternalUrl(item.url)` (cannot open an editor), and `composer.addAttachment` deduplicates by `item.id` without updating in place. Adopted **Refined Option C** (authoritative daemon store + synced composer attachment for native Enter/Send + `addComposerPillItem` RN popover for editing/Send now).
3. **React fiber walking (`__reactFiber$`) eliminated**: Verified `workspace-deck-entry-<serverId>:<workspaceId>` + `workspace-pane-<paneId>` + `workspace-explorer-sidebar` + official `client.workspaceLayout(workspaceId).get()` deterministically resolve `(serverId, workspaceId, agentId)` without touching React internals.
4. **`navigation.openAgent` on `PluginClientContext` corrected**: `navigation` is only passed to React surface props (`PluginSurfaceProps`), NOT on `PluginClientContext`. For **"Ask in new chat"** triggered from the web toolbar, official `client.workspaceLayout(workspaceId).open({ panelId: "paseo/agent", params: { agentId } })` is directly available on `PluginClientContext` (and eliminates `paseo:web-notification-click`).
5. **Protected-host RPC `permissions` locked**: Verified in `rpc.d.ts` that omitting `permissions` defaults to Owner-only `["daemon.manage"]`. Every RPC now explicitly specifies `permissions: ["workspace.read"]` or `["workspace.write"]`.
6. **"Unreleased API" docs notes verified LIVE in `0.23.0`**: Although `plugins-reference.md` still carries an older "Unreleased API" banner on `server.dataDir`, `server.host`, and `defineTranslations`, all three are verified present in `@getpaseo/plugin@0.23.0` `.d.ts` AND in local `0.23.0` `app.asar` / `index-*.js`.
7. **Stage granularity tightened**: Original `docs/02` Stages 2 & 3 were too coarse for reliable fast-model execution; split into 7 crisp MVP stages (Stages 1–7) plus optional Stages 8–9, each with strict file allowlists, forbidden actions, and objective verification commands.
8. **3-host inventory corrected**: Updated `docs/03` to match user's actual 3 hosts (2 macOS `0.23.0` + 1 Windows `0.23`) and exact verified `paseo plugin install` Git source syntax.
