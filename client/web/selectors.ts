/**
 * Single constant table of verified Paseo `0.23.0` host DOM selectors and
 * plugin-owned root attributes.
 *
 * When a future Paseo release updates a DOM attribute, only this file needs
 * to change.
 */
export const SELECTORS = {
  /** Chat transcript scroll container (virtualized or plain web scroll). */
  CHAT_SCROLL: '[data-testid="agent-chat-scroll"]',
  /** Individual message row wrapper carrying `data-message-id`. */
  MESSAGE_ROW: "[data-message-id]",
  MESSAGE_ID_ATTR: "data-message-id",
  /** Message role markers. */
  USER_MESSAGE: '[data-testid="user-message"]',
  ASSISTANT_MESSAGE: '[data-testid="assistant-message"]',
  /** Workspace retained panel wrapper: `workspace-deck-entry-<serverId>:<workspaceId>`. */
  WORKSPACE_DECK_PREFIX: "workspace-deck-entry-",
  WORKSPACE_DECK_ENTRY: '[data-testid^="workspace-deck-entry-"]',
  /** Split-pane surface wrapper: `workspace-pane-<paneId>`. */
  WORKSPACE_PANE_PREFIX: "workspace-pane-",
  WORKSPACE_PANE: '[data-testid^="workspace-pane-"]',
  /** Explorer dock wrapper for agent tabs opened inside Explorer. */
  EXPLORER_SIDEBAR: '[data-testid="workspace-explorer-sidebar"]',
  TEST_ID_ATTR: "data-testid",
  /** Markdown copy metadata attributes emitted by Paseo `0.23.0`. */
  MARKDOWN_TAG_ATTR: "data-paseo-markdown-tag",
  MARKDOWN_LANG_ATTR: "data-paseo-markdown-language",
  /** Official built-in panel ID for agent chats in `workspaceLayout`. */
  AGENT_PANEL_ID: "paseo/agent",
  /** Editable elements excluded from selection toolbar triggering. */
  EDITABLE:
    'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
  /** Shadow-DOM host marker owned by this plugin. */
  PLUGIN_TOOLBAR_ROOT_ATTR: "data-paseo-chat-annotations-root",
  PLUGIN_TOOLBAR_ROOT: "[data-paseo-chat-annotations-root]",
  PLUGIN_TOOLBAR_HOST_ATTR: "data-paseo-host-id",
  /** Co-installed third-party selection bars to avoid overlapping (e.g. better-paseo). */
  EXTERNAL_SELECTION_BARS: "[data-bcselectionbar]",
} as const;
