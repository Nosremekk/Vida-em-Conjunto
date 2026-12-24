import { Check, CheckSquare, Pencil, Plus, Trash2, X } from 'lucide-react-native';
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

interface ChecklistListRecord {
  id: string;
  name: string;
  color: string;
  position: number;
  pending_count: number;
  total_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface ChecklistItemRecord extends ChecklistItem {
  list_id?: string | null;
}

const LIST_COLORS = [
  { hex: '#B85D43', label: 'Terracota' },
  { hex: '#4A6B82', label: 'Ardósia' },
  { hex: '#C28E36', label: 'Âmbar' },
  { hex: '#3D6B4F', label: 'Musgo' },
  { hex: '#6B665E', label: 'Grafite' },
] as const;

const DEFAULT_LIST_COLOR = LIST_COLORS[0].hex;
const CACHE_KEY_LISTS = 'checklist_lists';
const CACHE_KEY_ITEMS = 'checklist';

function getColorLabel(hex: string): string {
  const match = LIST_COLORS.find((c) => c.hex.toUpperCase() === hex.toUpperCase());
  return match ? match.label : 'Terracota';
}

export function ChecklistScreen() {
  const { colors } = useTheme();
  const [lists, setLists] = useState<ChecklistListRecord[]>([]);
  const [items, setItems] = useState<ChecklistItemRecord[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editListId, setEditListId] = useState<string | null>(null);

  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [newListColor, setNewListColor] = useState<string>(DEFAULT_LIST_COLOR);

  const [editingList, setEditingList] = useState(false);
  const [editListName, setEditListName] = useState('');
  const [editListColor, setEditListColor] = useState<string>(DEFAULT_LIST_COLOR);

  const [confirmingDeleteList, setConfirmingDeleteList] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingList, setSavingList] = useState(false);

