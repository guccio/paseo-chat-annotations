# Proposal: Mobile Native Batch Annotations (Post-MVP Roadmap Candidate)

- **Status**: `APPROVED FOR POST-MVP — Adopted as Stage 9 in docs/02-phased-plan-and-workflow.md` *(reordered strictly after Desktop ZCode-style marks Stages 8A–8C per user priority `2026-12-30`; zero impact on Stages 6–7)*
- **Author**: Stage 3 Review Session (`2026-12-30`)
- **Peer Reviewed & Locked By**: Chief Architect / Master Planner (`2026-12-30`)
- **Roadmap Slot**: **Stage 9 (Post-MVP — Mobile, strictly last before Registry Stage 10)** — scheduled after Desktop ZCode-style marks (**Stages 8A–8C**)

> **Truthfulness legend (same contract as `docs/01`):**
> - **Verified fact**: Confirmed directly against `@getpaseo/plugin@0.23.0` `.d.ts`, `@getpaseo/client@0.23.0` `.d.ts`, `@getpaseo/protocol@0.23.0` schemas, or real device runtime testing.
> - **Proposal / Design option**: Candidate design for the planning conversation to critique, adjust, or lock.
> - **Open decision (D1–D5)**: Items explicitly left for peer-review alignment before adding to `docs/02`.

---

## 1. Motivation & Verified Mobile Baseline

### Verified Facts
1. **Live mobile smoke test (`2026-12-30`, Stage 3)**: On Paseo mobile App connected to the local macOS daemon, the composer `+` menu natively renders `附加 聊天注释` (`MessageSquareQuote` icon) and opens the localized search sheet (`搜索已保存的注释...`) with clean RPC round-trip (`无结果`, zero errors).
2. **What Stages 1–4 + 6 already give mobile for free**:
   - Cross-device daemon persistence (`server.dataDir/annotations.json`): desktop and mobile share the exact same pending annotation queue per `agentId`.
   - Native React Native management popover (`addComposerPillItem` → bottom sheet on compact layouts): view, inline edit, delete, clear all, **Send now**, and **Insert as text**.
   - Native attachment sync (`addAttachmentSource` + `composer.addAttachment`): pressing mobile's native Send button delivers all pending annotations cleanly and reconciles removal.
3. **The single remaining gap on native iOS / Android**:
   - Stage 5's in-bubble text-selection toolbar relies on browser DOM (`document.getSelection()`, `ShadowRoot`) and is gated on `Platform.OS === "web"`.
   - Paseo `0.23.0` does **not** expose a native React Native text-selection hook or message long-press menu contribution on chat bubbles.
   - Consequently, on native mobile App, users can *manage and send* annotations created on desktop, but have **no native workflow to create new annotations in batch** while developing from a phone.

### Goal
Provide a **100% official, zero-DOM, zero-hack React Native workflow** on iOS and Android that lets a user rapidly queue multiple quoted excerpts + comments from an agent chat ("Tap-to-Quote" recent message blocks + paste/custom excerpt fallback) and send them together via native Send, **Send now**, or **Ask in new chat**.

---

## 2. Verified Paseo `0.23.0` APIs & Constraints

All APIs below were verified directly against `node_modules/@getpaseo/plugin@0.23.0`, `@getpaseo/client@0.23.0`, and `@getpaseo/protocol@0.23.0`:

