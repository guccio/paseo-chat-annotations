import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  annotationsAddRpc,
  annotationsClearRpc,
  annotationsListRpc,
  annotationsRemoveRpc,
  annotationsUpdateRpc,
} from "../shared/rpc";
import type { AddAnnotationInput, Annotation } from "../shared/types";

export const EMPTY_ANNOTATIONS: readonly Annotation[] = Object.freeze([]);
const EMPTY_AGENT_IDS: readonly string[] = Object.freeze([]);

export interface AnnotationStoreOptions {
  rpc: PluginClientContext["rpc"];
}

export interface UpdateAnnotationInput {
  agentId: string;
  id: string;
  comment: string;
}

export interface RemoveAnnotationsInput {
  agentId: string;
  ids: string[];
}

export class AnnotationStore {
  private readonly rpc: PluginClientContext["rpc"];
  private readonly byAgent = new Map<string, readonly Annotation[]>();
  private readonly loadedAgents = new Set<string>();
  private readonly agentRevisions = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  private allLoaded = false;
  private globalRevision = 0;
  private cachedAgentIds: readonly string[] = EMPTY_AGENT_IDS;
  private version = 0;
  private disposed = false;

  constructor(options: AnnotationStoreOptions) {
    this.rpc = options.rpc;
  }

  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) {
      return () => {};
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => {
    return this.version;
  };

  getByAgent = (agentId: string): readonly Annotation[] => {
    return this.byAgent.get(agentId) ?? EMPTY_ANNOTATIONS;
  };

  getAllAgentIds(): readonly string[] {
    return this.cachedAgentIds;
  }

  isLoaded(agentId: string): boolean {
    return this.allLoaded || this.loadedAgents.has(agentId);
  }

  async loadAgent(agentId: string): Promise<readonly Annotation[]> {
    const startAgentRev = this.getAgentRevision(agentId);
    const { annotations } = await this.rpc(annotationsListRpc, { agentId });
    if (this.disposed) {
      return EMPTY_ANNOTATIONS;
    }
    // Avoid clobbering newer local mutation results for this agent with a stale read.
    if (this.getAgentRevision(agentId) !== startAgentRev) {
      return this.getByAgent(agentId);
    }

    this.loadedAgents.add(agentId);
    this.setAgentAnnotations(agentId, annotations);
    return this.getByAgent(agentId);
  }

  async loadAll(): Promise<readonly Annotation[]> {
    const startGlobalRev = this.globalRevision;
    const { annotations } = await this.rpc(annotationsListRpc, {});
    if (this.disposed) {
      return EMPTY_ANNOTATIONS;
    }
    if (this.globalRevision !== startGlobalRev) {
      return this.collectAll();
    }

    const grouped = new Map<string, Annotation[]>();
    for (const annotation of annotations) {
      let bucket = grouped.get(annotation.agentId);
      if (!bucket) {
        bucket = [];
        grouped.set(annotation.agentId, bucket);
      }
      bucket.push(annotation);
    }

    this.allLoaded = true;
    let changed = false;

    for (const existingAgentId of Array.from(this.byAgent.keys())) {
      if (!grouped.has(existingAgentId)) {
        this.byAgent.delete(existingAgentId);
        changed = true;
      }
    }

    for (const [agentId, list] of grouped) {
      if (this.replaceAgentEntry(agentId, list)) {
        changed = true;
      }
    }

    if (changed) {
      this.rebuildAgentIdsAndEmit();
    }
    return this.collectAll();
  }

  async add(input: AddAnnotationInput): Promise<Annotation> {
    this.bumpRevision(input.agentId);
    const { annotation, annotations } = await this.rpc(annotationsAddRpc, input);
    if (!this.disposed) {
      this.bumpRevision(input.agentId);
      this.loadedAgents.add(input.agentId);
      this.setAgentAnnotations(input.agentId, annotations);
    }
    return annotation;
  }

  async update(input: UpdateAnnotationInput): Promise<Annotation> {
    this.bumpRevision(input.agentId);
    const { annotation, annotations } = await this.rpc(
      annotationsUpdateRpc,
      input,
    );
    if (!this.disposed) {
      this.bumpRevision(input.agentId);
      this.loadedAgents.add(input.agentId);
      this.setAgentAnnotations(input.agentId, annotations);
    }
    return annotation;
  }

  async remove(input: RemoveAnnotationsInput): Promise<readonly Annotation[]> {
    if (input.ids.length === 0) {
      return this.getByAgent(input.agentId);
    }
    this.bumpRevision(input.agentId);
    const { annotations } = await this.rpc(annotationsRemoveRpc, input);
    if (!this.disposed) {
      this.bumpRevision(input.agentId);
      this.loadedAgents.add(input.agentId);
      this.setAgentAnnotations(input.agentId, annotations);
    }
    return this.getByAgent(input.agentId);
  }

  async clear(agentId: string): Promise<void> {
    this.bumpRevision(agentId);
    const { annotations } = await this.rpc(annotationsClearRpc, { agentId });
    if (!this.disposed) {
      this.bumpRevision(agentId);
      this.loadedAgents.add(agentId);
      this.setAgentAnnotations(agentId, annotations);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.listeners.clear();
  }

  private getAgentRevision(agentId: string): number {
    return this.agentRevisions.get(agentId) ?? 0;
  }

  private bumpRevision(agentId: string): void {
    this.globalRevision += 1;
    this.agentRevisions.set(agentId, this.getAgentRevision(agentId) + 1);
  }

  private setAgentAnnotations(
    agentId: string,
    annotations: readonly Annotation[],
  ): void {
    if (this.replaceAgentEntry(agentId, annotations)) {
      this.rebuildAgentIdsAndEmit();
    }
  }

  private replaceAgentEntry(
    agentId: string,
    annotations: readonly Annotation[],
  ): boolean {
    const prev = this.byAgent.get(agentId) ?? EMPTY_ANNOTATIONS;
    if (annotations.length === 0) {
      if (!this.byAgent.has(agentId)) {
        return false;
      }
      this.byAgent.delete(agentId);
      return true;
    }

    if (annotationsListEqual(prev, annotations)) {
      return false;
    }

    this.byAgent.set(agentId, Object.freeze([...annotations]));
    return true;
  }

  private rebuildAgentIdsAndEmit(): void {
    const nextIds = Array.from(this.byAgent.keys());
    if (nextIds.length === 0) {
      this.cachedAgentIds = EMPTY_AGENT_IDS;
    } else if (
      nextIds.length !== this.cachedAgentIds.length ||
      nextIds.some((id, index) => this.cachedAgentIds[index] !== id)
    ) {
      this.cachedAgentIds = Object.freeze(nextIds);
    }
    this.version += 1;
    for (const listener of this.listeners) {
      listener();
    }
  }

  private collectAll(): readonly Annotation[] {
    const all: Annotation[] = [];
    for (const list of this.byAgent.values()) {
      all.push(...list);
    }
    return all;
  }
}

function annotationsListEqual(
  a: readonly Annotation[],
  b: readonly Annotation[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.id !== right.id ||
      left.agentId !== right.agentId ||
      left.workspaceId !== right.workspaceId ||
      left.messageId !== right.messageId ||
      left.role !== right.role ||
      left.quote !== right.quote ||
      left.comment !== right.comment ||
      left.createdAt !== right.createdAt ||
      left.updatedAt !== right.updatedAt
    ) {
      return false;
    }
  }
  return true;
}
