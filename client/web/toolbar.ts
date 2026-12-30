import { buildQuoteSnippet } from "../../shared/format";
import { MAX_COMMENT_LENGTH, MAX_QUOTE_LENGTH } from "../../shared/types";
import type {
  WebButtonElement,
  WebDocument,
  WebDOMRect,
  WebElement,
  WebEvent,
  WebKeyboardEvent,
  WebStyleElement,
  WebTextAreaElement,
  WebWindow,
} from "./dom-types";
import { SELECTORS } from "./selectors";
import type { SelectionSnapshot } from "./selection";

export type ToolbarTranslateFn = {
  (key: "toolbar.ariaLabel"): string;
  (key: "toolbar.comment"): string;
  (key: "toolbar.askInNewChat"): string;
  (key: "toolbar.askingInNewChat"): string;
  (key: "toolbar.quoteLabel"): string;
  (key: "toolbar.commentPlaceholder"): string;
  (key: "toolbar.commentAccessibilityLabel"): string;
  (key: "toolbar.add"): string;
  (key: "toolbar.adding"): string;
  (key: "toolbar.cancel"): string;
  (key: "toolbar.roleAssistant"): string;
  (key: "toolbar.roleUser"): string;
  (key: "toolbar.roleUnknown"): string;
  (key: "toolbar.errors.addFailed", options: { message: string }): string;
  (key: "toolbar.errors.askFailed", options: { message: string }): string;
  (key: "toolbar.errors.quoteTooLong", options: { max: number }): string;
};

export interface SelectionToolbarOptions {
  document: WebDocument;
  window: WebWindow;
  getHostId: () => string | null;
  t: ToolbarTranslateFn;
  onSubmitAnnotation: (input: {
    snapshot: SelectionSnapshot;
    comment: string;
  }) => Promise<void>;
  /**
   * Optional Stage 6 callback. When omitted (Stage 5), the "Ask in new chat"
   * button is not rendered.
   */
  onAskInNewChat?: (input: {
    snapshot: SelectionSnapshot;
    comment: string;
  }) => Promise<void>;
}

export type ToolbarMode = "hidden" | "compact" | "editor";

export interface SelectionToolbarController {
  getMode(): ToolbarMode;
  isVisible(): boolean;
  isBusy(): boolean;
  isComposing(): boolean;
  hasDraft(): boolean;
  containsEventTarget(event: WebEvent): boolean;
  showCompact(snapshot: SelectionSnapshot): void;
  reposition(): void;
  hide(): void;
  dispose(): void;
}

interface ToolbarPalette {
  isDark: boolean;
  surface: string;
  surfaceMuted: string;
  border: string;
  foreground: string;
  muted: string;
  accent: string;
  accentForeground: string;
  danger: string;
  dangerBg: string;
  shadow: string;
}

const TOOLBAR_QUOTE_PREVIEW_LENGTH = 140;
const VIEWPORT_MARGIN_PX = 12;
const ANCHOR_GAP_PX = 8;
const EDITOR_MAX_WIDTH_PX = 360;
const COMPACT_ESTIMATED_HEIGHT_PX = 40;
const COMPACT_ESTIMATED_WIDTH_PX = 120;
const EDITOR_ESTIMATED_HEIGHT_PX = 190;

