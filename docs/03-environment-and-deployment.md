# Environment, Deployment & Publishing Notes

Last verified: `2026-12-29` (Stage 0 re-verification against local Paseo `0.23.0` and `https://paseo.sh/docs/reference/plugins.md`).

## 1. Verified Local Environment (Host 1: `vmac-mini`)

| Item | Verified Value |
| --- | --- |
| Project path | `/Users/guccio/Dev/paseo-chat-annotations` |
| Paseo local project ID | `prj_aadf50e821e58910` (`kind: git`) |
| GitHub remote | `git@github.com:guccio/paseo-chat-annotations.git` (public) |
| Local Git identity | `guccio <guccio@gmail.com>` |
| Paseo CLI / daemon version | `0.23.0` (`desktopManaged: true`, `home: /Users/guccio/.paseo`) |
| Server ID / Hostname | `srv_ILKJZSVZRRHT` / `vmac-mini` |
| Listen / Relay | `127.0.0.1:6767`, `192.168.111.95:6767`, self-hosted TLS relay (`requireProtectedSecurity: true`) |
| `pluginsEnabled` | `true` (verified via active running plugins) |
| Currently installed plugins | `better-paseo` (`b60318aa`), `project-groups` (`85e7b371`), `quote-notes` (`5ce92527`) |
| Bundled app renderer bundle | `/Applications/Paseo.app/Contents/Resources/app-dist/_expo/static/js/web/` |
| Plugin data directory | `/Users/guccio/.paseo/plugin-data/chat-annotations` (auto-created by Paseo `0.23.0` on load) |

## 2. Target 3-Host Rollout Inventory

Fill in exact hostnames, patch versions, and verification dates during Stage 7 (never commit tokens, passwords, or pairing offers):

| Host | OS / Topology | Paseo Version | `quote-notes` Disabled? | `chat-annotations` Installed? | Verified Date |
| --- | --- | --- | --- | --- | --- |
| Host 1 (`vmac-mini`, local) | macOS, Desktop-managed | `0.23.0` *(verified)* | No (still active; disable in Stage 5) | No | — |
| Host 2 (Second Mac) | macOS *(exact hostname/topology TBD)* | `0.23.0` *(user-reported; verify in Stage 7)* | TBD | No | — |
| Host 3 (Windows) | Windows *(exact hostname/topology TBD)* | `0.23` *(user-reported; verify exact patch in Stage 7)* | TBD | No | — |

## 3. Verified Local Development & Rollout Commands

All commands below were verified against `paseo plugin --help` (`0.23.0`) and `https://paseo.sh/docs/reference/plugins.md` on `2026-12-29`.

### Local Development (Host 1 — Local Path Install)

Never edit files inside `~/.paseo/plugins/<id>/...`. Install the repo by absolute local path so `paseo plugin reload` picks up edits directly:

```bash
# Typecheck and test before every reload
npm run typecheck && npm test

# First-time local install (Stage 2)
paseo plugin install /Users/guccio/Dev/paseo-chat-annotations

# Reload after edits
paseo plugin reload chat-annotations
paseo plugin ls chat-annotations
paseo plugin logs chat-annotations
```

Before live selection-bar testing (Stage 5) on any host, disable `quote-notes` first so two selection bars never collide:

```bash
paseo plugin disable quote-notes
```

### Multi-Host Rollout via GitHub (Stage 7)

After pushing verified code to `origin/main`, install from GitHub on remote hosts (or paste `github:guccio/paseo-chat-annotations` in Paseo **Settings → Plugins**):

```bash
# On each host (or via `paseo --host <url> plugin ...`)
paseo plugin disable quote-notes
paseo plugin install github:guccio/paseo-chat-annotations --ref main
paseo plugin ls chat-annotations
```

Subsequent updates across hosts:

```bash
paseo plugin update chat-annotations
```

*(Note: Paseo also accepts full URL form `https://github.com/guccio/paseo-chat-annotations.git --ref main`, and `paseo plugin add` is an alias for `paseo plugin install`.)*

## 4. Registry Publishing Checklist (Optional — Stage 10)

Verified against `https://paseo.sh/docs/plugins/publishing.md` and `getpaseo/plugins/REVIEW.md`:

- Clean `Apache-2.0` `LICENSE` (migrated in Stage 8A, matching Paseo's own license) and `NOTICE.md` (crediting `zai-org/ZCode` and preserving required Apache-2.0 §4 attribution notices), both included in `package.json` `files`.
- Accurate `requirements.paseo` (`>=0.23.0`) matching actual APIs used.
- `OVERVIEW.md` (and optional `OVERVIEW.zh-CN.md`): plain facts, sentence case, covering (1) what it does, (2) how it works, (3) setup/requirements, (4) data/permissions/limits — **must NOT contain `paseo plugin add`, `npm install`, or `npm i`**, badges, changelogs, or marketing.
- `icon` PNG inside package, default English `media` screenshots (`Settings → Language → English`), localized `translations["zh-CN"].media` screenshots, all asset folders listed in `package.json` `files`.
- Cross-platform audit confirming zero DOM globals outside `client/web/` (gated on `Platform.OS === "web"`), no `"DOM"` in `tsconfig.json`, and zero internal bundle scraping or React fiber walking.