| Capability | Verified `0.23.0` Contract | Source Verified | Notes / Constraints |
| --- | --- | --- | --- |
| Platform detection | `layout.platform: "ios" \| "android" \| "web"` & `layout.compact: boolean` on every `PluginHostProps` | `@getpaseo/plugin` `dist/client/contracts.d.ts` (`L17-L27`) | Allows distinguishing native mobile (`ios` / `android`) from Desktop/Web (`web`) cleanly without DOM sniffing |
| Thumb-zone entry + sheet | `addComposerPillItem` → `PluginComposerPillItemProps` (`workspaceId`, `agentId`, `layout`, `openPopover`, `openScreen`) | `dist/client/contracts.d.ts` (`L82-L97`) | `openPopover` renders a native bottom sheet capped at 80% height on compact layouts; `openScreen` navigates to a full-height plugin screen |
| Full-height mobile route | `addScreen` → `PluginScreenProps` (`params`, `theme`, `layout`, `navigation`, `openScreen`) | `dist/client/contracts.d.ts` (`L65-L69`) | Optional alternative/companion to 80% bottom sheet when keyboard is open on phones |
| Workspace header button | `addHeaderButton` → `PluginHeaderButtonContribution` (`behavior: { type: "popover" \| "action" \| "menu" }`) | `dist/client/buttons.d.ts` (`L55-L59`) | Alternative entry point in workspace header (less thumb-reachable than composer pill) |
| Slash command | `addSlashCommand` (`context: "agent"`, `onSubmit({ agent, workspace, args, ... })`) | `dist/client/contracts.d.ts` (`L579-L594`) | Sends nothing to the agent; optional power-user shortcut |
| Composer item (`addComposerItem`) | `PluginComposerItemProps extends PluginHostProps` (only `theme`, `host`, `layout` + `useComposer()`) | `dist/client/composer.d.ts` (`L65-L69`) | **NOT suitable as primary entry**: does not receive `agentId` or `openPopover` |
| Recent chat messages (raw Markdown) | `paseo.agents.ref(agentId).timeline.refetch({ direction: "tail", limit, projection: "projected", wholeTurns: true, signal })` | `@getpaseo/client` `dist/index.d.ts` (`L467`) + `daemon-client-core.d.ts` (`L573-L586`) + `@getpaseo/protocol` `messages.js` (`L1961-L1974`) | Returns `FetchAgentTimelinePayload` with `entries`, `hasOlder`, `startCursor`, `error`. Supports `AbortSignal` (`signal`) |
| Timeline entry payload | `entry.item`: `{ type: "assistant_message", text: string, messageId?: string }` \| `{ type: "user_message", text: string, messageId?: string, ... }`, plus `entry.seqStart`, `entry.seqEnd`, `entry.timestamp`, `entry.collapsed` | `@getpaseo/protocol` `agent-types.d.ts` (`L387-L401`) + `messages.js` (`L5260-L5271`) | Under `projection: "projected"`, streamed assistant chunks are already merged (`collapsed: ["assistant_merge"]`), and `item.text` is **already clean raw Markdown** (no synthetic copy hack needed!) |
| Daemon persistence & sync | Existing `annotations.add` / `update` / `remove` / `clear` RPCs + `AnnotationStore` + `ComposerSyncController` | `shared/rpc.ts`, `client/annotation-store.ts`, `client/composer-sync.ts` | **Zero server/RPC/schema changes required** |

---

## 3. Proposed UX & Entry-Point Options (For Peer Review)

### 3.1 Entry-Point Comparison (Open Decision **D1**)

| Option | Surface | Desktop (`web`) impact | Mobile (`ios`/`android`) UX | Pros / Cons |
| --- | --- | --- | --- | --- |
| **M1 (Recommended)** | Extend existing `AnnotationsPill` (`addComposerPillItem`) | **Zero change on Desktop**: when `layout.platform === "web"` and `pendingCount === 0`, continue returning `null` | When `layout.platform !== "web"` and `pendingCount === 0`, render a compact `<ComposerPill icon="MessageSquareQuote" label={t("pill.annotate")} />`. When `pendingCount > 0`, show `N 条注释` as usual. Opening it shows **Queue + Add** | **Pros**: Single unified surface; sits directly above composer in thumb zone; zero extra chrome on Desktop. **Cons**: Uses 1 small pill slot above mobile composer even at 0 pending (can be mitigated by user toggle or compact label) |
| **M2** | Separate `addHeaderButton` (mobile-only) | Hidden on `web` | Top header icon opens the annotation picker/queue popover | **Pros**: Keeps composer row 100% empty at 0 pending. **Cons**: Top-right header is harder to reach one-handed on tall phones; splits "create" and "manage" across two surfaces |
| **M3 (Hybrid with M1)** | Pill opens bottom sheet for **Queue** (fast review/send) + **"Add from chat"** button navigates to a dedicated `addScreen` (or stays inside sheet) | Zero change on Desktop (or optional "+ Add" button inside Desktop popover too for parity/accessibility) | Full-screen height for browsing Markdown blocks + editing comments comfortably with the iOS/Android soft keyboard open | **Pros**: Avoids cramped vertical space when soft keyboard covers ~40% of an 80%-capped bottom sheet. **Cons**: One extra navigation transition (`openScreen` → back to agent via `navigation.openAgent` / system back) |

> **Reviewer Recommendation**: Start with **M1** (inline view switch inside `AnnotationsPopover` bottom sheet for Queue ↔ Add Quote) OR **M3** if real iOS testing shows the soft keyboard makes the 80% bottom sheet too cramped. Worth aligning with the planning conversation on **D1** and **D2** below before implementation.

