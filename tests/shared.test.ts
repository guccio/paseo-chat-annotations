import {
  PluginAttachmentItemSchema,
  PluginAttachmentSearchPayloadSchema,
} from "@getpaseo/plugin";
import { describe, expect, it } from "vitest";
import {
  buildAgentInAppUrl,
  buildAttachmentItem,
  buildQuoteSnippet,
  formatAnnotationsBundle,
  formatQuoteBlock,
  formatSingleAnnotation,
  normalizeQuote,
} from "../shared/format";
import {
  annotationsAddRpc,
  annotationsAttachmentSource,
  annotationsClearRpc,
  annotationsHostInfoRpc,
  annotationsListRpc,
  annotationsRemoveRpc,
  annotationsSearchRpc,
  annotationsUpdateRpc,
} from "../shared/rpc";
import {
  AddAnnotationInputSchema,
  ANNOTATION_RESOURCE_TYPE,
  ANNOTATION_STORE_VERSION,
  AnnotationSchema,
  AnnotationStoreDataSchema,
  ATTACHMENT_SOURCE_ID,
  MAX_ANNOTATIONS_PER_AGENT,
  MAX_COMMENT_LENGTH,
  MAX_QUOTE_LENGTH,
  type Annotation,
} from "../shared/types";

const BASE_ANNOTATION: Annotation = {
  id: "ann-12345678-abcd",
  agentId: "agent-01",
  workspaceId: "ws-01",
  messageId: "msg-42",
  role: "assistant",
  quote: "Use atomic writes for persistence.",
  comment: "Should we also keep a backup on corrupt JSON?",
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

describe("shared/types schemas", () => {
  it("accepts a valid annotation", () => {
    expect(AnnotationSchema.parse(BASE_ANNOTATION)).toEqual(BASE_ANNOTATION);
  });

  it("applies default role and comment for AddAnnotationInputSchema", () => {
    const parsed = AddAnnotationInputSchema.parse({
      agentId: "agent-01",
      workspaceId: "ws-01",
      quote: "hello",
    });
    expect(parsed.role).toBe("unknown");
    expect(parsed.comment).toBe("");
  });

  it("rejects empty and whitespace-only quotes", () => {
    expect(
      AnnotationSchema.safeParse({ ...BASE_ANNOTATION, quote: "" }).success,
    ).toBe(false);
    expect(
      AnnotationSchema.safeParse({ ...BASE_ANNOTATION, quote: "   \n\t  " })
        .success,
    ).toBe(false);
  });

  it("rejects quotes and comments exceeding max lengths", () => {
    expect(
      AnnotationSchema.safeParse({
        ...BASE_ANNOTATION,
        quote: "a".repeat(MAX_QUOTE_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      AnnotationSchema.safeParse({
        ...BASE_ANNOTATION,
        quote: "a".repeat(MAX_QUOTE_LENGTH + 1),
      }).success,
    ).toBe(false);

    expect(
      AnnotationSchema.safeParse({
        ...BASE_ANNOTATION,
        comment: "c".repeat(MAX_COMMENT_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      AnnotationSchema.safeParse({
        ...BASE_ANNOTATION,
        comment: "c".repeat(MAX_COMMENT_LENGTH + 1),
      }).success,
    ).toBe(false);
  });

  it("validates AnnotationStoreDataSchema version", () => {
    expect(
      AnnotationStoreDataSchema.parse({
        version: ANNOTATION_STORE_VERSION,
        byAgent: { [BASE_ANNOTATION.agentId]: [BASE_ANNOTATION] },
      }).version,
    ).toBe(1);

    expect(
      AnnotationStoreDataSchema.safeParse({
        version: 2,
        byAgent: {},
      }).success,
    ).toBe(false);
  });
});

describe("shared/format", () => {
  it("normalizes CRLF/CR and trims only outer blank lines while preserving indentation", () => {
    const raw = "\r\n  \r\n  const x = 1;\r\n    return x;\r\n\r\n";
    expect(normalizeQuote(raw)).toBe("  const x = 1;\n    return x;");
  });

  it("formats a pure quote with empty comment", () => {
    expect(
      formatSingleAnnotation({ quote: "First line", comment: "" }),
    ).toBe("> First line");
    expect(
      formatSingleAnnotation({ quote: "First line", comment: "   \n  " }),
    ).toBe("> First line");
  });

  it("formats multiline quotes with empty inner lines", () => {
    const formatted = formatQuoteBlock("para 1\r\n\r\npara 2");
    expect(formatted).toBe("> para 1\n>\n> para 2");
  });

  it("preserves fenced code blocks inside quotes without mutating code", () => {
    const quote = [
      "```ts",
      "function add(a: number, b: number) {",
      "  return a + b;",
      "}",
      "```",
    ].join("\n");
    expect(formatSingleAnnotation({ quote, comment: "Check overflow" })).toBe(
      [
        "> ```ts",
        "> function add(a: number, b: number) {",
        ">   return a + b;",
        "> }",
        "> ```",
        "",
        "Check overflow",
      ].join("\n"),
    );
  });

  it("formats CJK quotes and comments cleanly", () => {
    expect(
      formatSingleAnnotation({
        quote: "这里需要处理多主机归属校验\n防止出现重复工具栏",
        comment: "请补一个 split-pane 的单测。",
      }),
    ).toBe(
      "> 这里需要处理多主机归属校验\n> 防止出现重复工具栏\n\n请补一个 split-pane 的单测。",
    );
  });

  it("formats empty, single, and multiple annotation bundles", () => {
    expect(formatAnnotationsBundle([])).toBe("");
    expect(
      formatAnnotationsBundle([{ quote: "only one", comment: "why?" }]),
    ).toBe("> only one\n\nwhy?");
    expect(
      formatAnnotationsBundle([
        { quote: "first", comment: "note 1" },
        { quote: "second", comment: "" },
      ]),
    ).toBe(
      [
        "Regarding the following excerpts:",
        "",
        "1.",
        "> first",
        "",
        "note 1",
        "",
        "2.",
        "> second",
      ].join("\n"),
    );
  });

  it("builds snippets without splitting surrogate pairs and collapses whitespace", () => {
    expect(buildQuoteSnippet("  line 1\n\n\tline 2  ")).toBe("line 1 line 2");
    expect(buildQuoteSnippet("你好世界这是一个很长的引用", 6)).toBe(
      "你好世界这…",
    );
    expect(buildQuoteSnippet("😀😁😂😃😄", 3)).toBe("😀😁…");
  });

  it("builds valid paseo:// in-app URLs and passes PluginAttachmentItemSchema", () => {
    const url = buildAgentInAppUrl("host/with space", "agent:01");
    expect(url).toBe("paseo://h/host%2Fwith%20space/agent/agent%3A01");

    const withComment = buildAttachmentItem({
      annotation: BASE_ANNOTATION,
      hostId: "mac-mini",
      index: 1,
    });
    expect(PluginAttachmentItemSchema.parse(withComment)).toEqual({
      id: BASE_ANNOTATION.id,
      identifier: "#1",
      title: BASE_ANNOTATION.comment,
      subtitle: BASE_ANNOTATION.quote,
      url: "paseo://h/mac-mini/agent/agent-01",
      text: `> ${BASE_ANNOTATION.quote}\n\n${BASE_ANNOTATION.comment}`,
      resourceType: ANNOTATION_RESOURCE_TYPE,
    });

    const pureQuote: Annotation = { ...BASE_ANNOTATION, comment: "" };
    const withoutComment = buildAttachmentItem({
      annotation: pureQuote,
      hostId: "mac-mini",
    });
    expect(PluginAttachmentItemSchema.parse(withoutComment)).toEqual({
      id: pureQuote.id,
      identifier: pureQuote.id.slice(0, 8),
      title: pureQuote.quote,
      url: "paseo://h/mac-mini/agent/agent-01",
      text: `> ${pureQuote.quote}`,
      resourceType: ANNOTATION_RESOURCE_TYPE,
    });
    expect("subtitle" in withoutComment).toBe(false);
  });
});

describe("shared/rpc contracts", () => {
  it("declares explicit permissions and valid lowercase names on every RPC contract", () => {
    expect(annotationsHostInfoRpc.name).toBe("annotations.host-info");
    expect(annotationsHostInfoRpc.permissions).toEqual(["workspace.read"]);
    expect(annotationsListRpc.permissions).toEqual(["workspace.read"]);
    expect(annotationsSearchRpc.permissions).toEqual(["workspace.read"]);
    expect(annotationsAddRpc.permissions).toEqual(["workspace.write"]);
    expect(annotationsUpdateRpc.permissions).toEqual(["workspace.write"]);
    expect(annotationsRemoveRpc.permissions).toEqual(["workspace.write"]);
    expect(annotationsClearRpc.permissions).toEqual(["workspace.write"]);
  });

  it("wires attachment source contract and search payload schema", () => {
    expect(annotationsAttachmentSource.id).toBe(ATTACHMENT_SOURCE_ID);
    expect(annotationsAttachmentSource.search).toBe(annotationsSearchRpc);
    expect(annotationsSearchRpc.input.parse({})).toEqual({ query: "" });

    const payload = {
      items: [
        buildAttachmentItem({
          annotation: BASE_ANNOTATION,
          hostId: "mac-mini",
          index: 1,
        }),
      ],
    };
    expect(PluginAttachmentSearchPayloadSchema.parse(payload)).toEqual(payload);
    expect(annotationsSearchRpc.output.parse(payload)).toEqual(payload);
  });

  it("bounds annotations.remove ids array", () => {
    expect(
      annotationsRemoveRpc.input.safeParse({ agentId: "a1", ids: [] }).success,
    ).toBe(false);
    expect(
      annotationsRemoveRpc.input.safeParse({
        agentId: "a1",
        ids: Array.from(
          { length: MAX_ANNOTATIONS_PER_AGENT + 1 },
          (_, i) => `id-${i}`,
        ),
      }).success,
    ).toBe(false);
  });
});