const SHADOW_STYLES = `
  :host {
    all: initial;
    position: fixed;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    z-index: 2147483000;
    pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }

  .pca-panel {
    position: fixed;
    display: none;
    box-sizing: border-box;
    pointer-events: auto;
    background: var(--pca-surface);
    color: var(--pca-fg);
    border: 1px solid var(--pca-border);
    border-radius: 10px;
    box-shadow: var(--pca-shadow);
    font-size: 13px;
    line-height: 1.4;
    -webkit-font-smoothing: antialiased;
  }

  .pca-panel[data-mode="compact"] {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 4px;
    padding: 4px;
  }

  .pca-panel[data-mode="editor"] {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    max-width: calc(100vw - 24px);
  }

  .pca-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .pca-role-badge {
    font-size: 11px;
    font-weight: 600;
    color: var(--pca-muted);
    letter-spacing: 0.01em;
  }

  .pca-quote {
    margin: 0;
    padding: 6px 8px;
    border-left: 2px solid var(--pca-border);
    border-radius: 0 4px 4px 0;
    background: var(--pca-surface-muted);
    color: var(--pca-muted);
    font-size: 12px;
    line-height: 1.4;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 68px;
    overflow: hidden;
  }

  .pca-input-wrap {
    display: block;
    width: 100%;
  }

  ::slotted(textarea) {
    box-sizing: border-box !important;
    width: 100% !important;
    min-height: 68px !important;
    max-height: 180px !important;
    padding: 8px 10px !important;
    margin: 0 !important;
    border-radius: 6px !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
    font-size: 13px !important;
    line-height: 1.45 !important;
    resize: vertical !important;
    outline: none !important;
  }

  .pca-error {
    display: none;
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--pca-danger-bg);
    color: var(--pca-danger);
    font-size: 12px;
    line-height: 1.35;
    word-break: break-word;
  }

  .pca-error[data-visible="true"] {
    display: block;
  }

  .pca-actions {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }

  .pca-btn {
    appearance: none;
    border: 1px solid transparent;
    border-radius: 6px;
    padding: 5px 10px;
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    line-height: 1.25;
    cursor: pointer;
    white-space: nowrap;
    transition: opacity 0.12s ease, background-color 0.12s ease;
  }

  .pca-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .pca-btn-primary {
    background: var(--pca-accent);
    color: var(--pca-accent-fg);
  }

  .pca-btn-primary:hover:not(:disabled) {
    opacity: 0.9;
  }

  .pca-btn-secondary {
    background: var(--pca-surface-muted);
    color: var(--pca-fg);
    border-color: var(--pca-border);
  }

  .pca-btn-secondary:hover:not(:disabled) {
    opacity: 0.85;
  }

  .pca-btn-ghost {
    background: transparent;
    color: var(--pca-fg);
  }

  .pca-btn-ghost:hover:not(:disabled) {
    background: var(--pca-surface-muted);
  }
`;

export function isImeComposing(event: WebKeyboardEvent): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return String(error);
}

function parseRgbColor(color: string): [number, number, number, number] | null {
  const match =
    /rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d+(?:\.\d+)?))?\s*\)/i.exec(
      color,
    );
  if (!match) {
    return null;
  }
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = match[4] === undefined ? 1 : Number(match[4]);
  if (
    !Number.isFinite(r) ||
    !Number.isFinite(g) ||
    !Number.isFinite(b) ||
    !Number.isFinite(a)
  ) {
    return null;
  }
  return [r, g, b, a];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const norm = (channel: number): number => {
    const s = Math.max(0, Math.min(255, channel)) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * norm(r) + 0.7152 * norm(g) + 0.0722 * norm(b);
}