---

### 3.2 Core Mobile Creation Workflow: "Tap-to-Quote" + Paste Fallback

Inside the **Add Annotation** view (whether inside the bottom sheet or dedicated screen), offer two frictionless tabs/modes:

#### Mode A — Pick from Recent Messages (Primary Batch Workflow)
1. **On-demand fetch (no background polling)**:
   - Only when the user opens the Add view, call:
     ```ts
     paseo.agents.ref(agentId).timeline.refetch({
       direction: "tail",
       limit: 30,
       projection: "projected",
       wholeTurns: true,
       signal: abortController.signal,
     })
     ```
   - Cancel via `abortController.abort()` on unmount/close.
   - Show an optional **"Load older"** button when `payload.hasOlder && payload.startCursor` (`direction: "before", cursor: payload.startCursor`).
2. **Message filtering & ordering**:
   - Extract entries whose `item.type === "assistant_message"` or `"user_message"` and `item.text.trim().length > 0`.
   - Display **newest message first** (most recent assistant response at top — immediate zero-scroll access to what the agent just wrote!).
   - Provide a lightweight filter chip: **`Assistant` (default)** vs **`All`** (includes user messages).
3. **Markdown Block Segmentation (`client/markdown-blocks.ts`)**:
   - Split each message's raw Markdown `text` into tap-friendly **Quote Blocks**:
     - **Fenced code blocks** (` ``` ` or `~~~`, matching fence char & length ≥ 3, preserving language tag for display badge like `ts` / `bash`) are kept **atomic** — never split on blank lines inside a code block.
     - **Markdown tables** (consecutive `|...|` lines with separator row) are kept **atomic**.
     - **Headings (`# ...`)**: merged with their immediately following plain paragraph when present (better tap targets); kept standalone if followed by a code block, table, list, another heading, or end-of-message *(locked during planning review `2026-12-30`; fixes earlier stray `(see D3)` cross-reference)*.
     - **Lists** (consecutive `- ` / `* ` / `1. ` items, optionally split per top-level bullet if very long) and **paragraphs** (blank-line separated).
     - **Whole message** quick-pick pill at the top of each message card (useful for short replies).
   - Each block card displays:
     - Block kind badge (`Code · ts`, `Table`, `Paragraph`, `List`, etc.) + 3–4 line clamped preview (using RN `<Text numberOfLines={4}>`).
     - If an existing pending annotation in `store.getByAgent(agentId)` already matches this block's quote (or `messageId` + normalized quote), display a subtle `#1` badge so the user sees what they already annotated.
4. **Rapid Batch Annotating Loop**:
   - Tapping a block opens the inline **Draft Composer** panel (pre-filled with that block's raw Markdown in an **editable** collapsible/compact quote `TextInput` so the user can optionally trim a long code block/paragraph down to the exact 2–3 lines they care about!).
   - User types their comment in the comment `TextInput` (empty comment allowed for pure quotes, matching Desktop behavior).
   - Action buttons:
     - **`Add & Continue`** *(primary)*: calls `annotationStore.add(...)`, shows subtle toast (`Added #2`), clears draft, and **keeps the picker open** so the user can immediately tap the next paragraph/code block and annotate 3–5 points in seconds!
     - **`Add & View Queue`** *(secondary)*: saves and switches back to the Queue view (where they can review all `#1..#N`, hit **Send now**, **Insert as text**, or close sheet and type a final prompt + press native **Send**).
     - *(Optional, after Stage 6)* **`Ask in New Chat`**: directly invokes Stage 6's `askInNewChat` helper with the selected block + question!

#### Mode B — Paste / Custom Excerpt (Precision Fallback)
- For cases where the user used native iOS/Android long-press selection in the chat bubble and tapped **Copy** on a single phrase:
  - Switch to **`Paste / Custom`** tab.
  - Two inputs: **Quoted text** (multiline `TextInput`, user pastes from system clipboard; note: RN core does not bundle clipboard read without `@react-native-clipboard/clipboard`, so standard long-press Paste inside `TextInput` requires **zero** native modules or permissions!) + **Comment** (`TextInput`).
  - Same **`Add & Continue`** / **`Add & View Queue`** actions.

---

## 4. Architecture & Guardrails Compliance

| Guardrail (`AGENTS.md`) | How This Proposal Complies |
| --- | --- |
| Zero DOM / Cross-platform safety | 100% React Native primitives (`View`, `Text`, `Pressable`) + `@getpaseo/plugin/client/ui` (`ComposerPill`, `ScrollView`, `TextInput`, `useToast`). Zero `client/web/` imports, zero HTML, zero `"DOM"` in `tsconfig.json`. |
| No bundle scraping / No fiber walking / No composer DOM hacking | Uses only official `paseo.agents.ref(agentId).timeline.refetch()`, `addComposerPillItem`, `AnnotationStore`, `ComposerSyncController`, and (if M3) `addScreen`. |
| Multi-host isolation | All UI components constructed through the existing `contribute(client)` closure factory (no module-level singletons); `usePaseo()` / `client.paseo` is automatically host-scoped by Paseo. |
| Protected-host RBAC permissions | Zero new RPCs needed. Timeline read uses the caller's live `paseo` permissions (`workspace.read`); annotation mutations use existing `annotations.add` (`workspace.write`). |
| Bounds & resilience | Enforces `MAX_QUOTE_LENGTH` (`8,000`) and `MAX_COMMENT_LENGTH` (`4,000`) and `MAX_ANNOTATIONS_PER_AGENT` (`50`) gracefully in UI with clear localized messages before RPC; handles empty timeline, `payload.error`, network failure, and unmount abort (`AbortController`) cleanly via `useToast().error(...)`. |
| Zero interference with Stages 4–7 | Strictly Post-MVP. Does not alter `shared/types.ts`, `shared/rpc.ts`, `server/`, or `client/web/`. |

---

## 5. Proposed Stage Breakdown (Draft Spec for `docs/02` if Approved)

> If the planning conversation adopts this proposal, it can be inserted into `docs/02-phased-plan-and-workflow.md` as **Stage 8A — Mobile Native Batch Annotations** (or **Stage 8** ahead of Inline Highlights).

### Stage 8A — Mobile Native Batch Annotations (Tap-to-Quote + Paste)

- **Inputs**: Stages 1–6 committed & reviewed (Stage 7 optional prerequisite); resolved decisions **D1–D5** below.
- **Proposed Allowed Files**:
  - `client/markdown-blocks.ts` (pure Markdown block segmenter: fenced code blocks, tables, lists, headings, paragraphs; deterministic, zero RN/DOM dependencies)
  - `client/mobile-picker.tsx` (React Native Tap-to-Quote recent-message picker + editable quote trimmer + Paste/Custom mode + rapid `Add & Continue` batch loop; factory-injected dependencies, no module-level singletons)
  - `client/pill.tsx` (platform-aware pill visibility when `layout.platform !== "web"`, plus Queue ↔ Add view switcher / optional screen navigation per D1/D2)
  - `client/locales/en.json`, `client/locales/zh-CN.json` (localized strings for mobile picker, block badges, filter chips, empty/error states)
  - `index.client.tsx` *(only if D2 chooses `addScreen` or D4 enables `/annotate` slash command)*
  - `tests/markdown-blocks.test.ts` (Vitest unit tests for the Markdown block segmenter)
- **Explicit Non-Goals & Forbidden Actions**:
  - Do NOT touch `server/`, `shared/rpc.ts`, `shared/types.ts`, or `client/web/`.
  - Do NOT add external npm dependencies (no third-party Markdown AST parser, no native clipboard module).
  - Do NOT subscribe to or background-poll `timeline` when the Add view is closed.
  - Do NOT add `"DOM"` to `tsconfig.json` or use any DOM globals/HTML tags.
  - Do NOT use `addTimelineTransformer` / `addTimelineRenderer` to hijack built-in chat bubbles.
- **Proposed Objective Acceptance Checks**:
  1. `npm run typecheck` exits `0`.
  2. `npm test` exits `0`, with `tests/markdown-blocks.test.ts` covering:
     - Fenced code blocks (` ``` ` and `~~~`) containing internal blank lines (stay atomic)
     - Nested backticks inside a 4-backtick / tilde fence
     - Markdown tables (stay atomic)
     - Unclosed fence at end of message (graceful fallback without throwing or dropping text)
     - Mixed headings + paragraphs + bullet/numbered lists + CJK text
     - Quotes exceeding `MAX_QUOTE_LENGTH` (8,000 chars) handled cleanly (safe truncation or validation)
     - Whitespace-only / empty messages produce `[]`
  3. Cross-platform DOM audit excluding `client/web/` returns **0 hits**.
  4. Forbidden-hack audit across entire repo returns **0 hits**.
  5. Live reload (`paseo plugin reload chat-annotations && paseo plugin ls chat-annotations` → `STATUS: running`, empty `ERROR`).
  6. Real mobile device E2E check (iOS / Android Paseo App):
     - On mobile with 0 pending annotations: entry point is visible and opens smoothly (light + dark theme).
     - On Desktop (`layout.platform === "web"`) with 0 pending annotations: Pill remains hidden (zero desktop clutter).
     - Recent assistant messages load cleanly; tapping a code block and a paragraph via **Add & Continue** queues `#1` and `#2` without closing the picker.
     - Trimming a picked quote or using **Paste / Custom** adds `#3`.
     - Switching to Queue shows `#1`–`#3`; both **Send now** and closing the sheet + pressing native **Send** deliver all annotations and clear chips & pill.
     - Creating annotations on mobile is immediately reflected on Desktop (and vice versa) via daemon store.

---

## 6. Resolved Decisions (Peer Review — `2026-12-30`)

All 5 open decisions were audited against `@getpaseo/plugin@0.23.0`, `@getpaseo/client@0.23.0`, `https://paseo.sh/docs/reference/plugins.md`, and Stage 4's `client/pill.tsx`, and locked for Stage 8A:

- **D1 — Mobile 0-Pending Entry Point → Locked: `Option M1`**:
  - Show compact `Annotate` / `批注` `<ComposerPill>` when `layout.platform !== "web"` and `pendingCount === 0`; keep Desktop (`layout.platform === "web"`) returning `null` at 0 pending.
- **D2 — Picker Container on Mobile → Locked: `Option A (In-Sheet inside AnnotationsPopover)`**:
  - Do **not** register a separate `addScreen`. Verified in `plugins-reference.md` that `TextInput` from `@getpaseo/plugin/client/ui` natively integrates with Paseo's compact bottom sheet to raise the form above the soft keyboard, while staying inside `AnnotationsPopover` avoids `addScreen`'s multi-host host-picker trap (`params.agentId` becoming invalid if the user switches hosts on a plugin screen) and avoids route-navigation jumps. Collapse the block list while the Draft Composer is open to maximize keyboard room.
- **D3 — Desktop Parity for `+ Add` → Locked: `Available inside Popover on all platforms`**:
  - Keep the 0-pending Pill mobile-only (zero Desktop clutter), but once `AnnotationsPopover` is open, show the `+ Add` header button on all platforms (gives Desktop keyboard/Paste-quote parity with zero extra branching).
- **D4 — Optional `/annotate` Slash Command → Locked: `Skip (Hard Technical Veto)`**:
  - Verified in Paseo `0.23.0` (`paseo-plugin` skill & `index-*.js` `removePluginCommandAttachments`): Paseo **disables plugin client slash commands whenever the composer already has attachments**. Because our plugin attaches composer chips on annotation `#1`, `/annotate` would fail on annotation `#2` and break batch annotating. Omitted permanently.
- **D5 — Roadmap Ordering → Updated `2026-12-30`: `Stage 9 (Strictly after Desktop Stages 8A–8C)`**:
  - Per user's explicit priority ("mobile is always last, after desktop"), ZCode-style desktop in-transcript marks (**Stages 8A–8C**) run immediately after Stage 7, and Mobile Native Batch Annotations runs next as **Stage 9**, ahead of Registry Publication (**Stage 10**).

### Additional Implementation Edge Cases Locked During Peer Review (`2026-12-30`)
1. **Timeline page budget (`limit: 50`) & `epoch` guard**: Heavy tool-call turns can consume most of a `limit: 30` window; fetch `limit: 50` (with `projection: "projected"`, `wholeTurns: true`), check `payload.error`, reset pagination cleanly if `payload.epoch` changes during "Load older", and include a 1-tap `Refresh` button.
2. **Oversized block clamping (`MAX_QUOTE_LENGTH = 8,000`)**: Pre-truncate picked blocks exceeding `MAX_QUOTE_LENGTH` to 8,000 chars in the editable quote `TextInput` with a visible truncation notice so mobile `TextInput` stays responsive and RPC validation never unexpectedly rejects.
3. **Exact already-annotated badge matching**: Match `(messageId + normalized quote)` with fallback to exact normalized quote when `messageId` is absent; never use fuzzy substring matching.
4. **Safe `AbortController` guard**: Never reference `window.AbortController`; guard `typeof AbortController === "function"` cleanly without adding `"DOM"` to `tsconfig.json`.
