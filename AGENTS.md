# Engineering & Workflow Rules (`AGENTS.md`)

These rules apply to every planning, implementation, and review conversation in this repository.

## 1. Documentation & Truthfulness ("文档事实化")

- Documentation must always reflect the **current verified state of the repository and Paseo runtime**, never aspirational behavior.
- Clearly distinguish between:
  - **Verified facts** (backed by command output, source files, logs, or official docs with dates/versions),
  - **Design decisions / proposals** (to be confirmed during planning), and
  - **Unverified / TBD items** (must be tested before being marked done).
- Whenever a stage changes behavior, architecture, selectors, or deployment status, update the corresponding doc(s) in the **same commit** or before closing the stage review.
- Do not fabricate versions, API signatures, test results, or upstream status. Check actual Paseo SDK types (`@getpaseo/plugin`) and `https://paseo.sh/docs/reference/plugins.md` before coding.

## 2. Git & Remote Sync Discipline

- Remote public repository: `https://github.com/guccio/paseo-chat-annotations` (`git@github.com:guccio/paseo-chat-annotations.git`).
- **Every commit must be pushed immediately** to `origin` so local and remote stay in sync.
- Keep commits small, focused, and clearly scoped to a single stage/fix.
- Never commit secrets, tokens, pairing offers, passwords, or machine-specific credentials.
- Never edit files inside Paseo's managed plugin storage (`~/.paseo/plugins/<id>/...`); develop directly in this repository and install by local path or Git URL.

## 3. Paseo Plugin Architectural Guardrails

Before implementing or reviewing any Paseo plugin change, also read the `paseo-plugin` skill if available in the environment.

- **No JS bundle scraping**: Do NOT read `globalThis.__r`, fetch `document.scripts`, or regex-match minified Metro chunks.
- **No composer DOM hacking**: Do NOT query `textarea[data-composer-input]`, mutate ProseMirror/Tiptap internals, or hijack native `Enter` / Send buttons with synthetic value setters. Use `client.composers()` / `useComposer()` / `addAttachmentSource` instead.
- **Minimal isolated DOM boundary**: Only isolate the unavoidable chat text-selection UI (and optional inline highlights) in `client/web/` behind `Platform.OS === "web"` checks. Do NOT add `"DOM"` to `tsconfig.json` or write `/// <reference lib="dom" />`; keep narrow local DOM declarations inside `client/web/dom-types.ts`. List every host selector in `client/web/selectors.ts` so future Paseo updates only touch a single constant table.
- **No React fiber walking**: Do NOT traverse `__reactFiber$` or internal React trees to identify the active agent. Resolve `(serverId, workspaceId, paneId)` from verified host `data-testid` attributes and map to `agentId` through official `client.workspaceLayout(workspaceId).get()`.
- **Cross-platform safety**: Client code runs on desktop, web, iOS, and Android. Never use HTML/DOM globals outside `client/web/` (gated on `Platform.OS === "web"`). Use React Native primitives, `theme.colors`, and `theme.fontSize` with fallbacks for host UI surfaces.
- **Multi-host correctness**: Every client plugin bundle runs inside the same app window for all connected hosts. Scope ownership strictly through `server.host.id` (daemon-reported host ID) + `client.paseo.agents.list({ subscribe: {} })` + `workspace-deck-entry-<serverId>:<workspaceId>` so one text selection produces exactly one toolbar and routes actions to the owning host.
- **Protected-host RPC permissions**: Explicitly set `permissions` on every `defineRpc` / `defineSubscription` (`["workspace.read"]` for reads/search, `["workspace.write"]` for mutations). Never omit `permissions` (which defaults to Owner-only `["daemon.manage"]`).
- **Attribution & Licensing**: Currently `MIT` through Stage 7; approved to transition to `Apache-2.0` with `NOTICE.md` in Stage 8A when adapting `textAnchor` algorithms from `zai-org/ZCode` (`Apache-2.0`). Always preserve upstream attribution, license text, and modification notices in adapted files and `NOTICE.md` (and credit any MIT-derived patterns if reused).
- **Disable conflicting plugins during testing**: While testing on a host, disable `quote-notes` (`Codex Style Annotations`) first to avoid double selection toolbars.

## 4. Multi-Conversation Staged Workflow

This project intentionally separates **planning**, **execution (fast model)**, and **review/acceptance (flagship model)** across separate conversations:

1. **Planning conversation (flagship model)**:
   - Reads `README.md`, `AGENTS.md`, and `docs/00`–`03`.
   - Resolves open design decisions in `docs/01-official-api-and-architecture.md`.
   - Breaks work into small, independently verifiable stages in `docs/02-phased-plan-and-workflow.md`, each with explicit scope, file list, non-goals, and acceptance checks.
   - Commits and pushes the finalized plan.
2. **Execution conversation (fast model) — one stage per conversation**:
   - Reads only the current stage specification and referenced files.
   - Implements strictly that stage's scope (no speculative refactors or jumping ahead).
   - Runs typecheck / tests / audits listed in the stage's acceptance criteria.
   - Commits, pushes, and writes a brief handoff note summarizing what changed, what was verified, and any open questions or deviations.
3. **Review conversation (flagship model) — one review per stage**:
   - Reviews the stage diff against `AGENTS.md`, the stage plan, and actual Paseo `0.23.0` behavior.
   - Fixes small issues directly (in small follow-up commits, pushed immediately).
   - Updates `docs/02-phased-plan-and-workflow.md` to record stage status (`done` / `blocked` / adjusted scope) and verified test evidence before the next execution conversation begins.
4. Repeat steps 2–3 until ready for 3-host rollout and (optionally) registry publication.