function resolveToolbarPalette(
  anchorEl: WebElement | null,
  doc: WebDocument,
  win: WebWindow,
): ToolbarPalette {
  let detectedBg: string | null = null;
  let detectedFg: string | null = null;
  let bgLum: number | null = null;
  let fgLum: number | null = null;

  if (win.getComputedStyle) {
    let cursor: WebElement | null =
      anchorEl ?? doc.body ?? doc.documentElement ?? null;
    while (cursor) {
      try {
        const style = win.getComputedStyle(cursor);
        if (!detectedFg && style.color) {
          const parsedFg = parseRgbColor(style.color);
          if (parsedFg && parsedFg[3] > 0.2) {
            detectedFg = style.color;
            fgLum = relativeLuminance(parsedFg[0], parsedFg[1], parsedFg[2]);
          }
        }
        if (!detectedBg && style.backgroundColor) {
          const parsedBg = parseRgbColor(style.backgroundColor);
          if (parsedBg && parsedBg[3] > 0.2) {
            detectedBg = style.backgroundColor;
            bgLum = relativeLuminance(parsedBg[0], parsedBg[1], parsedBg[2]);
          }
        }
        if (detectedBg && detectedFg) {
          break;
        }
      } catch {
        break;
      }
      cursor = cursor.parentElement;
    }
  }

  const prefersDark =
    win.matchMedia?.("(prefers-color-scheme: dark)").matches === true;
  const isDark =
    bgLum !== null ? bgLum < 0.45 : fgLum !== null ? fgLum > 0.5 : prefersDark;

  if (isDark) {
    const safeFg =
      detectedFg && fgLum !== null && fgLum > 0.5 ? detectedFg : "#eceff4";
    return {
      isDark: true,
      surface: "#1f2329",
      surfaceMuted: "#2a2f38",
      border: "rgba(255, 255, 255, 0.14)",
      foreground: safeFg,
      muted: "rgba(236, 239, 244, 0.68)",
      accent: "#3b82f6",
      accentForeground: "#ffffff",
      danger: "#fca5a5",
      dangerBg: "rgba(239, 68, 68, 0.18)",
      shadow: "0 10px 30px rgba(0, 0, 0, 0.45)",
    };
  }

  const safeFg =
    detectedFg && fgLum !== null && fgLum < 0.5 ? detectedFg : "#111827";
  return {
    isDark: false,
    surface: "#ffffff",
    surfaceMuted: "#f3f4f6",
    border: "rgba(17, 24, 39, 0.14)",
    foreground: safeFg,
    muted: "rgba(17, 24, 39, 0.62)",
    accent: "#2563eb",
    accentForeground: "#ffffff",
    danger: "#b91c1c",
    dangerBg: "rgba(220, 38, 38, 0.1)",
    shadow: "0 10px 28px rgba(15, 23, 42, 0.16)",
  };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function readExternalSelectionBarRects(
  doc: WebDocument,
  win: WebWindow,
  ownHost: WebElement,
): WebDOMRect[] {
  const body = doc.body;
  if (!body) {
    return [];
  }
  const rects: WebDOMRect[] = [];
  let matches: ArrayLike<WebElement>;
  try {
    matches = body.querySelectorAll(SELECTORS.EXTERNAL_SELECTION_BARS);
  } catch {
    return [];
  }
  for (let i = 0; i < matches.length; i += 1) {
    const el = matches[i];
    if (!el || el === ownHost) {
      continue;
    }
    if (win.getComputedStyle) {
      try {
        const style = win.getComputedStyle(el);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.opacity === "0"
        ) {
          continue;
        }
      } catch {
        // Ignore computed style errors and rely on bounding rect below.
      }
    }
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      rects.push(rect);
    }
  }
  return rects;
}

function computePosition(
  anchorRect: WebDOMRect,
  mode: ToolbarMode,
  panelWidth: number,
  panelHeight: number,
  win: WebWindow,
  externalBars: readonly WebDOMRect[] = [],
): { top: number; left: number } {
  const vw = Math.max(0, win.innerWidth);
  const vh = Math.max(0, win.innerHeight);

  const width =
    panelWidth > 0
      ? panelWidth
      : mode === "editor"
        ? Math.min(EDITOR_MAX_WIDTH_PX, Math.max(200, vw - VIEWPORT_MARGIN_PX * 2))
        : COMPACT_ESTIMATED_WIDTH_PX;
  const height =
    panelHeight > 0
      ? panelHeight
      : mode === "editor"
        ? EDITOR_ESTIMATED_HEIGHT_PX
        : COMPACT_ESTIMATED_HEIGHT_PX;

  const anchorCenterX = anchorRect.left + anchorRect.width / 2;
  const preferredLeft = anchorCenterX - width / 2;
  const left = clamp(
    preferredLeft,
    VIEWPORT_MARGIN_PX,
    vw - width - VIEWPORT_MARGIN_PX,
  );
  const right = left + width;

  // Prefer BELOW the selection in both compact and editor modes so we naturally
  // stay clear of above-selection toolbars (such as better-paseo's selection bar).
  const belowTop = anchorRect.bottom + ANCHOR_GAP_PX;
  const aboveTop = anchorRect.top - height - ANCHOR_GAP_PX;

  const fitsViewport = (candidateTop: number): boolean =>
    candidateTop >= VIEWPORT_MARGIN_PX &&
    candidateTop + height + VIEWPORT_MARGIN_PX <= vh;

  const collidesExternal = (candidateTop: number): WebDOMRect[] =>
    externalBars.filter((bar) =>
      rectsOverlap(
        { left, top: candidateTop, right, bottom: candidateTop + height },
        bar,
      ),
    );

  let top: number;
  if (fitsViewport(belowTop)) {
    top = belowTop;
  } else if (fitsViewport(aboveTop)) {
    top = aboveTop;
  } else {
    top = clamp(belowTop, VIEWPORT_MARGIN_PX, vh - height - VIEWPORT_MARGIN_PX);
  }

  // If the chosen spot overlaps a visible co-installed selection bar (e.g., when
  // near the bottom edge and flipping above the selection), pick a non-overlapping
  // vertical offset cleanly stacked outside the external bar.
  const initialCollisions = collidesExternal(top);
  if (initialCollisions.length > 0) {
    const minBarTop = Math.min(...initialCollisions.map((bar) => bar.top));
    const maxBarBottom = Math.max(...initialCollisions.map((bar) => bar.bottom));
    const candidates = [
      belowTop,
      aboveTop,
      maxBarBottom + ANCHOR_GAP_PX,
      minBarTop - height - ANCHOR_GAP_PX,
    ];
    for (const candidate of candidates) {
      if (fitsViewport(candidate) && collidesExternal(candidate).length === 0) {
        top = candidate;
        break;
      }
    }
  }

  return { top: Math.round(top), left: Math.round(left) };
}

