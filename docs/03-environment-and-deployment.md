# Environment, Deployment & Publishing Notes

Last verified: `2026-12-29`.

## 1. Verified Local Environment (This Mac)

| Item | Verified Value |
| --- | --- |
| Project path | `/Users/guccio/Dev/paseo-chat-annotations` |
| Paseo local project ID | `prj_aadf50e821e58910` (`kind: git`) |
| GitHub remote | `git@github.com:guccio/paseo-chat-annotations.git` (public) |
| Local Git identity | `guccio <guccio@gmail.com>` |
| Paseo CLI / daemon version | `0.23.0` (`desktopManaged: true`, `home: /Users/guccio/.paseo`) |
| Listen / Relay | `127.0.0.1:6767`, `192.168.111.95:6767`, self-hosted TLS relay enabled |
| `pluginsEnabled` | `true` (already enabled on local daemon) |
| Currently installed plugins | `better-paseo` (`b60318a`), `project-groups` (`85e7b37`), `quote-notes` (`5ce9252`) |
| Bundled app renderer bundle | `/Applications/Paseo.app/Contents/Resources/app-dist/` |

## 2. Target 3-Host Rollout Inventory

Fill in verified details during Stage 6 (do not commit secrets, tokens, or passwords):

| Host | OS / Topology | Paseo Version | `quote-notes` Disabled? | New Plugin Installed? | Verified Date |
| --- | --- | --- | --- | --- | --- |
| Host 1 (`vmac-mini`, local) | macOS, Desktop-managed | `0.23.0` | No (still active) | No | — |
| Host 2 (Windows) | Windows *(TBD topology)* | `0.23` *(exact patch TBD)* | TBD | No | — |
| Host 3 *(TBD)* | TBD | TBD | TBD | No | — |

## 3. Local Development & Install Commands

During development, install by **absolute local path** so `paseo plugin reload <id>` picks up edits directly:

```bash
# Check daemon and plugins
paseo daemon status --json
paseo plugin ls

# When Stage 1 is ready:
paseo plugin install /Users/guccio/Dev/paseo-chat-annotations
paseo plugin reload <plugin-id>
```

Before testing the floating selection bar on a host, disable `quote-notes` first so two selection bars do not overlap:

```bash
paseo plugin disable quote-notes
```

For production rollout across the 3 hosts (after pushing to GitHub):

```bash
paseo plugin install https://github.com/guccio/paseo-chat-annotations.git
```

*(Note: verify exact CLI subcommands with `paseo plugin --help` during Stage 6; remote hosts need the command run against the target daemon or installed via Paseo Settings → Plugins.)*

## 4. Registry Publishing Checklist (If Pursued in Stage 7)

- Clean MIT `LICENSE` and `NOTICE.md` (crediting any reused MIT code/design ideas from `paseo-annotations` / `quote-notes`).
- Accurate `requirements.paseo` matching actual APIs used (check both daemon and app requirements).
- `OVERVIEW.md` (and optional `OVERVIEW.zh-CN.md`), icon asset, and screenshots captured from the real running plugin.
- Cross-platform audit confirming no DOM usage outside `client/web/` gated by `Platform.OS === "web"`.
- Zero internal bundle scraping or undocumented private APIs beyond the documented minimal selection-bar DOM boundary.
- Confirm exact registry submission requirements against `https://paseo.sh/docs/plugins/publishing.md`.
