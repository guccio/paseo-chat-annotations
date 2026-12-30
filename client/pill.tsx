import {
  useComposers,
  usePaseo,
  useTranslation,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  type PluginPaseoApi,
} from "@getpaseo/plugin/client";
import {
  ComposerPill,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from "react";
import { Pressable, Text, View } from "react-native";
import { buildQuoteSnippet, formatAnnotationsBundle } from "../shared/format";
import { MAX_COMMENT_LENGTH } from "../shared/types";
import type { AnnotationStore } from "./annotation-store";
import type { ComposerSyncController } from "./composer-sync";
import { messages } from "./messages";

const POPOVER_QUOTE_SNIPPET_LENGTH = 180;

export interface CreateAnnotationsPillOptions {
  store: AnnotationStore;
  composerSync: ComposerSyncController;
}

export interface AnnotationsPillComponents {
  AnnotationsPill: ComponentType<PluginComposerPillItemProps>;
  AnnotationsPopover: ComponentType<PluginComposerPillPopoverProps>;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return String(error);
}

function isUnsupportedQueueOptionError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "HostFeatureUnsupportedError") {
    return true;
  }
  const message = error.message.toLowerCase();
  return (
    message.includes("without an agent sender") ||
    message.includes("queue a message behind a running turn") ||
    message.includes("activeturnbehavior") ||
    message.includes("active_turn_behavior") ||
    message.includes("unrecognized key") ||
    message.includes("unknown option") ||
    message.includes("unsupported option") ||
    message.includes("does not support") ||
    message.includes("not supported") ||
    message.includes("non-agent")
  );
}

async function sendWithQueueFallback(
  agent: ReturnType<PluginPaseoApi["agents"]["ref"]>,
  payload: string,
): Promise<void> {
  try {
    await agent.send(payload, { activeTurnBehavior: "queue" });
  } catch (error) {
    if (!isUnsupportedQueueOptionError(error)) {
      throw error;
    }
    await agent.send(payload);
  }
}

/**
 * Factory binding the composer pill and management popover to a single host
 * installation's store and sync controller (no module-level singletons).
 */
