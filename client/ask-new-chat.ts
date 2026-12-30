import type { PaseoAgentConfig } from "@getpaseo/client";
import type {
  PluginClientContext,
  PluginWorkspaceLayoutState,
} from "@getpaseo/plugin/client";
import { formatSingleAnnotation } from "../shared/format";
import type { AgentDirectory } from "./agent-directory";

export interface AskInNewChatInput {
  agentId: string;
  workspaceId: string;
  quote: string;
  comment: string;
}

export interface AskInNewChatDeps {
  client: Pick<PluginClientContext, "paseo" | "workspaceLayout">;
  agentDirectory: Pick<AgentDirectory, "getAgent">;
}

export interface AskInNewChatResult {
  agentId: string;
  tabId: string | null;
  paneId: string | null;
}

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function findSourcePaneId(
  state: PluginWorkspaceLayoutState,
  agentId: string,
): string | null {
  const sourceTab = state.tabs.find(
    (tab) =>
      tab.panelId === "paseo/agent" && tab.params.agentId === agentId,
  );
  return sourceTab?.paneId ?? null;
}

async function resolveProviderModel(
  deps: AskInNewChatDeps,
  provider: string,
  modelHint: string | null,
  cwd: string | null,
): Promise<string> {
  if (modelHint) {
    return `${provider}/${modelHint}`;
  }

  const listModels = deps.client.paseo.providers?.listModels;
  if (typeof listModels === "function") {
    const result = await listModels.call(
      deps.client.paseo.providers,
      provider,
      cwd ? { cwd } : undefined,
    );
    const models = result.models ?? [];
    const fallbackModel =
      nonEmpty(
        models.find((m) => m.isDefault && m.isSelectable !== false)?.id,
      ) ??
      nonEmpty(models.find((m) => m.isSelectable !== false)?.id) ??
      nonEmpty(models[0]?.id);
    if (fallbackModel) {
      return `${provider}/${fallbackModel}`;
    }
  }

  throw new Error(
    `Cannot determine model for provider "${provider}" when starting a new chat.`,
  );
}

/**
 * Creates a follow-up agent in the same workspace inheriting the source agent's
 * provider/model, modeId, and thinkingOptionId (omitting null/undefined fields),
 * sends the formatted quote + comment as its initial prompt, and opens the new
 * agent tab beside the current pane.
 *
 * Layout open/move errors are logged and swallowed so a successfully created
 * chat never reports failure or encourages duplicate creation.
 */
export async function askInNewChat(
  deps: AskInNewChatDeps,
  input: AskInNewChatInput,
): Promise<AskInNewChatResult> {
  const trimmedQuote = input.quote.trim();
  const trimmedComment = input.comment.trim();
  if (trimmedQuote.length === 0 && trimmedComment.length === 0) {
    throw new Error("Cannot ask in a new chat without a quote or comment.");
  }

  const sourceAgent = deps.agentDirectory.getAgent(input.agentId);
  if (!sourceAgent) {
    throw new Error(
      `Source agent "${input.agentId}" is no longer available.`,
    );
  }

  const provider = nonEmpty(sourceAgent.provider);
  if (!provider) {
    throw new Error(
      `Source agent "${input.agentId}" has no provider configured.`,
    );
  }

  const modelHint =
    nonEmpty(sourceAgent.model) ?? nonEmpty(sourceAgent.runtimeInfo?.model);
  const providerModel = await resolveProviderModel(
    deps,
    provider,
    modelHint,
    nonEmpty(sourceAgent.cwd),
  );

  const modeId = nonEmpty(sourceAgent.currentModeId);
  const thinkingOptionId = nonEmpty(sourceAgent.thinkingOptionId);

  const config: PaseoAgentConfig = {
    provider: providerModel,
    ...(modeId ? { modeId } : {}),
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
  };

  const prompt = formatSingleAnnotation({
    quote: input.quote,
    comment: input.comment,
  });

  const newAgent = await deps.client.paseo.workspaces
    .ref(input.workspaceId)
    .agents.create({
      config,
      prompt,
    });

  let tabId: string | null = null;
  let paneId: string | null = null;

  try {
    const layout = deps.client.workspaceLayout(input.workspaceId);
    const beforeState = layout.get();
    const sourcePaneId = findSourcePaneId(beforeState, input.agentId);

    let location = layout.open(
      {
        panelId: "paseo/agent",
        params: { agentId: newAgent.id },
      },
      {
        placement: { type: "beside" },
      },
    );

    const stayedInOriginalPane =
      location.paneId !== null &&
      (location.paneId === beforeState.focusedPaneId ||
        (sourcePaneId !== null && location.paneId === sourcePaneId));

    if (stayedInOriginalPane) {
      try {
        location = layout.move(location.tabId, { type: "beside" });
        layout.focus(location.tabId);
      } catch (moveError) {
        console.warn(
          "[chat-annotations] failed to move new chat tab beside:",
          moveError,
        );
      }
    }

    tabId = location.tabId;
    paneId = location.paneId;
  } catch (layoutError) {
    console.warn(
      "[chat-annotations] failed to open new chat tab:",
      layoutError,
    );
  }

  return {
    agentId: newAgent.id,
    tabId,
    paneId,
  };
}