  const loadData = useCallback(async (preferredListId?: string | null) => {
    try {
      const [fetchedLists, fetchedItems] = await Promise.all([
        api.request<ChecklistListRecord[]>('/api/v1/checklist/lists'),
        api.request<ChecklistItemRecord[]>('/api/v1/checklist'),
      ]);
      setLists(fetchedLists);
      setItems(fetchedItems);
      setActiveListId((prev) => {
        const candidate = preferredListId !== undefined ? preferredListId : prev;
        if (candidate && fetchedLists.some((l) => l.id === candidate)) {
          return candidate;
        }
        return fetchedLists[0]?.id ?? null;
      });
      setOfflineMode(false);
      setError(null);
      await Promise.all([
        setCached(CACHE_KEY_LISTS, fetchedLists),
        setCached(CACHE_KEY_ITEMS, fetchedItems),
      ]);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const [cachedLists, cachedItems] = await Promise.all([
          getCached<ChecklistListRecord[]>(CACHE_KEY_LISTS),
          getCached<ChecklistItemRecord[]>(CACHE_KEY_ITEMS),
        ]);
        if (cachedLists || cachedItems) {
          const safeLists = cachedLists ?? [];
          setLists(safeLists);
          setItems(cachedItems ?? []);
          setActiveListId((prev) => {
            if (prev && safeLists.some((l) => l.id === prev)) return prev;
            return safeLists[0]?.id ?? null;
          });
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar as listas.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'checklist.updated') {
        void loadData();
      }
    });
  }, [loadData]);

  const activeList = useMemo(
    () => lists.find((l) => l.id === activeListId) ?? lists[0] ?? null,
    [lists, activeListId],
  );

  const activeColor = activeList?.color || colors.accent;

  const pendingCountByList = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      if (!item.is_done && item.list_id) {
        counts[item.list_id] = (counts[item.list_id] ?? 0) + 1;
      }
    }
    return counts;
  }, [items]);

  const activeItems = useMemo(() => {
    if (!activeList) return items;
    return items.filter((item) => {
      if (!item.list_id) {
        return lists[0]?.id === activeList.id;
      }
      return item.list_id === activeList.id;
    });
  }, [items, activeList, lists]);

  const pending = useMemo(() => activeItems.filter((i) => !i.is_done), [activeItems]);
  const completed = useMemo(() => activeItems.filter((i) => i.is_done), [activeItems]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const handleSelectList = (listId: string) => {
    setActiveListId(listId);
    setEditingId(null);
    setEditingList(false);
    setConfirmingDeleteList(false);
    setError(null);
  };

  const handleOpenCreateList = () => {
    setCreatingList(true);
    setEditingList(false);
    setConfirmingDeleteList(false);
    setNewListName('');
    setNewListColor(DEFAULT_LIST_COLOR);
    setError(null);
  };

  const handleCreateList = async () => {
    const name = newListName.trim();
    if (!name || savingList) return;
    setSavingList(true);
    setError(null);
    try {
      const created = await api.request<ChecklistListRecord>('/api/v1/checklist/lists', {
        method: 'POST',
        body: JSON.stringify({ name, color: newListColor }),
      });
      setCreatingList(false);
      setNewListName('');
      await loadData(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar lista.');
    } finally {
      setSavingList(false);
    }
  };

  const handleOpenEditList = () => {
    if (!activeList) return;
    setEditingList(true);
    setCreatingList(false);
    setConfirmingDeleteList(false);
    setEditListName(activeList.name);
    setEditListColor(activeList.color);
    setError(null);
  };

  const handleSaveList = async () => {
    if (!activeList || savingList) return;
    const name = editListName.trim();
    if (!name) return;
    setSavingList(true);
    setError(null);
    try {
      await api.request<ChecklistListRecord>(`/api/v1/checklist/lists/${activeList.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name, color: editListColor }),
      });
      setEditingList(false);
      await loadData(activeList.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar lista.');
    } finally {
      setSavingList(false);
    }
  };

  const handleDeleteList = async () => {
    if (!activeList || lists.length <= 1 || savingList) return;
    setSavingList(true);
    setError(null);
    try {
      const deletedId = activeList.id;
      const fallback = lists.find((l) => l.id !== deletedId)?.id ?? null;
      await api.request<void>(`/api/v1/checklist/lists/${deletedId}`, {
        method: 'DELETE',
      });
      setConfirmingDeleteList(false);
      setEditingList(false);
      await loadData(fallback);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover lista.');
    } finally {
      setSavingList(false);
    }
  };

  const handleAdd = async () => {
    const text = draft.trim();
    if (!text) return;
    setError(null);
    try {
      const payload: { text: string; list_id?: string } = { text };
      if (activeList) {
        payload.list_id = activeList.id;
      }
      await api.request<ChecklistItemRecord>('/api/v1/checklist', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setDraft('');
      await loadData(activeList?.id ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao adicionar item.');
    }
  };

  const handleToggle = async (item: ChecklistItemRecord) => {
    setError(null);
    try {
      await api.request<ChecklistItemRecord>(`/api/v1/checklist/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_done: !item.is_done }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar item.');
    }
  };

  const handleStartEditItem = (item: ChecklistItemRecord) => {
    setEditingId(item.id);
    setEditDraft(item.text);
    setEditListId(item.list_id ?? activeList?.id ?? null);
  };

  const handleSaveEdit = async (item: ChecklistItemRecord) => {
    const text = editDraft.trim();
    if (!text) return;
    setError(null);
    try {
      const payload: { text: string; list_id?: string } = { text };
      if (editListId && editListId !== item.list_id) {
        payload.list_id = editListId;
      }
      await api.request<ChecklistItemRecord>(`/api/v1/checklist/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditingId(null);
      setEditDraft('');
      setEditListId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao editar item.');
    }
  };

  const handleDelete = async (itemId: string) => {
    setError(null);
    try {
      await api.deleteChecklistItem(itemId);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover item.');
    }
  };

  const handleClearCompleted = async () => {
    setError(null);
    try {
      const query = activeList ? `?list_id=${encodeURIComponent(activeList.id)}` : '';
      await api.request<void>(`/api/v1/checklist/completed${query}`, {
        method: 'DELETE',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao limpar concluídos.');
    }
  };

  const renderColorPicker = (selectedHex: string, onSelect: (hex: string) => void) => (
    <View style={styles.colorRow}>
      <View style={styles.swatchGroup}>
        {LIST_COLORS.map((swatch) => {
          const isSelected = swatch.hex.toUpperCase() === selectedHex.toUpperCase();
          return (
            <Pressable
              key={swatch.hex}
              onPress={() => onSelect(swatch.hex)}
              accessibilityRole="button"
              accessibilityLabel={`Cor ${swatch.label}`}
              style={[
                styles.swatchOuter,
                {
                  borderColor: isSelected ? colors.textPrimary : 'transparent',
                },
              ]}
            >
              <View style={[styles.swatchInner, { backgroundColor: swatch.hex }]}>
                {isSelected ? (
                  <Check size={12} color={colors.onAccent} strokeWidth={2} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
        {getColorLabel(selectedHex)}
      </Text>
    </View>
  );

  const renderRow = (item: ChecklistItemRecord) => (
    <View key={item.id} style={[styles.itemRow, { borderBottomColor: colors.border }]}>
      <Pressable
        onPress={() => void handleToggle(item)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.is_done }}
        style={[
          styles.checkbox,
          {
            borderColor: item.is_done ? colors.textMuted : activeColor,
            backgroundColor: item.is_done ? colors.surfaceMuted : 'transparent',
          },
        ]}
      >
        {item.is_done ? (
          <Check size={12} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
        ) : null}
      </Pressable>

      {editingId === item.id ? (
        <View style={styles.editBlock}>
          <TextInput
            value={editDraft}
            onChangeText={setEditDraft}
            onSubmitEditing={() => void handleSaveEdit(item)}
            autoFocus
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
          {lists.length >= 2 ? (
            <View style={styles.moveSection}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                MOVER PARA
              </Text>
              <View style={styles.moveChips}>
                {lists.map((target) => {
                  const isTarget = editListId === target.id;
                  return (
                    <Pressable
                      key={target.id}
                      onPress={() => setEditListId(target.id)}
                      style={[
                        styles.moveChip,
                        {
                          borderColor: isTarget ? target.color : colors.border,
                          backgroundColor: isTarget ? colors.surface : colors.surfaceMuted,
                        },
                      ]}
                    >
                      <View style={[styles.listDotSmall, { backgroundColor: target.color }]} />
                      <Text
                        style={[
                          TYPOGRAPHY.monoSmall,
                          { color: isTarget ? colors.textPrimary : colors.textSecondary },
                        ]}
                      >
                        {target.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          <View style={styles.editButtons}>
            <EditorialButton label="Salvar" onPress={() => void handleSaveEdit(item)} />
            <EditorialButton
              label="Cancelar"
              variant="ghost"
              onPress={() => {
                setEditingId(null);
                setEditListId(null);
              }}
            />
          </View>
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
              onPress={() => handleStartEditItem(item)}
              accessibilityRole="button"
              accessibilityLabel="Editar item"
              style={styles.iconBtn}
            >
              <Pencil size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
            <Pressable
              onPress={() => void handleDelete(item.id)}
              accessibilityRole="button"
              accessibilityLabel="Remover item"
              style={styles.iconBtn}
            >
              <Trash2 size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );

  const canDeleteActiveList = lists.length > 1;
  const activePendingCount = pending.length;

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
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginBottom: SPACING.md }]}>
        Lista
      </Text>

      {offlineMode ? (
        <View
          style={[
            styles.offlineBar,
            { borderColor: colors.border, backgroundColor: colors.surfaceMuted },
          ]}
        >
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
            Modo offline — exibindo dados salvos
          </Text>
        </View>
      ) : null}

      <ErrorBanner message={error} />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.listsBarScroll}
        contentContainerStyle={styles.listsBarContent}
      >
        {lists.map((list) => {
          const isActive = activeList?.id === list.id;
          const count =
            pendingCountByList[list.id] !== undefined
              ? pendingCountByList[list.id]
              : list.pending_count;
          return (
            <Pressable
              key={list.id}
              onPress={() => handleSelectList(list.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              style={[
                styles.listChip,
                {
                  backgroundColor: isActive ? colors.surface : colors.surfaceMuted,
                  borderColor: isActive ? list.color : colors.border,
                },
              ]}
            >
              <View style={[styles.listDot, { backgroundColor: list.color }]} />
              <Text
                numberOfLines={1}
                style={[
                  TYPOGRAPHY.label,
                  styles.listChipName,
                  { color: isActive ? colors.textPrimary : colors.textSecondary },
                ]}
              >
                {list.name.toUpperCase()}
              </Text>
              <Text
                style={[
                  TYPOGRAPHY.monoSmall,
                  { color: isActive ? list.color : colors.textMuted },
                ]}
              >
                {count}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          onPress={handleOpenCreateList}
          accessibilityRole="button"
          accessibilityLabel="Criar nova lista"
          style={[
            styles.newListChip,
            {
              borderColor: creatingList ? colors.accent : colors.borderStrong,
              backgroundColor: creatingList ? colors.accentSoft : 'transparent',
            },
          ]}
        >
          <Plus
            size={13}
            color={creatingList ? colors.accent : colors.textSecondary}
            strokeWidth={ICON_STROKE_WIDTH}
          />
          <Text
            style={[
              TYPOGRAPHY.label,
              styles.newListChipText,
              { color: creatingList ? colors.accent : colors.textSecondary },
            ]}
          >
            Nova lista
          </Text>
        </Pressable>
      </ScrollView>

      {creatingList ? (
        <EditorialCard style={{ marginBottom: SPACING.md }}>
          <View style={styles.panelHeader}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>NOVA LISTA</Text>
            <Pressable
              onPress={() => setCreatingList(false)}
              accessibilityRole="button"
              accessibilityLabel="Fechar criação de lista"
              style={styles.iconBtn}
            >
              <X size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
          <TextInput
            value={newListName}
            onChangeText={setNewListName}
            onSubmitEditing={() => void handleCreateList()}
            placeholder="Nome da lista"
            placeholderTextColor={colors.textMuted}
            maxLength={60}
            autoFocus
            style={[
              TYPOGRAPHY.bodyUi,
              styles.panelInput,
              {
                borderColor: colors.borderStrong,
                backgroundColor: colors.bg,
                color: colors.textPrimary,
              },
            ]}
          />
          {renderColorPicker(newListColor, setNewListColor)}
          <View style={styles.panelActions}>
            <EditorialButton
              label={savingList ? 'Criando...' : 'Criar lista'}
              disabled={!newListName.trim() || savingList}
              onPress={() => void handleCreateList()}
            />
            <EditorialButton
              label="Cancelar"
              variant="ghost"
              onPress={() => setCreatingList(false)}
            />
          </View>
        </EditorialCard>
      ) : null}

      {activeList ? (
        <View style={styles.activeListHeader}>
          <View style={styles.activeListTitleRow}>
            <View style={[styles.activeListDot, { backgroundColor: activeColor }]} />
            <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
              {activeList.name}
            </Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              {activePendingCount === 1
                ? '1 pendente'
                : `${activePendingCount} pendentes`}
            </Text>
          </View>
          <View style={styles.actions}>
            <Pressable
              onPress={handleOpenEditList}
              accessibilityRole="button"
              accessibilityLabel="Editar lista ativa"
              style={styles.iconBtn}
            >
              <Pencil size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
            <Pressable
              onPress={() => {
                if (!canDeleteActiveList) return;
                setConfirmingDeleteList((prev) => !prev);
                setEditingList(false);
                setCreatingList(false);
              }}
              disabled={!canDeleteActiveList}
              accessibilityRole="button"
              accessibilityLabel="Apagar lista ativa"
              accessibilityState={{ disabled: !canDeleteActiveList }}
              style={[styles.iconBtn, !canDeleteActiveList && { opacity: 0.32 }]}
            >
              <Trash2 size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {editingList && activeList ? (
        <EditorialCard style={{ marginBottom: SPACING.md }}>
          <View style={styles.panelHeader}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>EDITAR LISTA</Text>
            <Pressable
              onPress={() => setEditingList(false)}
              accessibilityRole="button"
              accessibilityLabel="Fechar edição de lista"
              style={styles.iconBtn}
            >
              <X size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
          <TextInput
            value={editListName}
            onChangeText={setEditListName}
            onSubmitEditing={() => void handleSaveList()}
            placeholder="Nome da lista"
            placeholderTextColor={colors.textMuted}
            maxLength={60}
            autoFocus
            style={[
              TYPOGRAPHY.bodyUi,
              styles.panelInput,
              {
                borderColor: colors.borderStrong,
                backgroundColor: colors.bg,
                color: colors.textPrimary,
              },
            ]}
          />
          {renderColorPicker(editListColor, setEditListColor)}
          <View style={styles.panelActions}>
            <EditorialButton
              label={savingList ? 'Salvando...' : 'Salvar'}
              disabled={!editListName.trim() || savingList}
              onPress={() => void handleSaveList()}
            />
            <EditorialButton
              label="Cancelar"
              variant="ghost"
              onPress={() => setEditingList(false)}
            />
          </View>
        </EditorialCard>
      ) : null}

      {confirmingDeleteList && activeList ? (
        <View
          style={[
            styles.confirmDeleteBar,
            {
              borderColor: colors.danger,
              backgroundColor: colors.accentSoft,
            },
          ]}
        >
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.danger, flex: 1 }]}>
            {activeItems.length === 0
              ? `Remover a lista "${activeList.name}"?`
              : activeItems.length === 1
                ? `Remover "${activeList.name}" e seu item?`
                : `Remover "${activeList.name}" e seus ${activeItems.length} itens?`}
          </Text>
          <View style={styles.confirmActions}>
            <EditorialButton
              label={savingList ? 'Removendo...' : 'Apagar'}
              variant="danger"
              disabled={savingList}
              onPress={() => void handleDeleteList()}
            />
            <EditorialButton
              label="Cancelar"
              variant="ghost"
              onPress={() => setConfirmingDeleteList(false)}
            />
          </View>
        </View>
      ) : null}

      <EditorialCard
        style={{
          marginBottom: SPACING.lg,
          borderLeftWidth: 2,
          borderLeftColor: activeColor,
        }}
      >
        <View style={styles.addRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => void handleAdd()}
            placeholder={activeList ? `Adicionar em ${activeList.name}...` : 'Adicionar item...'}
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

      {activeItems.length === 0 ? (
        <EmptyState
          icon={<CheckSquare size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title={activeList ? `${activeList.name} está vazia.` : 'Lista vazia.'}
          subtitle="Adicione o primeiro item acima."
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
  listsBarScroll: {
    marginBottom: SPACING.md,
    flexGrow: 0,
  },
  listsBarContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  listChip: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
  },
  listDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  listDotSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  listChipName: {
    fontSize: 11,
    letterSpacing: 0.6,
  },
  newListChip: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
  },
  newListChipText: {
    fontSize: 11,
    letterSpacing: 0.4,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  panelInput: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
    marginBottom: SPACING.md,
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  swatchGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  swatchOuter: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchInner: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panelActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  activeListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
    paddingHorizontal: 2,
  },
  activeListTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flex: 1,
    flexWrap: 'wrap',
  },
  activeListDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  confirmDeleteBar: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  confirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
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
    alignItems: 'flex-start',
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
    marginTop: 3,
  },
  actions: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  iconBtn: {
    padding: 4,
  },
  editBlock: {
    flex: 1,
    gap: SPACING.sm,
  },
  inlineInput: {
    width: '100%',
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  moveSection: {
    gap: 6,
  },
  moveChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  moveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  editButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  completedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
});