export function createAnnotationsPill({
  store,
  composerSync,
}: CreateAnnotationsPillOptions): AnnotationsPillComponents {
  function AnnotationsPopover({
    theme,
    layout,
    agentId,
    close,
  }: PluginComposerPillPopoverProps) {
    const { t } = useTranslation(messages);
    const paseo = usePaseo();
    const toast = useToast();
    const composers = useComposers({ agentId });
    const composer = composers[0] ?? null;

    const annotations = useSyncExternalStore(store.subscribe, () =>
      store.getByAgent(agentId),
    );

    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingText, setEditingText] = useState("");
    const [busyAction, setBusyAction] = useState<string | null>(null);
    const busyRef = useRef(false);
    const isBusy = busyAction !== null;

    useEffect(() => {
      if (editingId && !annotations.some((item) => item.id === editingId)) {
        setEditingId(null);
        setEditingText("");
      }
    }, [annotations, editingId]);

    const colors = useMemo(() => {
      const c = theme.colors;
      return {
        surface0: c.surface0,
        surface1: c.surface1 ?? c.surface0,
        surface2: c.surface2 ?? c.surface1 ?? c.surface0,
        border: c.border ?? c.foregroundMuted,
        foreground: c.foreground,
        foregroundMuted: c.foregroundMuted ?? c.foreground,
        accent: c.accent ?? c.foreground,
        accentForeground: c.accentForeground ?? c.surface0,
        danger: c.statusDanger ?? c.foreground,
      };
    }, [theme.colors]);

    const fontSizes = useMemo(() => {
      const base = theme.fontSize?.base ?? 14;
      return {
        sm: theme.fontSize?.sm ?? 12,
        base,
        content: theme.fontSize?.content ?? base,
      };
    }, [theme.fontSize]);

    const pad = layout.compact ? 14 : 12;
    const minButtonHeight = layout.compact ? 38 : 30;

    const startEdit = useCallback((id: string, comment: string) => {
      setEditingId(id);
      setEditingText(comment);
    }, []);

    const cancelEdit = useCallback(() => {
      setEditingId(null);
      setEditingText("");
    }, []);

    const handleSaveEdit = useCallback(
      async (id: string) => {
        if (busyRef.current) {
          return;
        }
        busyRef.current = true;
        setBusyAction(`save:${id}`);
        try {
          await store.update({
            agentId,
            id,
            comment: editingText.trim(),
          });
          setEditingId(null);
          setEditingText("");
        } catch (error) {
          toast.error(
            t("popover.errors.updateFailed", {
              message: getErrorMessage(error),
            }),
          );
        } finally {
          busyRef.current = false;
          setBusyAction(null);
        }
      },
      [agentId, editingText, t, toast],
    );

    const handleDelete = useCallback(
      async (id: string) => {
        if (busyRef.current) {
          return;
        }
        busyRef.current = true;
        setBusyAction(`delete:${id}`);
        try {
          await store.remove({ agentId, ids: [id] });
          if (editingId === id) {
            setEditingId(null);
            setEditingText("");
          }
        } catch (error) {
          toast.error(
            t("popover.errors.deleteFailed", {
              message: getErrorMessage(error),
            }),
          );
        } finally {
          busyRef.current = false;
          setBusyAction(null);
        }
      },
      [agentId, editingId, t, toast],
    );

    const handleClearAll = useCallback(async () => {
      if (busyRef.current || annotations.length === 0) {
        return;
      }
      busyRef.current = true;
      setBusyAction("clear");
      try {
        await store.clear(agentId);
        setEditingId(null);
        setEditingText("");
      } catch (error) {
        toast.error(
          t("popover.errors.clearFailed", {
            message: getErrorMessage(error),
          }),
        );
      } finally {
        busyRef.current = false;
        setBusyAction(null);
      }
    }, [agentId, annotations.length, t, toast]);

    const handleSendNow = useCallback(async () => {
      if (busyRef.current || annotations.length === 0) {
        return;
      }
      busyRef.current = true;
      setBusyAction("send");
      try {
        const bundle = formatAnnotationsBundle(annotations);
        const draft = composer?.prompt.trim() ?? "";
        const hasDraft = draft.length > 0;
        const payload = hasDraft ? `${draft}\n\n${bundle}` : bundle;

        await sendWithQueueFallback(paseo.agents.ref(agentId), payload);
        if (hasDraft && composer) {
          composer.setPrompt("");
        }
        try {
          await store.clear(agentId);
        } catch (clearError) {
          toast.error(
            t("popover.errors.clearFailed", {
              message: getErrorMessage(clearError),
            }),
          );
          return;
        }
        close();
      } catch (error) {
        toast.error(
          t("popover.errors.sendFailed", {
            message: getErrorMessage(error),
          }),
        );
      } finally {
        busyRef.current = false;
        setBusyAction(null);
      }
    }, [agentId, annotations, close, composer, paseo, t, toast]);

    const handleInsertAsText = useCallback(async () => {
      if (busyRef.current || annotations.length === 0) {
        return;
      }
      if (!composer) {
        toast.error(t("popover.errors.composerUnavailable"));
        return;
      }
      busyRef.current = true;
      setBusyAction("insert");
      try {
        const bundle = formatAnnotationsBundle(annotations);
        composer.insertText(bundle);
        try {
          await store.clear(agentId);
        } catch (clearError) {
          toast.error(
            t("popover.errors.clearFailed", {
              message: getErrorMessage(clearError),
            }),
          );
          return;
        }
        close();
        try {
          await composer.focus();
        } catch {
          // Focusing the composer after closing the popover/sheet is best-effort.
        }
      } catch (error) {
        toast.error(
          t("popover.errors.insertFailed", {
            message: getErrorMessage(error),
          }),
        );
      } finally {
        busyRef.current = false;
        setBusyAction(null);
      }
    }, [agentId, annotations, close, composer, t, toast]);

    const styles = useMemo(
      () => ({
        root: {
          flex: 1,
          minHeight: 0,
          backgroundColor: colors.surface0,
        },
        header: {
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "space-between" as const,
          paddingHorizontal: pad,
          paddingVertical: layout.compact ? 12 : 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          gap: 8,
        },
        headerTitle: {
          color: colors.foreground,
          fontSize: fontSizes.base,
          fontWeight: "600" as const,
        },
        headerCount: {
          color: colors.foregroundMuted,
          fontSize: fontSizes.sm,
        },
        scroll: {
          flex: 1,
          minHeight: 0,
        },
        scrollContent: {
          paddingHorizontal: pad,
          paddingVertical: 10,
          gap: 10,
        },
        emptyContainer: {
          paddingVertical: 20,
          alignItems: "center" as const,
          justifyContent: "center" as const,
        },
        emptyText: {
          color: colors.foregroundMuted,
          fontSize: fontSizes.base,
          textAlign: "center" as const,
        },
        card: {
          backgroundColor: colors.surface1,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 8,
          padding: layout.compact ? 12 : 10,
          gap: 8,
        },
        cardHeader: {
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "space-between" as const,
          gap: 8,
        },
        indexText: {
          color: colors.accent,
          fontSize: fontSizes.sm,
          fontWeight: "600" as const,
        },
        cardActions: {
          flexDirection: "row" as const,
          alignItems: "center" as const,
          gap: 10,
        },
        linkButtonText: {
          color: colors.foregroundMuted,
          fontSize: fontSizes.sm,
          fontWeight: "500" as const,
        },
        dangerText: {
          color: colors.danger,
          fontSize: fontSizes.sm,
          fontWeight: "500" as const,
        },
        quoteContainer: {
          borderLeftWidth: 2,
          borderLeftColor: colors.border,
          paddingLeft: 8,
        },
        quoteText: {
          color: colors.foregroundMuted,
          fontSize: fontSizes.sm,
        },
        commentText: {
          color: colors.foreground,
          fontSize: fontSizes.content,
        },
        quoteOnlyText: {
          color: colors.foregroundMuted,
          fontSize: fontSizes.sm,
          fontStyle: "italic" as const,
        },
        editContainer: {
          gap: 8,
        },
        input: {
          backgroundColor: colors.surface0,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 6,
          paddingHorizontal: 10,
          paddingVertical: 8,
          color: colors.foreground,
          fontSize: fontSizes.content,
          minHeight: layout.compact ? 76 : 64,
          textAlignVertical: "top" as const,
        },
        editActions: {
          flexDirection: "row" as const,
          justifyContent: "flex-end" as const,
          gap: 8,
        },
        footer: {
          paddingHorizontal: pad,
          paddingVertical: layout.compact ? 12 : 10,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          gap: 8,
        },
        footerRow: {
          flexDirection: layout.compact ? ("column" as const) : ("row" as const),
          alignItems: "stretch" as const,
          gap: 8,
        },
        primaryButton: {
          flex: layout.compact ? undefined : 1,
          minHeight: minButtonHeight,
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderRadius: 6,
          backgroundColor: colors.accent,
          alignItems: "center" as const,
          justifyContent: "center" as const,
        },
        primaryButtonText: {
          color: colors.accentForeground,
          fontSize: fontSizes.sm,
          fontWeight: "600" as const,
        },
        secondaryButton: {
          flex: layout.compact ? undefined : 1,
          minHeight: minButtonHeight,
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderRadius: 6,
          backgroundColor: colors.surface2,
          borderWidth: 1,
          borderColor: colors.border,
          alignItems: "center" as const,
          justifyContent: "center" as const,
        },
        secondaryButtonText: {
          color: colors.foreground,
          fontSize: fontSizes.sm,
          fontWeight: "500" as const,
        },
        clearRow: {
          alignItems: layout.compact ? ("center" as const) : ("flex-end" as const),
        },
        clearButton: {
          paddingHorizontal: 6,
          paddingVertical: 4,
        },
        inlineActionButton: {
          minHeight: layout.compact ? 32 : 26,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 6,
          alignItems: "center" as const,
          justifyContent: "center" as const,
        },
      }),
      [colors, fontSizes, layout.compact, minButtonHeight, pad],
    );

    return (
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{t("popover.title")}</Text>
          <Text style={styles.headerCount}>
            {t("popover.count", { count: annotations.length })}
          </Text>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
        >
          {annotations.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>{t("popover.empty")}</Text>
            </View>
          ) : (
            annotations.map((item, idx) => {
              const isEditing = editingId === item.id;
              const trimmedComment = item.comment.trim();
              return (
                <View key={item.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.indexText}>#{idx + 1}</Text>
                    <View style={styles.cardActions}>
                      {!isEditing ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("popover.edit")}
                          disabled={isBusy}
                          onPress={() => startEdit(item.id, item.comment)}
                          style={({ pressed }) => ({
                            opacity: isBusy ? 0.5 : pressed ? 0.7 : 1,
                          })}
                        >
                          <Text style={styles.linkButtonText}>
                            {t("popover.edit")}
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t("popover.delete")}
                        disabled={isBusy}
                        onPress={() => {
                          void handleDelete(item.id);
                        }}
                        style={({ pressed }) => ({
                          opacity: isBusy ? 0.5 : pressed ? 0.7 : 1,
                        })}
                      >
                        <Text style={styles.dangerText}>
                          {t("popover.delete")}
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.quoteContainer}>
                    <Text numberOfLines={3} style={styles.quoteText}>
                      {buildQuoteSnippet(
                        item.quote,
                        POPOVER_QUOTE_SNIPPET_LENGTH,
                      )}
                    </Text>
                  </View>

                  {isEditing ? (
                    <View style={styles.editContainer}>
                      <TextInput
                        value={editingText}
                        onChangeText={setEditingText}
                        multiline
                        autoFocus
                        editable={!isBusy}
                        maxLength={MAX_COMMENT_LENGTH}
                        placeholder={t("popover.commentPlaceholder")}
                        placeholderTextColor={colors.foregroundMuted}
                        accessibilityLabel={t(
                          "popover.commentAccessibilityLabel",
                        )}
                        style={styles.input}
                      />
                      <View style={styles.editActions}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("popover.cancel")}
                          disabled={isBusy}
                          onPress={cancelEdit}
                          style={({ pressed }) => [
                            styles.inlineActionButton,
                            {
                              backgroundColor: colors.surface2,
                              borderWidth: 1,
                              borderColor: colors.border,
                              opacity: isBusy ? 0.5 : pressed ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Text style={styles.secondaryButtonText}>
                            {t("popover.cancel")}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("popover.save")}
                          disabled={isBusy}
                          onPress={() => {
                            void handleSaveEdit(item.id);
                          }}
                          style={({ pressed }) => [
                            styles.inlineActionButton,
                            {
                              backgroundColor: colors.accent,
                              opacity: isBusy ? 0.5 : pressed ? 0.75 : 1,
                            },
                          ]}
                        >
                          <Text style={styles.primaryButtonText}>
                            {t("popover.save")}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : trimmedComment.length > 0 ? (
                    <Text style={styles.commentText}>{item.comment}</Text>
                  ) : (
                    <Text style={styles.quoteOnlyText}>
                      {t("popover.quoteOnly")}
                    </Text>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>

        {annotations.length > 0 ? (
          <View style={styles.footer}>
            <View style={styles.footerRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("popover.sendNow")}
                disabled={isBusy}
                onPress={() => {
                  void handleSendNow();
                }}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { opacity: isBusy ? 0.55 : pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={styles.primaryButtonText}>
                  {t("popover.sendNow")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("popover.insertAsText")}
                disabled={isBusy}
                onPress={() => {
                  void handleInsertAsText();
                }}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { opacity: isBusy ? 0.55 : pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={styles.secondaryButtonText}>
                  {t("popover.insertAsText")}
                </Text>
              </Pressable>
            </View>
            <View style={styles.clearRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("popover.clearAll")}
                disabled={isBusy}
                onPress={() => {
                  void handleClearAll();
                }}
                style={({ pressed }) => [
                  styles.clearButton,
                  { opacity: isBusy ? 0.55 : pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={styles.dangerText}>{t("popover.clearAll")}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    );
  }

  function AnnotationsPill({
    agentId,
    openPopover,
  }: PluginComposerPillItemProps) {
    const { t } = useTranslation(messages);
    const composers = useComposers({ agentId });
    const composer = composers[0] ?? null;

    const annotations = useSyncExternalStore(store.subscribe, () =>
      store.getByAgent(agentId),
    );
    const isLoaded = store.isLoaded(agentId);

    useEffect(() => {
      if (isLoaded) {
        return;
      }
      let cancelled = false;
      void store
        .loadAgent(agentId)
        .then(() => {
          if (!cancelled) {
            composerSync.syncAgent(agentId);
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            console.error(
              "[chat-annotations] failed to load agent annotations:",
              error,
            );
          }
        });
      return () => {
        cancelled = true;
      };
    }, [agentId, isLoaded]);

    useEffect(() => {
      if (!composer) {
        return;
      }
      composerSync.reconcile(agentId, composer);
    }, [agentId, composer]);

    if (annotations.length === 0) {
      return null;
    }

    return (
      <ComposerPill
        icon="MessageSquareQuote"
        label={t("pill.label", { count: annotations.length })}
        title={t("pill.title")}
        onPress={() => openPopover(AnnotationsPopover)}
      />
    );
  }

  return {
    AnnotationsPill,
    AnnotationsPopover,
  };
}