/**
 * Creates a self-contained Shadow-DOM selection toolbar instance.
 *
 * All instance state lives inside this factory closure (no module-level
 * singletons) so multiple connected hosts stay strictly isolated.
 *
 * The comment `<textarea>` lives in the **light DOM** and projects into the
 * ShadowRoot via `<slot name="input">`, ensuring Paseo's global keyboard
 * shortcut editable check and CJK IME composition behave natively.
 */
export function createSelectionToolbar(
  options: SelectionToolbarOptions,
): SelectionToolbarController {
  const { document: doc, window: win, getHostId, t } = options;

  let mode: ToolbarMode = "hidden";
  let currentSnapshot: SelectionSnapshot | null = null;
  let inFlight = false;
  let activeAction: "add" | "ask" | null = null;
  let sessionId = 0;
  let imeComposing = false;
  let lastCompositionEndAt = 0;
  let disposed = false;
  let mounted = false;

  // Build shadow host & ShadowRoot elements scoped strictly to this instance.
  const host = doc.createElement("div");
  host.setAttribute(SELECTORS.PLUGIN_TOOLBAR_ROOT_ATTR, "true");
  const shadow = host.attachShadow({ mode: "open" });

  const styleEl: WebStyleElement = doc.createElement("style");
  styleEl.textContent = SHADOW_STYLES;
  shadow.appendChild(styleEl);

  const panel = doc.createElement("div");
  panel.className = "pca-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("data-mode", "hidden");
  shadow.appendChild(panel);

  // Compact row buttons (shown in `compact` mode).
  const compactRow = doc.createElement("div");
  compactRow.style.cssText =
    "display: inline-flex; flex-direction: row; align-items: center; gap: 4px;";

  const openEditorBtn: WebButtonElement = doc.createElement("button");
  openEditorBtn.type = "button";
  openEditorBtn.className = "pca-btn pca-btn-primary";
  compactRow.appendChild(openEditorBtn);

  let compactAskBtn: WebButtonElement | null = null;
  if (options.onAskInNewChat) {
    compactAskBtn = doc.createElement("button");
    compactAskBtn.type = "button";
    compactAskBtn.className = "pca-btn pca-btn-ghost";
    compactRow.appendChild(compactAskBtn);
  }
  panel.appendChild(compactRow);

  // Expanded editor elements (shown in `editor` mode).
  const editorContainer = doc.createElement("div");
  editorContainer.style.cssText =
    "display: none; flex-direction: column; gap: 8px;";

  const headerRow = doc.createElement("div");
  headerRow.className = "pca-header";
  const roleBadge = doc.createElement("span");
  roleBadge.className = "pca-role-badge";
  headerRow.appendChild(roleBadge);
  editorContainer.appendChild(headerRow);

  const quotePreview = doc.createElement("blockquote");
  quotePreview.className = "pca-quote";
  editorContainer.appendChild(quotePreview);

  const inputWrap = doc.createElement("div");
  inputWrap.className = "pca-input-wrap";
  const inputSlot = doc.createElement("slot");
  inputSlot.setAttribute("name", "input");
  inputWrap.appendChild(inputSlot);
  editorContainer.appendChild(inputWrap);

  const errorBanner = doc.createElement("div");
  errorBanner.className = "pca-error";
  errorBanner.setAttribute("role", "alert");
  errorBanner.setAttribute("data-visible", "false");
  editorContainer.appendChild(errorBanner);

  const actionRow = doc.createElement("div");
  actionRow.className = "pca-actions";

  let editorAskBtn: WebButtonElement | null = null;
  if (options.onAskInNewChat) {
    editorAskBtn = doc.createElement("button");
    editorAskBtn.type = "button";
    editorAskBtn.className = "pca-btn pca-btn-secondary";
    actionRow.appendChild(editorAskBtn);
  }

  const cancelBtn: WebButtonElement = doc.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "pca-btn pca-btn-secondary";
  actionRow.appendChild(cancelBtn);

  const submitBtn: WebButtonElement = doc.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "pca-btn pca-btn-primary";
  actionRow.appendChild(submitBtn);

  editorContainer.appendChild(actionRow);
  panel.appendChild(editorContainer);

  // Light-DOM slotted `<textarea>` so Paseo's editable shortcut guard & IME see it natively.
  const textarea: WebTextAreaElement = doc.createElement("textarea");
  textarea.slot = "input";
  textarea.rows = 3;
  textarea.maxLength = MAX_COMMENT_LENGTH;
  textarea.style.cssText = "display: none;";
  host.appendChild(textarea);

  function ensureMounted(): boolean {
    if (disposed) {
      return false;
    }
    const hostId = getHostId();
    if (hostId) {
      host.setAttribute(SELECTORS.PLUGIN_TOOLBAR_HOST_ATTR, hostId);
    }
    if (mounted && host.isConnected !== false) {
      return true;
    }
    if (!doc.body) {
      return false;
    }
    doc.body.appendChild(host);
    mounted = true;
    return true;
  }

  function applyPalette(anchorEl: WebElement | null): void {
    const palette = resolveToolbarPalette(anchorEl, doc, win);
    panel.style.setProperty("--pca-surface", palette.surface);
    panel.style.setProperty("--pca-surface-muted", palette.surfaceMuted);
    panel.style.setProperty("--pca-border", palette.border);
    panel.style.setProperty("--pca-fg", palette.foreground);
    panel.style.setProperty("--pca-muted", palette.muted);
    panel.style.setProperty("--pca-accent", palette.accent);
    panel.style.setProperty("--pca-accent-fg", palette.accentForeground);
    panel.style.setProperty("--pca-danger", palette.danger);
    panel.style.setProperty("--pca-danger-bg", palette.dangerBg);
    panel.style.setProperty("--pca-shadow", palette.shadow);
    panel.style.setProperty("color-scheme", palette.isDark ? "dark" : "light");

    // Apply colors directly on light-DOM textarea for reliable slotted rendering.
    textarea.style.setProperty("background-color", palette.surfaceMuted);
    textarea.style.setProperty("color", palette.foreground);
    textarea.style.setProperty("border", `1px solid ${palette.border}`);
    textarea.style.setProperty("color-scheme", palette.isDark ? "dark" : "light");
  }

  function syncLabels(): void {
    panel.setAttribute("aria-label", t("toolbar.ariaLabel"));
    openEditorBtn.textContent = t("toolbar.comment");
    const askLabel =
      inFlight && activeAction === "ask"
        ? t("toolbar.askingInNewChat")
        : t("toolbar.askInNewChat");
    if (compactAskBtn) {
      compactAskBtn.textContent = askLabel;
    }
    if (editorAskBtn) {
      editorAskBtn.textContent = askLabel;
    }
    textarea.placeholder = t("toolbar.commentPlaceholder");
    textarea.setAttribute("aria-label", t("toolbar.commentAccessibilityLabel"));
    cancelBtn.textContent = t("toolbar.cancel");
    submitBtn.textContent =
      inFlight && activeAction === "add"
        ? t("toolbar.adding")
        : t("toolbar.add");
  }

  function syncBusyState(): void {
    openEditorBtn.disabled = inFlight;
    cancelBtn.disabled = inFlight;
    submitBtn.disabled = inFlight;
    textarea.disabled = inFlight;
    if (compactAskBtn) {
      compactAskBtn.disabled = inFlight;
    }
    if (editorAskBtn) {
      editorAskBtn.disabled = inFlight;
    }
    if (!disposed && mode !== "hidden") {
      submitBtn.textContent =
        inFlight && activeAction === "add"
          ? t("toolbar.adding")
          : t("toolbar.add");
      const askLabel =
        inFlight && activeAction === "ask"
          ? t("toolbar.askingInNewChat")
          : t("toolbar.askInNewChat");
      if (compactAskBtn) {
        compactAskBtn.textContent = askLabel;
      }
      if (editorAskBtn) {
        editorAskBtn.textContent = askLabel;
      }
    }
  }

  function setError(message: string | null): void {
    if (message && message.trim().length > 0) {
      errorBanner.textContent = message;
      errorBanner.setAttribute("data-visible", "true");
    } else {
      errorBanner.textContent = "";
      errorBanner.setAttribute("data-visible", "false");
    }
  }

  function applyPosition(): void {
    if (!currentSnapshot || mode === "hidden") {
      return;
    }
    if (mode === "editor") {
      const targetWidth = Math.min(
        EDITOR_MAX_WIDTH_PX,
        Math.max(200, win.innerWidth - VIEWPORT_MARGIN_PX * 2),
      );
      panel.style.setProperty("width", `${Math.round(targetWidth)}px`);
    } else {
      panel.style.setProperty("width", "auto");
    }

    const rect = panel.getBoundingClientRect();
    const externalBars = readExternalSelectionBarRects(doc, win, host);
    const pos = computePosition(
      currentSnapshot.anchorRect,
      mode,
      rect.width,
      rect.height,
      win,
      externalBars,
    );
    panel.style.setProperty("top", `${pos.top}px`);
    panel.style.setProperty("left", `${pos.left}px`);
  }

  function roleLabel(role: SelectionSnapshot["role"]): string {
    if (role === "assistant") {
      return t("toolbar.roleAssistant");
    }
    if (role === "user") {
      return t("toolbar.roleUser");
    }
    return t("toolbar.roleUnknown");
  }

  function openEditor(): void {
    if (disposed || !currentSnapshot) {
      return;
    }
    mode = "editor";
    syncLabels();
    setError(null);

    roleBadge.textContent = `${t("toolbar.quoteLabel")} · ${roleLabel(currentSnapshot.role)}`;
    quotePreview.textContent = buildQuoteSnippet(
      currentSnapshot.quote,
      TOOLBAR_QUOTE_PREVIEW_LENGTH,
    );

    compactRow.style.setProperty("display", "none");
    editorContainer.style.setProperty("display", "flex");
    textarea.value = "";
    textarea.style.setProperty("display", "block");
    panel.setAttribute("data-mode", "editor");
    applyPosition();

    try {
      textarea.focus();
    } catch {
      // Focus is best-effort.
    }
  }

  function hide(): void {
    sessionId += 1;
    mode = "hidden";
    currentSnapshot = null;
    inFlight = false;
    activeAction = null;
    imeComposing = false;
    setError(null);
    textarea.value = "";
    textarea.style.setProperty("display", "none");
    panel.setAttribute("data-mode", "hidden");
    compactRow.style.setProperty("display", "inline-flex");
    editorContainer.style.setProperty("display", "none");
    syncBusyState();
  }

  function clearPageSelection(): void {
    try {
      win.getSelection()?.removeAllRanges?.();
    } catch {
      // Best-effort selection clearing after successful submission.
    }
  }

  async function handleSubmit(): Promise<void> {
    if (disposed || inFlight || !currentSnapshot) {
      return;
    }
    const snapshot = currentSnapshot;
    const activeSession = sessionId;
    if (snapshot.quote.length > MAX_QUOTE_LENGTH) {
      if (mode !== "editor") {
        openEditor();
      }
      setError(t("toolbar.errors.quoteTooLong", { max: MAX_QUOTE_LENGTH }));
      applyPosition();
      return;
    }

    inFlight = true;
    activeAction = "add";
    setError(null);
    syncBusyState();
    try {
      await options.onSubmitAnnotation({
        snapshot,
        comment: textarea.value.trim(),
      });
      if (!disposed && sessionId === activeSession) {
        hide();
        clearPageSelection();
      }
    } catch (error) {
      if (!disposed && sessionId === activeSession) {
        inFlight = false;
        activeAction = null;
        syncBusyState();
        if (mode !== "editor") {
          openEditor();
        }
        setError(
          t("toolbar.errors.addFailed", {
            message: getErrorMessage(error),
          }),
        );
        applyPosition();
      }
    } finally {
      if (!disposed && sessionId === activeSession) {
        inFlight = false;
        activeAction = null;
        if (mode !== "hidden") {
          syncBusyState();
        }
      }
    }
  }

  async function handleAskInNewChat(): Promise<void> {
    const callback = options.onAskInNewChat;
    if (!callback || disposed || inFlight || !currentSnapshot) {
      return;
    }
    const snapshot = currentSnapshot;
    const activeSession = sessionId;
    if (snapshot.quote.length > MAX_QUOTE_LENGTH) {
      if (mode !== "editor") {
        openEditor();
      }
      setError(t("toolbar.errors.quoteTooLong", { max: MAX_QUOTE_LENGTH }));
      applyPosition();
      return;
    }

    inFlight = true;
    activeAction = "ask";
    setError(null);
    syncBusyState();
    try {
      await callback({
        snapshot,
        comment: mode === "editor" ? textarea.value.trim() : "",
      });
      if (!disposed && sessionId === activeSession) {
        hide();
        clearPageSelection();
      }
    } catch (error) {
      if (!disposed && sessionId === activeSession) {
        inFlight = false;
        activeAction = null;
        syncBusyState();
        if (mode !== "editor") {
          openEditor();
        }
        setError(
          t("toolbar.errors.askFailed", {
            message: getErrorMessage(error),
          }),
        );
        applyPosition();
      }
    } finally {
      if (!disposed && sessionId === activeSession) {
        inFlight = false;
        activeAction = null;
        if (mode !== "hidden") {
          syncBusyState();
        }
      }
    }
  }

  // Prevent compact buttons from collapsing the active page selection on mousedown.
  const preventSelectionLoss = (event: WebEvent): void => {
    event.preventDefault();
  };
  const onOpenEditorClick = (event: WebEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    openEditor();
  };
  const onCancelClick = (event: WebEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (!inFlight) {
      hide();
    }
  };
  const onSubmitClick = (event: WebEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    void handleSubmit();
  };
  const onAskClick = (event: WebEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    void handleAskInNewChat();
  };
  const onTextareaCompositionStart = (): void => {
    imeComposing = true;
  };
  const onTextareaCompositionEnd = (): void => {
    imeComposing = false;
    lastCompositionEndAt = Date.now();
  };
  const onTextareaKeyDown = (event: WebEvent): void => {
    const keyEvent = event as WebKeyboardEvent;
    if (
      imeComposing ||
      isImeComposing(keyEvent) ||
      Date.now() - lastCompositionEndAt < 50
    ) {
      return;
    }
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      if (!inFlight) {
        hide();
      }
      return;
    }
    if (
      keyEvent.key === "Enter" &&
      !keyEvent.altKey &&
      (!keyEvent.shiftKey || keyEvent.metaKey || keyEvent.ctrlKey)
    ) {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      void handleSubmit();
    }
  };

  openEditorBtn.addEventListener("mousedown", preventSelectionLoss);
  openEditorBtn.addEventListener("click", onOpenEditorClick);
  cancelBtn.addEventListener("mousedown", preventSelectionLoss);
  cancelBtn.addEventListener("click", onCancelClick);
  submitBtn.addEventListener("mousedown", preventSelectionLoss);
  submitBtn.addEventListener("click", onSubmitClick);
  if (compactAskBtn) {
    compactAskBtn.addEventListener("mousedown", preventSelectionLoss);
    compactAskBtn.addEventListener("click", onAskClick);
  }
  if (editorAskBtn) {
    editorAskBtn.addEventListener("mousedown", preventSelectionLoss);
    editorAskBtn.addEventListener("click", onAskClick);
  }
  textarea.addEventListener("compositionstart", onTextareaCompositionStart);
  textarea.addEventListener("compositionend", onTextareaCompositionEnd);
  textarea.addEventListener("keydown", onTextareaKeyDown);

  return {
    getMode(): ToolbarMode {
      return mode;
    },

    isVisible(): boolean {
      return mode !== "hidden";
    },

    isBusy(): boolean {
      return inFlight;
    },

    isComposing(): boolean {
      return imeComposing || Date.now() - lastCompositionEndAt < 50;
    },

    hasDraft(): boolean {
      return mode === "editor" && textarea.value.trim().length > 0;
    },

    containsEventTarget(event: WebEvent): boolean {
      const path = event.composedPath?.();
      if (path) {
        for (const entry of path) {
          if (entry === host || entry === shadow || entry === textarea) {
            return true;
          }
        }
      }
      const target = event.target;
      if (target === host || target === shadow || target === textarea) {
        return true;
      }
      if (target && typeof target === "object" && "nodeType" in target) {
        const node = target as { parentElement?: WebElement | null };
        if (host.contains?.(target as WebElement)) {
          return true;
        }
        if (shadow.contains?.(target as WebElement)) {
          return true;
        }
        if (node.parentElement === host) {
          return true;
        }
      }
      return false;
    },

    showCompact(snapshot: SelectionSnapshot): void {
      if (disposed || !ensureMounted()) {
        return;
      }
      sessionId += 1;
      currentSnapshot = snapshot;
      mode = "compact";
      inFlight = false;
      activeAction = null;
      imeComposing = false;
      setError(null);
      applyPalette(snapshot.target.chatScrollEl);
      syncLabels();
      syncBusyState();
      textarea.value = "";
      textarea.style.setProperty("display", "none");
      compactRow.style.setProperty("display", "inline-flex");
      editorContainer.style.setProperty("display", "none");
      panel.setAttribute("data-mode", "compact");
      applyPosition();
    },

    reposition(): void {
      if (disposed || mode === "hidden") {
        return;
      }
      applyPosition();
    },

    hide,

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      hide();

      openEditorBtn.removeEventListener("mousedown", preventSelectionLoss);
      openEditorBtn.removeEventListener("click", onOpenEditorClick);
      cancelBtn.removeEventListener("mousedown", preventSelectionLoss);
      cancelBtn.removeEventListener("click", onCancelClick);
      submitBtn.removeEventListener("mousedown", preventSelectionLoss);
      submitBtn.removeEventListener("click", onSubmitClick);
      if (compactAskBtn) {
        compactAskBtn.removeEventListener("mousedown", preventSelectionLoss);
        compactAskBtn.removeEventListener("click", onAskClick);
      }
      if (editorAskBtn) {
        editorAskBtn.removeEventListener("mousedown", preventSelectionLoss);
        editorAskBtn.removeEventListener("click", onAskClick);
      }
      textarea.removeEventListener(
        "compositionstart",
        onTextareaCompositionStart,
      );
      textarea.removeEventListener("compositionend", onTextareaCompositionEnd);
      textarea.removeEventListener("keydown", onTextareaKeyDown);

      if (mounted) {
        host.remove();
        mounted = false;
      }
    },
  };
}
