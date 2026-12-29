import { z } from "zod";

export const PLUGIN_ID = "chat-annotations";
export const ATTACHMENT_SOURCE_ID = "chat-annotations";
export const ANNOTATION_RESOURCE_TYPE = "chat-annotation";

export const ANNOTATION_STORE_VERSION = 1;
export const MAX_ANNOTATIONS_PER_AGENT = 50;
export const MAX_QUOTE_LENGTH = 8_000;
export const MAX_COMMENT_LENGTH = 4_000;
export const ANNOTATION_SNIPPET_MAX_LENGTH = 60;
export const ANNOTATION_TITLE_MAX_LENGTH = 80;

export const AnnotationRoleSchema = z.enum(["assistant", "user", "unknown"]);
export type AnnotationRole = z.infer<typeof AnnotationRoleSchema>;

const NonBlankQuoteSchema = z
  .string()
  .min(1)
  .max(MAX_QUOTE_LENGTH)
  .refine((value) => value.trim().length > 0, {
    message: "Quote must not be blank.",
  });

export const AnnotationSchema = z.object({
  id: z.string().min(1).max(128),
  agentId: z.string().min(1).max(256),
  workspaceId: z.string().min(1).max(256),
  messageId: z.string().min(1).max(256).optional(),
  role: AnnotationRoleSchema,
  quote: NonBlankQuoteSchema,
  comment: z.string().max(MAX_COMMENT_LENGTH),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type Annotation = z.infer<typeof AnnotationSchema>;

export const AddAnnotationInputSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  agentId: z.string().min(1).max(256),
  workspaceId: z.string().min(1).max(256),
  messageId: z.string().min(1).max(256).optional(),
  role: AnnotationRoleSchema.default("unknown"),
  quote: NonBlankQuoteSchema,
  comment: z.string().max(MAX_COMMENT_LENGTH).default(""),
});
export type AddAnnotationInput = z.infer<typeof AddAnnotationInputSchema>;

export const AnnotationStoreDataSchema = z.object({
  version: z.literal(ANNOTATION_STORE_VERSION),
  byAgent: z.record(z.string(), z.array(AnnotationSchema)),
});
export type AnnotationStoreData = z.infer<typeof AnnotationStoreDataSchema>;
