import type { AnnotationRole } from "../../shared/types";
import type {
  WebClipboardEventCtor,
  WebDataTransferCtor,
  WebDOMRect,
  WebElement,
  WebRange,
  WebSelection,
  WebWindow,
} from "./dom-types";
import { SELECTORS } from "./selectors";
import {
  asElement,
  resolveSelectionTarget,
  type SelectionTarget,
  type TargetResolverContext,
} from "./target-resolver";

export interface SelectionSnapshot {
  target: SelectionTarget;
  quote: string;
  role: AnnotationRole;
  messageId?: string;
  anchorRect: WebDOMRect;
}

export interface ReadSelectionOptions {
  window: WebWindow;
  resolverContext: TargetResolverContext;
  ClipboardEvent?: WebClipboardEventCtor;
  DataTransfer?: WebDataTransferCtor;
}

function normalizeSelectedText(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]!.trim().length === 0) {
    start += 1;
  }
  while (end > start && lines[end - 1]!.trim().length === 0) {
    end -= 1;
  }
  if (start >= end) {
    return "";
  }
  if (end - start === 1) {
    return lines[start]!.trim();
  }
  return lines.slice(start, end).join("\n");
}

function detectRoleForElement(element: WebElement | null): AnnotationRole | null {
  if (!element) {
    return null;
  }
  if (element.closest(SELECTORS.ASSISTANT_MESSAGE)) {
    return "assistant";
  }
  if (element.closest(SELECTORS.USER_MESSAGE)) {
    return "user";
  }
  return null;
}

function readMessageMetadata(range: WebRange): {
  role: AnnotationRole;
  messageId?: string;
} {
  const startEl = asElement(range.startContainer);
  const endEl = asElement(range.endContainer);
  const commonEl = asElement(range.commonAncestorContainer);

  const startRow = startEl?.closest(SELECTORS.MESSAGE_ROW) ?? null;
  const endRow = endEl?.closest(SELECTORS.MESSAGE_ROW) ?? null;

  let messageId: string | undefined;
  if (startRow && startRow === endRow) {
    const rawId = startRow.getAttribute(SELECTORS.MESSAGE_ID_ATTR);
    if (rawId && rawId.trim().length > 0) {
      messageId = rawId;
    }
  } else if (commonEl) {
    const commonRow = commonEl.closest(SELECTORS.MESSAGE_ROW);
    const rawId = commonRow?.getAttribute(SELECTORS.MESSAGE_ID_ATTR);
    if (rawId && rawId.trim().length > 0) {
      messageId = rawId;
    }
  }

  const startRole = detectRoleForElement(startEl);
  const endRole = detectRoleForElement(endEl);
  let role: AnnotationRole;
  if (startRole && startRole === endRole) {
    role = startRole;
  } else {
    role = detectRoleForElement(commonEl) ?? "unknown";
  }

  return messageId ? { role, messageId } : { role };
}

/**
 * Extracts Markdown-preserving text from Paseo `0.23.0`'s
 * `AssistantSelectionCopySurface` (`onCopy`) via a synthetic `copy` event,
 * falling back cleanly to `selection.toString()`.
 */
function extractSelectionQuote(
  selection: WebSelection,
  range: WebRange,
  chatScrollEl: WebElement,
  ClipboardEventCtor?: WebClipboardEventCtor,
  DataTransferCtor?: WebDataTransferCtor,
): string {
  if (ClipboardEventCtor && DataTransferCtor) {
    try {
      const clipboardData = new DataTransferCtor();
      const copyEvent = new ClipboardEventCtor("copy", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      });
      const commonEl = asElement(range.commonAncestorContainer);
      const startEl = asElement(range.startContainer);
      const endEl = asElement(range.endContainer);
      const startAssistant = startEl?.closest(SELECTORS.ASSISTANT_MESSAGE) ?? null;
      const dispatchTarget = commonEl?.closest(SELECTORS.ASSISTANT_MESSAGE)
        ? commonEl
        : startAssistant &&
            (endEl?.closest(SELECTORS.ASSISTANT_MESSAGE) === startAssistant ||
              range.endOffset === 0)
          ? startEl!
          : (commonEl ?? startEl ?? chatScrollEl);
      dispatchTarget.dispatchEvent(copyEvent);
      if (copyEvent.defaultPrevented) {
        const plain =
          (copyEvent.clipboardData ?? clipboardData).getData("text/plain") ?? "";
        const normalized = normalizeSelectedText(plain);
        if (normalized.length > 0) {
          return normalized;
        }
      }
    } catch {
      // Synthetic clipboard extraction is best-effort; fall back to plain selection text.
    }
  }
  return normalizeSelectedText(selection.toString());
}

function readClampedSelectionRect(
  range: WebRange,
  win: WebWindow,
): WebDOMRect | null {
  let rect: WebDOMRect | null = range.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) {
    const rects = range.getClientRects();
    rect = null;
    for (let i = 0; i < rects.length; i += 1) {
      const candidate = rects[i];
      if (candidate && (candidate.width > 0 || candidate.height > 0)) {
        rect = candidate;
        break;
      }
    }
  }
  if (!rect) {
    return null;
  }

  const vw = Math.max(0, win.innerWidth);
  const vh = Math.max(0, win.innerHeight);
  if (vw === 0 || vh === 0) {
    return null;
  }

  // Reject selections scrolled entirely outside the viewport.
  if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
    return null;
  }

  const top = Math.max(0, Math.min(vh, rect.top));
  const bottom = Math.max(top, Math.min(vh, rect.bottom));
  const left = Math.max(0, Math.min(vw, rect.left));
  const right = Math.max(left, Math.min(vw, rect.right));

  return {
    top,
    right,
    bottom,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

export function readSelectionSnapshot(
  options: ReadSelectionOptions,
): SelectionSnapshot | null {
  const selection = options.window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  let range: WebRange;
  try {
    range = selection.getRangeAt(0);
  } catch {
    return null;
  }
  if (range.collapsed) {
    return null;
  }

  const target = resolveSelectionTarget(
    selection.anchorNode,
    selection.focusNode,
    options.resolverContext,
  );
  if (!target) {
    return null;
  }

  const anchorRect = readClampedSelectionRect(range, options.window);
  if (!anchorRect) {
    return null;
  }

  const quote = extractSelectionQuote(
    selection,
    range,
    target.chatScrollEl,
    options.ClipboardEvent,
    options.DataTransfer,
  );
  if (quote.length === 0) {
    return null;
  }

  const { role, messageId } = readMessageMetadata(range);
  return {
    target,
    quote,
    role,
    ...(messageId ? { messageId } : {}),
    anchorRect,
  };
}
