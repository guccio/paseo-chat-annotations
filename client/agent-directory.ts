import type {
  OwnedSubscription,
  PaseoAgent,
  PaseoAgentListResult,
  PaseoAgentUpdate,
} from "@getpaseo/client";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { annotationsHostInfoRpc } from "../shared/rpc";

export interface AgentDirectoryOptions {
  client: Pick<PluginClientContext, "rpc" | "paseo">;
  onError?: (error: unknown) => void;
}

export class AgentDirectory {
  private readonly client: Pick<PluginClientContext, "rpc" | "paseo">;
  private readonly onError?: (error: unknown) => void;
  private readonly agents = new Map<string, PaseoAgent>();
  private readonly listeners = new Set<() => void>();

  private hostId: string | null = null;
  private hostLabel: string | null = null;
  private startPromise: Promise<void> | null = null;
  private subscription: OwnedSubscription<PaseoAgentListResult> | null = null;
  private unsubscribeUpdates: (() => void) | null = null;
  private unsubscribeSnapshot: (() => void) | null = null;
  private disposed = false;

  constructor(options: AgentDirectoryOptions) {
    this.client = options.client;
    this.onError = options.onError;
  }

  start(): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    // Listen before requesting the subscribed list so live updates arriving
    // immediately after subscription establishment are not missed.
    this.unsubscribeUpdates = this.client.paseo.agents.subscribe((update) => {
      this.applyUpdate(update);
    });

    const hostInfoTask = this.client
      .rpc(annotationsHostInfoRpc, {})
      .then((info) => {
        if (this.disposed) {
          return;
        }
        const changed =
          this.hostId !== info.hostId || this.hostLabel !== info.hostLabel;
        this.hostId = info.hostId;
        this.hostLabel = info.hostLabel;
        if (changed) {
          this.emit();
        }
      })
      .catch((error: unknown) => {
        if (!this.disposed) {
          this.onError?.(error);
        }
      });

    const agentsTask = this.client.paseo.agents
      .list({ subscribe: {} })
      .then((result) => {
        if (this.disposed) {
          void result.subscription.release().catch(() => {});
          return;
        }

        this.subscription = result.subscription;
        this.replaceEntries(result.entries);

        // Keep snapshots in sync across reconnects.
        this.unsubscribeSnapshot = result.subscription.subscribe({
          snapshot: (snap) => {
            if (!this.disposed) {
              this.replaceEntries(snap.entries);
            }
          },
          update: () => {
            // Live agent_update events are already handled via agents.subscribe.
          },
          error: (error) => {
            if (!this.disposed) {
              this.onError?.(error);
            }
          },
        });
      })
      .catch((error: unknown) => {
        if (!this.disposed) {
          this.onError?.(error);
        }
      });

    this.startPromise = Promise.all([hostInfoTask, agentsTask]).then(() => {});
    return this.startPromise;
  }

  getHostId(): string | null {
    return this.hostId;
  }

  getHostLabel(): string | null {
    return this.hostLabel;
  }

  getAgent(agentId: string): PaseoAgent | null {
    return this.agents.get(agentId) ?? null;
  }

  hasAgent(agentId: string): boolean {
    return this.agents.has(agentId);
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) {
      return () => {};
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    const unsubUpdates = this.unsubscribeUpdates;
    this.unsubscribeUpdates = null;
    unsubUpdates?.();

    const unsubSnapshot = this.unsubscribeSnapshot;
    this.unsubscribeSnapshot = null;
    unsubSnapshot?.();

    const sub = this.subscription;
    this.subscription = null;
    if (sub) {
      void sub.release().catch(() => {});
    }

    this.agents.clear();
    this.listeners.clear();
  }

  private replaceEntries(entries: PaseoAgentListResult["entries"]): void {
    this.agents.clear();
    for (const entry of entries) {
      if (!entry.agent.archivedAt) {
        this.agents.set(entry.agent.id, entry.agent);
      }
    }
    this.emit();
  }

  private applyUpdate(update: PaseoAgentUpdate): void {
    if (this.disposed) {
      return;
    }
    if (update.kind === "remove") {
      if (this.agents.delete(update.agentId)) {
        this.emit();
      }
      return;
    }

    const agent = update.agent;
    if (agent.archivedAt) {
      if (this.agents.delete(agent.id)) {
        this.emit();
      }
      return;
    }

    this.agents.set(agent.id, agent);
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
