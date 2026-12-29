import {
  defineAttachmentSource,
  defineRpc,
  PluginAttachmentSearchPayloadSchema,
} from "@getpaseo/plugin";
import { z } from "zod";
import {
  AddAnnotationInputSchema,
  AnnotationSchema,
  ATTACHMENT_SOURCE_ID,
  MAX_ANNOTATIONS_PER_AGENT,
  MAX_COMMENT_LENGTH,
} from "./types";

const AgentIdSchema = z.string().min(1).max(256);
const AnnotationIdSchema = z.string().min(1).max(128);

export const annotationsHostInfoRpc = defineRpc({
  name: "annotations.host-info",
  permissions: ["workspace.read"],
  input: z.object({}),
  output: z.object({
    hostId: z.string(),
    hostLabel: z.string(),
  }),
});

export const annotationsListRpc = defineRpc({
  name: "annotations.list",
  permissions: ["workspace.read"],
  input: z.object({
    agentId: AgentIdSchema.optional(),
  }),
  output: z.object({
    annotations: z.array(AnnotationSchema),
  }),
});

export const annotationsSearchRpc = defineRpc({
  name: "annotations.search",
  permissions: ["workspace.read"],
  input: z.object({
    query: z.string().default(""),
  }),
  output: PluginAttachmentSearchPayloadSchema,
});

export const annotationsAddRpc = defineRpc({
  name: "annotations.add",
  permissions: ["workspace.write"],
  input: AddAnnotationInputSchema,
  output: z.object({
    annotation: AnnotationSchema,
    annotations: z.array(AnnotationSchema),
  }),
});

export const annotationsUpdateRpc = defineRpc({
  name: "annotations.update",
  permissions: ["workspace.write"],
  input: z.object({
    agentId: AgentIdSchema,
    id: AnnotationIdSchema,
    comment: z.string().max(MAX_COMMENT_LENGTH),
  }),
  output: z.object({
    annotation: AnnotationSchema,
    annotations: z.array(AnnotationSchema),
  }),
});

export const annotationsRemoveRpc = defineRpc({
  name: "annotations.remove",
  permissions: ["workspace.write"],
  input: z.object({
    agentId: AgentIdSchema,
    ids: z.array(AnnotationIdSchema).min(1).max(MAX_ANNOTATIONS_PER_AGENT),
  }),
  output: z.object({
    annotations: z.array(AnnotationSchema),
  }),
});

export const annotationsClearRpc = defineRpc({
  name: "annotations.clear",
  permissions: ["workspace.write"],
  input: z.object({
    agentId: AgentIdSchema,
  }),
  output: z.object({
    annotations: z.array(AnnotationSchema),
  }),
});

export const annotationsAttachmentSource = defineAttachmentSource({
  id: ATTACHMENT_SOURCE_ID,
  title: "Chat Annotations",
  icon: "MessageSquareQuote",
  pickerTitle: "Chat Annotations",
  searchPlaceholder: "Search saved annotations...",
  search: annotationsSearchRpc,
});
