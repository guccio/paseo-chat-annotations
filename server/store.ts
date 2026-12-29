import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  AddAnnotationInputSchema,
  ANNOTATION_STORE_VERSION,
  AnnotationSchema,
  AnnotationStoreDataSchema,
  MAX_ANNOTATIONS_PER_AGENT,
  type AddAnnotationInput,
  type Annotation,
  type AnnotationStoreData,
} from "../shared/types";

const STORE_FILENAME = "annotations.json";
const CORRUPT_BACKUP_PREFIX = "annotations.corrupt.";
const CORRUPT_BACKUP_SUFFIX = ".json";

function createEmptyStore(): AnnotationStoreData {
  return {
    version: ANNOTATION_STORE_VERSION,
    byAgent: {},
  };
}

function cloneAnnotation(annotation: Annotation): Annotation {
  return { ...annotation };
}

function sortByRecency(annotations: readonly Annotation[]): Annotation[] {
  return [...annotations].sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) {
      return b.updatedAt - a.updatedAt;
    }
    if (b.createdAt !== a.createdAt) {
      return b.createdAt - a.createdAt;
    }
    return a.id.localeCompare(b.id);
  });
}

function getAgentAnnotations(
  data: AnnotationStoreData,
  agentId: string,
): Annotation[] {
  if (!Object.hasOwn(data.byAgent, agentId)) {
    return [];
  }
  return data.byAgent[agentId] ?? [];
}

function pruneEmptyAgents(data: AnnotationStoreData): AnnotationStoreData {
  const byAgent: Record<string, Annotation[]> = {};
  for (const [agentId, items] of Object.entries(data.byAgent)) {
    if (items.length > 0) {
      byAgent[agentId] = items;
    }
  }
  return {
    version: ANNOTATION_STORE_VERSION,
    byAgent,
  };
}

function isEnoentError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

const RENAME_RETRY_DELAYS_MS = [25, 50, 100] as const;

function isTransientRenameError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === "EPERM" || code === "EACCES" || code === "EBUSY";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const delay = RENAME_RETRY_DELAYS_MS[attempt];
      if (delay === undefined || !isTransientRenameError(error)) {
        throw error;
      }
      await sleep(delay);
    }
  }
}

export interface UpdateAnnotationInput {
  agentId: string;
  id: string;
  comment: string;
}

export interface RemoveAnnotationsInput {
  agentId: string;
  ids: readonly string[];
}

export interface AnnotationMutationResult {
  annotation: Annotation;
  annotations: Annotation[];
}

export interface AnnotationListResult {
  annotations: Annotation[];
}

export class AnnotationStore {
  readonly dataDir: string;
  readonly filePath: string;

