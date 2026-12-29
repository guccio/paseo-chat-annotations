# paseo-chat-annotations

A clean, official-SDK-first **chat annotations plugin for Paseo `0.23.0+`**.

Select text in an agent chat, attach a comment, and send annotations reliably across multiple hosts — without scraping Paseo's minified JS bundles or depending on the removed `<textarea data-composer-input>` DOM element.

> **Current status (2026-12-29):** Stage 0 architecture audit, Paseo `0.23.0` runtime/SDK verification, and staged execution plan are **complete** (with 3 optional product UX defaults awaiting final user sign-off). Ready for Stage 1 execution.

## Why This Project Exists

After upgrading Paseo Desktop to `0.23.0` on `2026-12-29`, existing chat-annotation plugins stopped working:

- **`quote-notes` (`Codex Style Annotations`, `xzthemeofsss/paseo-plugins` v0.2.2)** fails completely during client initialization (`annotation_initialization_failed`) because it scrapes internal Metro bundle modules (`pluginRegistry` / `useInstalledPlugins`) and hits Paseo `0.23.0`'s split `__common-*.js` chunk before `index-*.js`. Even past initialization, it relies on `textarea[data-composer-input]`, which no longer exists in `0.23.0`.
- **`neunzig-zehn/paseo-annotations` (`b921586`)** avoids bundle scraping and is much cleaner, but its automatic send hook (`client/web/send-hook.ts`) and composer focusing also depend on `textarea[data-composer-input]`.

Meanwhile, Paseo `0.23.0` now exposes official plugin APIs (`client.composers()`, `addAttachmentSource`, `addComposerPill` / `addComposerPillItem`, `client.paseo.agents.list()`, `paseo.agents.ref().send()`, `paseo.workspaces.ref().agents.create()`) that eliminate almost every fragile hack previously used by both plugins.

## Target Goals

1. **Reliable on Paseo `0.23.0+`** — zero JS bundle scraping (`__r`, `document.scripts`), zero reliance on `<textarea data-composer-input>` or ProseMirror internals.
2. **Multi-host safe** — one selection produces one toolbar and routes actions strictly to the owning host.
3. **Deployable to all 3 user hosts** — clean Git-based installation and updates across the user's Paseo hosts (macOS / Windows / remote hosts).
4. **Registry-ready (phase later)** — cross-platform safe (graceful no-op outside web/desktop), bilingual copy (`en` / `zh-CN`), MIT license & proper attribution if any MIT ideas/code are reused.

## Documentation Index

| Document | Purpose |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | Engineering constraints, doc-truth rules, and the staged multi-conversation execution/review workflow |
| [docs/00-background-and-context.md](./docs/00-background-and-context.md) | Verified root-cause audits of `quote-notes`, `paseo-annotations`, and Paseo `0.23.0` bundle facts |
| [docs/01-official-api-and-architecture.md](./docs/01-official-api-and-architecture.md) | Paseo `0.23.0` official API matrix, minimal DOM boundary, and open decisions for the planning phase |
| [docs/02-phased-plan-and-workflow.md](./docs/02-phased-plan-and-workflow.md) | Draft stage-by-stage roadmap designed for fast-model execution + flagship-model review gates |
| [docs/03-environment-and-deployment.md](./docs/03-environment-and-deployment.md) | Verified local environment, plugin development rules, 3-host rollout checklist, and registry publishing notes |

## Handoff Note for Execution & Review Sessions

- Start every execution session by reading [AGENTS.md](./AGENTS.md), the locked architecture in [docs/01-official-api-and-architecture.md](./docs/01-official-api-and-architecture.md), and the exact Stage specification in [docs/02-phased-plan-and-workflow.md](./docs/02-phased-plan-and-workflow.md).
- Implement **only** the assigned Stage's allowed file list and verify every acceptance command before committing and pushing to `origin/main`.
