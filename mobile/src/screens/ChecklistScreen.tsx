import { Check, CheckSquare, Pencil, Plus, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { ChecklistItem } from '../api/types';
import { realtime } from '../api/ws';
import {
  EditorialButton,
  EditorialCard,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';

export function ChecklistScreen() {
  const { colors } = useTheme();
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadItems = useCallback(async () => {
    try {
      const list = await api.listChecklist();
      setItems(list);
      setOfflineMode(false);
      setError(null);
      await setCached('checklist', list);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<ChecklistItem[]>('checklist');
        if (cached) {
          setItems(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar a lista.');
    }
  }, []);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'checklist.updated') {
        void loadItems();
      }
    });
  }, [loadItems]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadItems();
    setRefreshing(false);
  };

  const handleAdd = async () => {
    if (!draft.trim()) return;
    setError(null);
    try {
      await api.createChecklistItem(draft.trim());
      setDraft('');
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao adicionar item.');
    }
  };

  const handleToggle = async (item: ChecklistItem) => {
    setError(null);
    try {
      await api.updateChecklistItem(item.id, { is_done: !item.is_done });
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar item.');
    }
  };

  const handleSaveEdit = async (itemId: string) => {
    if (!editDraft.trim()) return;
    setError(null);
    try {
      await api.updateChecklistItem(itemId, { text: editDraft.trim() });
      setEditingId(null);
      setEditDraft('');
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao editar item.');
    }
  };

  const handleDelete = async (itemId: string) => {
    setError(null);
    try {
      await api.deleteChecklistItem(itemId);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover item.');
    }
  };

  const handleClearCompleted = async () => {
    setError(null);
    try {
      await api.clearCompletedChecklist();
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao limpar concluídos.');
    }
  };

  const pending = useMemo(() => items.filter((i) => !i.is_done), [items]);
  const completed = useMemo(() => items.filter((i) => i.is_done), [items]);

  const renderRow = (item: ChecklistItem) => (
    <View key={item.id} style={[styles.itemRow, { borderBottomColor: colors.border }]}>
      <Pressable
        onPress={() => void handleToggle(item)}
        style={[
          styles.checkbox,
          {
            borderColor: item.is_done ? colors.textMuted : colors.borderStrong,
            backgroundColor: item.is_done ? colors.surfaceMuted : 'transparent',
          },
        ]}
      >
        {item.is_done ? (
          <Check size={12} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
        ) : null}
      </Pressable>

      {editingId === item.id ? (
        <View style={styles.editRow}>
          <TextInput
            value={editDraft}
            onChangeText={setEditDraft}
            onSubmitEditing={() => void handleSaveEdit(item.id)}
            style={[
              TYPOGRAPHY.bodyUi,
              styles.inlineInput,
              {
                borderColor: colors.borderStrong,
                color: colors.textPrimary,
                backgroundColor: colors.bg,
              },
            ]}
          />
          <EditorialButton label="Salvar" onPress={() => void handleSaveEdit(item.id)} />
          <EditorialButton
            label="Cancelar"
            variant="ghost"
            onPress={() => setEditingId(null)}
          />
        </View>
      ) : (
        <>
          <Pressable onPress={() => void handleToggle(item)} style={{ flex: 1 }}>
            <Text
              style={[
                TYPOGRAPHY.bodyEditorial,
                {
                  color: item.is_done ? colors.textMuted : colors.textPrimary,
                  textDecorationLine: item.is_done ? 'line-through' : 'none',
                },
              ]}
            >
              {item.text}
            </Text>
          </Pressable>
          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                setEditingId(item.id);
                setEditDraft(item.text);
              }}
              style={styles.iconBtn}
            >
              <Pencil size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
            <Pressable onPress={() => void handleDelete(item.id)} style={styles.iconBtn}>
              <Trash2 size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginBottom: SPACING.lg }]}>
        Lista
      </Text>

      {offlineMode ? (
        <View style={[styles.offlineBar, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
            Modo offline — exibindo dados salvos
          </Text>
        </View>
      ) : null}

      <ErrorBanner message={error} />

      <EditorialCard style={{ marginBottom: SPACING.lg }}>
        <View style={styles.addRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void handleAdd()}
            placeholder="Adicionar item..."
            placeholderTextColor={colors.textMuted}
            style={[
              TYPOGRAPHY.bodyUi,
              styles.addInput,
              {
                borderColor: colors.border,
                backgroundColor: colors.bg,
                color: colors.textPrimary,
              },
            ]}
          />
          <EditorialButton
            label="Adicionar"
            icon={<Plus size={15} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => void handleAdd()}
          />
        </View>
      </EditorialCard>

      {items.length === 0 ? (
        <EmptyState
          icon={<CheckSquare size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Lista vazia."
        />
      ) : (
        <EditorialCard>
          {pending.length === 0 ? (
            <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, paddingVertical: 8 }]}>
              Tudo concluído por aqui.
            </Text>
          ) : (
            pending.map(renderRow)
          )}

          {completed.length > 0 ? (
            <View style={{ marginTop: SPACING.md }}>
              <View style={styles.completedHeader}>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  CONCLUÍDOS ({completed.length})
                </Text>
                <Pressable onPress={() => void handleClearCompleted()}>
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
                    LIMPAR CONCLUÍDOS
                  </Text>
                </Pressable>
              </View>
              <HairlineDivider style={{ marginBottom: 4 }} />
              {completed.map(renderRow)}
            </View>
          ) : null}
        </EditorialCard>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH + SPACING.screen * 2,
    alignSelf: 'center',
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxxl,
  },
  offlineBar: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    marginBottom: SPACING.md,
  },
  addRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    alignItems: 'center',
  },
  addInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: 6,
  },
  iconBtn: {
    padding: 4,
  },
  editRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  inlineInput: {
    flex: 1,
    minWidth: 140,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  completedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
});