  private data: AnnotationStoreData = createEmptyStore();
  private loadPromise: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, STORE_FILENAME);
  }

  load(): Promise<void> {
    if (this.loadPromise === null) {
      this.loadPromise = this.loadFromDisk().catch((error) => {
        this.loadPromise = null;
        throw error;
      });
    }
    return this.loadPromise;
  }

  async flush(): Promise<void> {
    await this.writeQueue;
  }

  async list(agentId?: string): Promise<Annotation[]> {
    await this.load();
    if (agentId !== undefined) {
      return getAgentAnnotations(this.data, agentId).map(cloneAnnotation);
    }
    const all: Annotation[] = [];
    for (const items of Object.values(this.data.byAgent)) {
      all.push(...items);
    }
    return sortByRecency(all).map(cloneAnnotation);
  }

  async search(query: string): Promise<Annotation[]> {
    await this.load();
    const normalized = query.trim().toLowerCase();
    const all: Annotation[] = [];
    for (const items of Object.values(this.data.byAgent)) {
      all.push(...items);
    }
    const filtered =
      normalized.length === 0
        ? all
        : all.filter(
            (item) =>
              item.quote.toLowerCase().includes(normalized) ||
              item.comment.toLowerCase().includes(normalized) ||
              item.agentId.toLowerCase().includes(normalized),
          );
    return sortByRecency(filtered).map(cloneAnnotation);
  }

  add(input: AddAnnotationInput): Promise<AnnotationMutationResult> {
    const parsed = AddAnnotationInputSchema.parse(input);
    return this.enqueue(async () => {
      const existing = getAgentAnnotations(this.data, parsed.agentId);
      if (existing.length >= MAX_ANNOTATIONS_PER_AGENT) {
        throw new Error(
          `Annotation limit reached for agent "${parsed.agentId}" (max ${MAX_ANNOTATIONS_PER_AGENT}).`,
        );
      }

      const id = parsed.id ?? randomUUID();
      if (existing.some((item) => item.id === id)) {
        throw new Error(
          `Annotation "${id}" already exists for agent "${parsed.agentId}".`,
        );
      }

      const now = Date.now();
      const annotation = AnnotationSchema.parse({
        id,
        agentId: parsed.agentId,
        workspaceId: parsed.workspaceId,
        ...(parsed.messageId !== undefined
          ? { messageId: parsed.messageId }
          : {}),
        role: parsed.role,
        quote: parsed.quote,
        comment: parsed.comment,
        createdAt: now,
        updatedAt: now,
      });

      const nextList = [...existing, annotation];
      const nextData: AnnotationStoreData = {
        version: ANNOTATION_STORE_VERSION,
        byAgent: {
          ...this.data.byAgent,
          [parsed.agentId]: nextList,
        },
      };

      await this.persist(nextData);
      this.data = nextData;

      return {
        annotation: cloneAnnotation(annotation),
        annotations: nextList.map(cloneAnnotation),
      };
    });
  }

  update(input: UpdateAnnotationInput): Promise<AnnotationMutationResult> {
    return this.enqueue(async () => {
      const existing = getAgentAnnotations(this.data, input.agentId);
      const index = existing.findIndex((item) => item.id === input.id);
      if (index === -1) {
        throw new Error(
          `Annotation "${input.id}" not found for agent "${input.agentId}".`,
        );
      }

      const current = existing[index]!;
      const updated = AnnotationSchema.parse({
        ...current,
        comment: input.comment,
        updatedAt: Date.now(),
      });

      const nextList = existing.map((item, idx) =>
        idx === index ? updated : item,
      );
      const nextData: AnnotationStoreData = {
        version: ANNOTATION_STORE_VERSION,
        byAgent: {
          ...this.data.byAgent,
          [input.agentId]: nextList,
        },
      };

      await this.persist(nextData);
      this.data = nextData;

      return {
        annotation: cloneAnnotation(updated),
        annotations: nextList.map(cloneAnnotation),
      };
    });
  }

  remove(input: RemoveAnnotationsInput): Promise<AnnotationListResult> {
    return this.enqueue(async () => {
      if (!Object.hasOwn(this.data.byAgent, input.agentId)) {
        return { annotations: [] };
      }

      const existing = this.data.byAgent[input.agentId] ?? [];
      const idSet = new Set(input.ids);
      const nextList = existing.filter((item) => !idSet.has(item.id));
      if (nextList.length === existing.length) {
        return { annotations: nextList.map(cloneAnnotation) };
      }

      const nextByAgent = { ...this.data.byAgent };
      if (nextList.length === 0) {
        delete nextByAgent[input.agentId];
      } else {
        nextByAgent[input.agentId] = nextList;
      }

      const nextData: AnnotationStoreData = {
        version: ANNOTATION_STORE_VERSION,
        byAgent: nextByAgent,
      };

      await this.persist(nextData);
      this.data = nextData;

      return {
        annotations: nextList.map(cloneAnnotation),
      };
    });
  }

  clear(agentId: string): Promise<AnnotationListResult> {
    return this.enqueue(async () => {
      if (!Object.hasOwn(this.data.byAgent, agentId)) {
        return { annotations: [] };
      }

      const nextByAgent = { ...this.data.byAgent };
      delete nextByAgent[agentId];

      const nextData: AnnotationStoreData = {
        version: ANNOTATION_STORE_VERSION,
        byAgent: nextByAgent,
      };

      await this.persist(nextData);
      this.data = nextData;

      return { annotations: [] };
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      await this.load();
      return operation();
    };
    const result = this.writeQueue.then(run, run);
    this.writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async loadFromDisk(): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });

    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, "utf8");
    } catch (error) {
      if (isEnoentError(error)) {
        this.data = createEmptyStore();
        return;
      }
      throw error;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch (error) {
      await this.recoverFromCorruptFile(error);
      return;
    }

    const validated = AnnotationStoreDataSchema.safeParse(parsedJson);
    if (!validated.success) {
      await this.recoverFromCorruptFile(validated.error);
      return;
    }

    this.data = pruneEmptyAgents(validated.data);
  }

  private async recoverFromCorruptFile(reason: unknown): Promise<void> {
    const timestamp = Date.now();
    let backupPath = path.join(
      this.dataDir,
      `${CORRUPT_BACKUP_PREFIX}${timestamp}${CORRUPT_BACKUP_SUFFIX}`,
    );

    try {
      await fs.access(backupPath);
      backupPath = path.join(
        this.dataDir,
        `${CORRUPT_BACKUP_PREFIX}${timestamp}-${randomUUID().slice(0, 6)}${CORRUPT_BACKUP_SUFFIX}`,
      );
    } catch {
      // Target backup name does not exist yet.
    }

    try {
      await fs.rename(this.filePath, backupPath);
      console.warn(
        `[chat-annotations] Backed up invalid annotations store to ${path.basename(backupPath)} and reset to empty.`,
        reason,
      );
    } catch (backupError) {
      console.warn(
        "[chat-annotations] Failed to back up invalid annotations store; resetting in memory.",
        { reason, backupError },
      );
    }

    this.data = createEmptyStore();
  }

  private async persist(data: AnnotationStoreData): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true });
    const tempPath = path.join(
      this.dataDir,
      `${STORE_FILENAME}.tmp.${process.pid}.${randomUUID()}`,
    );
    const payload = `${JSON.stringify(data, null, 2)}\n`;

    try {
      await fs.writeFile(tempPath, payload, "utf8");
      await renameWithRetry(tempPath, this.filePath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}
