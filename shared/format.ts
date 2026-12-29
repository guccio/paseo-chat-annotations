import type { PluginAttachmentItem } from "@getpaseo/plugin";
import {
  ANNOTATION_RESOURCE_TYPE,
  ANNOTATION_SNIPPET_MAX_LENGTH,
  ANNOTATION_TITLE_MAX_LENGTH,
  type Annotation,
} from "./types";

const DEFAULT_BUNDLE_HEADER = "Regarding the following excerpts:";

/**
 * Normalize line endings to LF and drop outer blank lines without altering
 * inner indentation or fenced code blocks.
 */
export function normalizeQuote(raw: string): string {
  const lf = raw.replace(/\r\n?/g, "\n");
  const lines = lf.split("\n");

  let start = 0;
  while (start < lines.length && lines[start]!.trim().length === 0) {
    start += 1;
  }

  let end = lines.length - 1;
  while (end >= start && lines[end]!.trim().length === 0) {
    end -= 1;
  }

  return lines.slice(start, end + 1).join("\n");
}

/**
 * Format a quote string as a Markdown blockquote while preserving raw lines
 * (including nested fenced code blocks and CJK text).
 */
export function formatQuoteBlock(quote: string): string {
  const normalized = normalizeQuote(quote);
  if (normalized.length === 0) {
    return ">";
  }
  return normalized
    .split("\n")
    .map((line) => (line.length === 0 ? ">" : `> ${line}`))
    .join("\n");
}

export function formatSingleAnnotation(
  annotation: Pick<Annotation, "quote" | "comment">,
): string {
  const quoteBlock = formatQuoteBlock(annotation.quote);
  const comment = annotation.comment.replace(/\r\n?/g, "\n").trim();
  if (comment.length === 0) {
    return quoteBlock;
  }
  return `${quoteBlock}\n\n${comment}`;
}

export function formatAnnotationsBundle(
  annotations: readonly Pick<Annotation, "quote" | "comment">[],
  header: string = DEFAULT_BUNDLE_HEADER,
): string {
  if (annotations.length === 0) {
    return "";
  }
  if (annotations.length === 1) {
    return formatSingleAnnotation(annotations[0]!);
  }

  const sections = annotations.map(
    (annotation, idx) => `${idx + 1}.\n${formatSingleAnnotation(annotation)}`,
  );
  const trimmedHeader = header.trim();
  if (trimmedHeader.length === 0) {
    return sections.join("\n\n");
  }
  return `${trimmedHeader}\n\n${sections.join("\n\n")}`;
}

function truncateCodePoints(text: string, maxLength: number): string {
  if (maxLength <= 0) {
    return "";
  }
  const codePoints = Array.from(text);
  if (codePoints.length <= maxLength) {
    return text;
  }
  if (maxLength === 1) {
    return "…";
  }
  return `${codePoints.slice(0, maxLength - 1).join("")}…`;
}

export function buildQuoteSnippet(
  quote: string,
  maxLength: number = ANNOTATION_SNIPPET_MAX_LENGTH,
): string {
  const collapsed = quote.replace(/\s+/g, " ").trim();
  return truncateCodePoints(collapsed, maxLength);
}

export function buildAgentInAppUrl(hostId: string, agentId: string): string {
  return `paseo://h/${encodeURIComponent(hostId)}/agent/${encodeURIComponent(agentId)}`;
}

export interface BuildAttachmentItemParams {
  annotation: Annotation;
  hostId: string;
  /** 1-based display index for chip identifier (e.g., 1 -> "#1"). */
  index?: number;
}

export function buildAttachmentItem({
  annotation,
  hostId,
  index,
}: BuildAttachmentItemParams): PluginAttachmentItem {
  const trimmedComment = annotation.comment.replace(/\s+/g, " ").trim();
  const quoteSnippet = buildQuoteSnippet(
    annotation.quote,
    ANNOTATION_SNIPPET_MAX_LENGTH,
  );
  const title =
    trimmedComment.length > 0
      ? truncateCodePoints(trimmedComment, ANNOTATION_TITLE_MAX_LENGTH)
      : buildQuoteSnippet(annotation.quote, ANNOTATION_TITLE_MAX_LENGTH);

  const item: PluginAttachmentItem = {
    id: annotation.id,
    identifier: index !== undefined ? `#${index}` : annotation.id.slice(0, 8),
    title,
    url: buildAgentInAppUrl(hostId, annotation.agentId),
    text: formatSingleAnnotation(annotation),
    resourceType: ANNOTATION_RESOURCE_TYPE,
  };

  if (trimmedComment.length > 0 && quoteSnippet.length > 0) {
    item.subtitle = quoteSnippet;
  }

  return item;
}
