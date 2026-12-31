import { BookOpen, FolderPlus, Pencil, Plus, Shuffle, Star, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Collection, CollectionItem, CollectionKind, ItemStatus, UserPublic } from '../api/types';
import { AuthImage } from '../components/AuthImage';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  OfflineBanner,
  TagBadge,
} from '../components/EditorialPrimitives';
import { TagSelector } from '../components/TagSelector';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatRating } from '../utils/format';

const STATUS_LABELS: Record<ItemStatus, string> = {
  planejado: 'Planejado',
  em_andamento: 'Em andamento',
  concluido: 'Concluído',
};

const COLLECTION_KIND_LABELS: Record<CollectionKind, string> = {
  custom: 'Livre',
  movie: 'Filme',
  series: 'Série',
  book: 'Livro',
  album: 'Álbum',
  music: 'Música',
  place: 'Lugar',
  joke: 'Piada',
  quote: 'Citação',
};

export function CollectionsScreen({ currentUser }: { currentUser: UserPublic }) {
  const { colors } = useTheme();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [partner, setPartner] = useState<UserPublic | null>(null);
  const [selectedCollectionId, setSelectedCollectionId] = useState<
    string | 'planner' | 'favorites'
  >('planner');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [tagsByItem, setTagsByItem] = useState<Record<string, string[]>>({});
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [showNewCol, setShowNewCol] = useState(false);
  const [colName, setColName] = useState('');
  const [colKind, setColKind] = useState<CollectionKind>('custom');
  const [confirmDeleteCol, setConfirmDeleteCol] = useState(false);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);

  const [showNewItem, setShowNewItem] = useState(false);
  const [itemTitle, setItemTitle] = useState('');
  const [itemSubtitle, setItemSubtitle] = useState('');
  const [itemStatus, setItemStatus] = useState<ItemStatus>('planejado');

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemTitle, setEditItemTitle] = useState('');
  const [editItemSubtitle, setEditItemSubtitle] = useState('');
  const [myRating, setMyRating] = useState('');
  const [myReview, setMyReview] = useState('');
  const [pickedItem, setPickedItem] = useState<CollectionItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);

  const loadCollections = useCallback(async () => {
    try {
      const [list, meRes] = await Promise.all([api.listCollections(), api.getMe()]);
      setCollections(list);
      setPartner(meRes.partner);
      setOfflineMode(false);
      await setCached('collections_list', list);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<Collection[]>('collections_list');
        if (cached) {
          setCollections(cached);
          setOfflineMode(true);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar coleções.');
    }
  }, []);

  const loadItems = useCallback(async () => {
    const cacheKey = `collection_items_${selectedCollectionId}_${onlyFavorites ? 'fav' : 'all'}`;
    try {
      let loadedItems: CollectionItem[] = [];
      if (selectedCollectionId === 'favorites') {
        const res = await api.listFavoriteItems(100);
        loadedItems = res.items;
        setItems(loadedItems);
        setOfflineMode(false);
        setError(null);
        await setCached(cacheKey, loadedItems.slice(0, 25));
      } else if (selectedCollectionId === 'planner') {
        const res = await api.listPlanner();
        const filtered = onlyFavorites ? res.items.filter((i) => i.is_favorite) : res.items;
        loadedItems = filtered;
        setItems(loadedItems);
        setOfflineMode(false);
        setError(null);
        await setCached(cacheKey, loadedItems.slice(0, 25));
      } else {
        const res = await api.listCollectionItems(selectedCollectionId, {
          favorite: onlyFavorites || undefined,
        });
        loadedItems = res.items;
        setItems(loadedItems);
        setOfflineMode(false);
        setError(null);
        await setCached(cacheKey, loadedItems.slice(0, 25));
      }
      const itemIds = loadedItems.map((i) => i.id);
      const [tagsBatchRes, allTagsRes] = await Promise.allSettled([
        itemIds.length > 0
          ? api.getTagsByEntities('item', itemIds)
          : Promise.resolve({} as Record<string, string[]>),
        api.listTags(),
      ]);
      if (tagsBatchRes.status === 'fulfilled') {
        setTagsByItem(tagsBatchRes.value);
      }
      if (allTagsRes.status === 'fulfilled') {
        setAvailableTags(allTagsRes.value.map((t) => t.tag));
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<CollectionItem[]>(cacheKey);
        if (cached) {
          setItems(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar fichas.');
    }
  }, [selectedCollectionId, onlyFavorites]);

  const handleToggleFavorite = async (item: CollectionItem) => {
    setError(null);
    try {
      const updated = await api.updateItem(item.id, { is_favorite: !item.is_favorite });
      setItems((prev) =>
        selectedCollectionId === 'favorites' || onlyFavorites
          ? prev.filter((i) => (i.id === item.id ? updated.is_favorite : true)).map((i) => (i.id === item.id ? updated : i))
          : prev.map((i) => (i.id === item.id ? updated : i)),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar favorito.');
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadCollections(), loadItems()]);
    setRefreshing(false);
  };

  useEffect(() => {
    void loadCollections();
  }, [loadCollections]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const handleCreateCollection = async () => {
    if (!colName.trim()) return;
    setError(null);
    try {
      const created = await api.createCollection({ name: colName.trim(), kind: colKind });
      setColName('');
      setShowNewCol(false);
      await loadCollections();
      setSelectedCollectionId(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar coleção.');
    }
  };

  const handleDeleteCollection = async () => {
    if (selectedCollectionId === 'planner' || selectedCollectionId === 'favorites') return;
    setError(null);
    try {
      await api.deleteCollection(selectedCollectionId);
      setConfirmDeleteCol(false);
      setShowNewItem(false);
      setSelectedCollectionId('planner');
      await loadCollections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao apagar coleção.');
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    setError(null);
    try {
      await api.deleteItem(itemId);
      setConfirmDeleteItemId(null);
      if (editingItemId === itemId) setEditingItemId(null);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao apagar item.');
    }
  };

  const handleCreateItem = async () => {
    if (selectedCollectionId === 'planner' || !itemTitle.trim()) return;
    setError(null);
    try {
      await api.createItem(selectedCollectionId, {
        title: itemTitle.trim(),
        subtitle: itemSubtitle.trim() || null,
        status: itemStatus,
      });
      setItemTitle('');
      setItemSubtitle('');
      setShowNewItem(false);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao adicionar ficha.');
    }
  };

  const startRating = (item: CollectionItem) => {
    setEditingItemId(item.id);
    setEditItemTitle(item.title);
    setEditItemSubtitle(item.subtitle ?? '');
    const currentRating = currentUser.role === 'partner_a' ? item.rating_a : item.rating_b;
    const currentReview = currentUser.role === 'partner_a' ? item.review_a : item.review_b;
    setMyRating(currentRating !== null ? String(currentRating) : '');
    setMyReview(currentReview ?? '');
  };

  const handleSaveRating = async (itemId: string) => {
    setError(null);
    const parsed = myRating.trim() === '' ? null : Number(myRating.replace(',', '.'));
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 0 || parsed > 10)) {
      setError('A nota deve ser um número entre 0 e 10.');
      return;
    }
    try {
      const basePatch: Record<string, unknown> = {
        title: editItemTitle.trim() || undefined,
        subtitle: editItemSubtitle.trim() || null,
      };
      const patch =
        currentUser.role === 'partner_a'
          ? { ...basePatch, rating_a: parsed, review_a: myReview.trim() || null }
          : { ...basePatch, rating_b: parsed, review_b: myReview.trim() || null };
      await api.updateItem(itemId, patch);
      setEditingItemId(null);
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar avaliação.');
    }
  };

  const handleCycleStatus = async (item: CollectionItem) => {
    const next: ItemStatus =
      item.status === 'planejado'
        ? 'em_andamento'
        : item.status === 'em_andamento'
          ? 'concluido'
          : 'planejado';
    try {
      await api.updateItem(item.id, {
        status: next,
        consumed_at: next === 'concluido' ? new Date().toISOString().slice(0, 10) : null,
      });
      await loadItems();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alterar status.');
    }
  };

  const handleShuffle = () => {
    const candidates = items.filter((i) => i.status === 'planejado');
    if (candidates.length === 0) {
      setError('Não há itens com status Planejado nesta visão para sortear.');
      setPickedItem(null);
      return;
    }
    setError(null);
    const pool =
      candidates.length > 1 && pickedItem
        ? candidates.filter((c) => c.id !== pickedItem.id)
        : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setPickedItem(chosen ?? candidates[0]);
  };

  const partnerAName =
    (currentUser.role === 'partner_a' ? currentUser.display_name : partner?.display_name) ?? '';
  const partnerBName =
    (currentUser.role === 'partner_b' ? currentUser.display_name : partner?.display_name) ?? '';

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
      <View style={styles.rowBetween}>
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Estante</Text>
        <View style={[styles.row, { gap: SPACING.sm }]}>
          <EditorialButton
            label="Sortear"
            variant="secondary"
            icon={<Shuffle size={16} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={handleShuffle}
          />
          <EditorialButton
            label="Nova coleção"
            variant="secondary"
            icon={<FolderPlus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => setShowNewCol((v) => !v)}
          />
        </View>
      </View>

      <View style={{ marginTop: SPACING.sm }}>
        <OfflineBanner visible={offlineMode} />
        <ErrorBanner message={error} />
      </View>

      {pickedItem ? (
        <EditorialCard accentBorder style={{ marginTop: SPACING.md }}>
          <View style={styles.rowBetween}>
            <TagBadge label="Sugestão sorteada" tone="accent" />
            {pickedItem.collection_name ? (
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                {pickedItem.collection_name.toUpperCase()}
              </Text>
            ) : null}
          </View>
          <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: SPACING.sm }]}>
            {pickedItem.title}
          </Text>
          {pickedItem.subtitle ? (
            <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}>
              {pickedItem.subtitle}
            </Text>
          ) : null}
          <View style={[styles.row, { gap: SPACING.sm, marginTop: SPACING.md }]}>
            <EditorialButton label="Sortear outro" variant="secondary" onPress={handleShuffle} />
            <EditorialButton
              label="Iniciar agora"
              onPress={() => {
                void handleCycleStatus(pickedItem);
                setPickedItem(null);
              }}
            />
            <EditorialButton
              label="Fechar"
              variant="ghost"
              onPress={() => setPickedItem(null)}
            />
          </View>
        </EditorialCard>
      ) : null}

      {showNewCol ? (
        <EditorialCard style={{ marginTop: SPACING.md }}>
          <EditorialInput
            label="Nome da coleção"
            value={colName}
            onChangeText={setColName}
            placeholder=""
          />
          <View style={[styles.row, { gap: SPACING.xs, marginBottom: SPACING.md }]}>
            {(['custom', 'movie', 'book', 'album', 'place', 'joke', 'quote'] as CollectionKind[]).map(
              (k) => (
                <Pressable
                  key={k}
                  onPress={() => setColKind(k)}
                  style={[
                    styles.pill,
                    {
                      borderColor: colKind === k ? colors.accent : colors.border,
                      backgroundColor: colKind === k ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                    {COLLECTION_KIND_LABELS[k].toUpperCase()}
                  </Text>
                </Pressable>
              ),
            )}
          </View>
          <EditorialButton label="Criar coleção" onPress={() => void handleCreateCollection()} />
        </EditorialCard>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginVertical: SPACING.lg }}
        contentContainerStyle={{ gap: SPACING.sm }}
      >
        <Pressable
          onPress={() => {
            setSelectedCollectionId('planner');
            setOnlyFavorites(false);
          }}
          style={[
            styles.colTab,
            {
              borderColor:
                selectedCollectionId === 'planner' ? colors.accent : colors.border,
              backgroundColor:
                selectedCollectionId === 'planner' ? colors.accentSoft : colors.surface,
            },
          ]}
        >
          <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>PLANEJADOR</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setSelectedCollectionId('favorites');
            setOnlyFavorites(false);
          }}
          style={[
            styles.colTab,
            {
              borderColor:
                selectedCollectionId === 'favorites' ? colors.accent : colors.border,
              backgroundColor:
                selectedCollectionId === 'favorites' ? colors.accentSoft : colors.surface,
            },
          ]}
        >
          <View style={[styles.row, { gap: 5 }]}>
            <Star
              size={12}
              color={selectedCollectionId === 'favorites' ? colors.accent : colors.textSecondary}
              fill={selectedCollectionId === 'favorites' ? colors.accent : 'transparent'}
              strokeWidth={ICON_STROKE_WIDTH}
            />
            <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>FAVORITOS</Text>
          </View>
        </Pressable>
        {collections.map((c) => (
          <Pressable
            key={c.id}
            onPress={() => {
              setSelectedCollectionId(c.id);
              setOnlyFavorites(false);
              setConfirmDeleteCol(false);
            }}
            style={[
              styles.colTab,
              {
                borderColor: selectedCollectionId === c.id ? colors.accent : colors.border,
                backgroundColor:
                  selectedCollectionId === c.id ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>
              {c.name.toUpperCase()}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {selectedCollectionId !== 'planner' && selectedCollectionId !== 'favorites' ? (
        <View style={{ marginBottom: SPACING.md, gap: SPACING.sm }}>
          <View style={styles.rowBetween}>
            <EditorialButton
              label={showNewItem ? 'Fechar' : 'Nova ficha nesta coleção'}
              variant="secondary"
              icon={
                showNewItem ? undefined : (
                  <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
                )
              }
              onPress={() => setShowNewItem((v) => !v)}
            />
            <View style={[styles.row, { gap: SPACING.xs }]}>
              <Pressable
                onPress={() => setOnlyFavorites((v) => !v)}
                style={[
                  styles.colTab,
                  {
                    borderColor: onlyFavorites ? colors.accent : colors.border,
                    backgroundColor: onlyFavorites ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <View style={[styles.row, { gap: 5 }]}>
                  <Star
                    size={12}
                    color={onlyFavorites ? colors.accent : colors.textSecondary}
                    fill={onlyFavorites ? colors.accent : 'transparent'}
                    strokeWidth={ICON_STROKE_WIDTH}
                  />
                  <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>FAVORITOS</Text>
                </View>
              </Pressable>
              <Pressable
                onPress={() => setConfirmDeleteCol((v) => !v)}
                accessibilityLabel="Apagar coleção"
                style={[
                  styles.colTab,
                  {
                    borderColor: confirmDeleteCol ? colors.danger : colors.border,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <Trash2
                  size={14}
                  color={confirmDeleteCol ? colors.danger : colors.textMuted}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
              </Pressable>
            </View>
          </View>

          {confirmDeleteCol ? (
            <EditorialCard style={{ borderColor: colors.danger }}>
              <View style={styles.rowBetween}>
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1 }]}>
                  Apagar esta coleção e todas as fichas dentro dela?
                </Text>
                <View style={[styles.row, { gap: SPACING.xs }]}>
                  <EditorialButton
                    label="Apagar"
                    variant="danger"
                    onPress={() => void handleDeleteCollection()}
                  />
                  <EditorialButton
                    label="Cancelar"
                    variant="secondary"
                    onPress={() => setConfirmDeleteCol(false)}
                  />
                </View>
              </View>
            </EditorialCard>
          ) : null}
        </View>
      ) : null}

      {showNewItem &&
      selectedCollectionId !== 'planner' &&
      selectedCollectionId !== 'favorites' ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <EditorialInput
            label="Título"
            value={itemTitle}
            onChangeText={setItemTitle}
            placeholder=""
          />
          <EditorialInput
            label="Subtítulo / Autor / Diretor"
            value={itemSubtitle}
            onChangeText={setItemSubtitle}
            placeholder=""
          />
          <View style={[styles.row, { gap: SPACING.sm, marginBottom: SPACING.md }]}>
            {(['planejado', 'em_andamento', 'concluido'] as ItemStatus[]).map((st) => (
              <Pressable
                key={st}
                onPress={() => setItemStatus(st)}
                style={[
                  styles.pill,
                  {
                    borderColor: itemStatus === st ? colors.accent : colors.border,
                    backgroundColor: itemStatus === st ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {STATUS_LABELS[st].toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>
          <EditorialButton label="Salvar ficha" onPress={() => void handleCreateItem()} />
        </EditorialCard>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhum item catalogado."
        />
      ) : (
        items.map((item) => (
          <EditorialCard key={item.id} style={{ marginBottom: SPACING.md }}>
            <View style={styles.rowBetween}>
              <Pressable onPress={() => void handleCycleStatus(item)}>
                <TagBadge
                  label={STATUS_LABELS[item.status]}
                  tone={item.status === 'concluido' ? 'success' : 'neutral'}
                />
              </Pressable>
              <View style={[styles.row, { gap: SPACING.sm }]}>
                {item.collection_name ? (
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                    {item.collection_name.toUpperCase()}
                  </Text>
                ) : null}
                <Pressable
                  onPress={() => void handleToggleFavorite(item)}
                  accessibilityLabel={item.is_favorite ? 'Remover favorito' : 'Favoritar'}
                  hitSlop={6}
                >
                  <Star
                    size={16}
                    color={item.is_favorite ? colors.accent : colors.textMuted}
                    fill={item.is_favorite ? colors.accent : 'transparent'}
                    strokeWidth={ICON_STROKE_WIDTH}
                  />
                </Pressable>
                {confirmDeleteItemId === item.id ? (
                  <View style={[styles.row, { gap: 6 }]}>
                    <Pressable onPress={() => void handleDeleteItem(item.id)}>
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.danger }]}>APAGAR</Text>
                    </Pressable>
                    <Pressable onPress={() => setConfirmDeleteItemId(null)}>
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>NÃO</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => setConfirmDeleteItemId(item.id)}
                    accessibilityLabel="Apagar ficha"
                    hitSlop={6}
                  >
                    <Trash2 size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                  </Pressable>
                )}
              </View>
            </View>

            <View style={[styles.itemBody, { marginTop: SPACING.md }]}>
              {item.cover_thumb_url ? (
                <AuthImage
                  path={item.cover_thumb_url}
                  style={[styles.coverThumb, { borderColor: colors.border }]}
                />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary }]}>{item.title}</Text>
                {item.subtitle ? (
                  <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}>
                    {item.subtitle}
                  </Text>
                ) : null}

                <View style={[styles.scoresRow, { borderColor: colors.border }]}>
                  <View style={styles.scoreCell}>
                    <View style={[styles.scoreBar, { backgroundColor: colors.partnerA }]} />
                    <Text style={[styles.scoreText, { color: colors.partnerA }]}>
                      {partnerAName.toUpperCase()} {formatRating(item.rating_a)}
                    </Text>
                  </View>
                  <View style={styles.scoreCell}>
                    <View style={[styles.scoreBar, { backgroundColor: colors.partnerB }]} />
                    <Text style={[styles.scoreText, { color: colors.partnerB }]}>
                      {partnerBName.toUpperCase()} {formatRating(item.rating_b)}
                    </Text>
                  </View>
                  <View style={styles.scoreCell}>
                    <Text style={[styles.scoreText, { color: colors.textPrimary }]}>
                      MÉDIA {formatRating(item.rating_avg)}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {item.review_a ? (
              <View style={[styles.reviewBox, { borderTopColor: colors.border }]}>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
                  RESENHA · {partnerAName.toUpperCase()}
                </Text>
                <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 2 }]}>
                  {item.review_a}
                </Text>
              </View>
            ) : null}

            {item.review_b ? (
              <View style={[styles.reviewBox, { borderTopColor: colors.border }]}>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
                  RESENHA · {partnerBName.toUpperCase()}
                </Text>
                <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 2 }]}>
                  {item.review_b}
                </Text>
              </View>
            ) : null}

            <View style={{ marginTop: SPACING.md }}>
              <TagSelector
                entityType="item"
                entityId={item.id}
                initialTags={tagsByItem[item.id] ?? []}
                availableTags={availableTags}
                onChange={(nextTags) => {
                  setTagsByItem((prev) => ({ ...prev, [item.id]: nextTags }));
                  setAvailableTags((prev) => {
                    const merged = new Set([...prev, ...nextTags]);
                    return Array.from(merged);
                  });
                }}
              />
            </View>

            <HairlineDivider style={{ marginVertical: SPACING.md }} />

            {editingItemId === item.id ? (
              <View>
                <EditorialInput
                  label="Título"
                  value={editItemTitle}
                  onChangeText={setEditItemTitle}
                  placeholder=""
                />
                <EditorialInput
                  label="Subtítulo / Autor / Diretor"
                  value={editItemSubtitle}
                  onChangeText={setEditItemSubtitle}
                  placeholder=""
                />
                <EditorialInput
                  label={`Sua nota (${currentUser.display_name}) — 0 a 10`}
                  value={myRating}
                  onChangeText={setMyRating}
                  keyboardType="decimal-pad"
                  mono
                  placeholder=""
                />
                <EditorialInput
                  label="Sua resenha"
                  value={myReview}
                  onChangeText={setMyReview}
                  multiline
                  placeholder=""
                />
                <View style={[styles.row, { gap: SPACING.sm }]}>
                  <EditorialButton
                    label="Salvar alterações"
                    onPress={() => void handleSaveRating(item.id)}
                  />
                  <EditorialButton
                    label="Cancelar"
                    variant="secondary"
                    onPress={() => setEditingItemId(null)}
                  />
                </View>
              </View>
            ) : (
              <EditorialButton
                label="Editar ficha, nota e resenha"
                variant="secondary"
                icon={<Pencil size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />}
                onPress={() => startRating(item)}
              />
            )}
          </EditorialCard>
        ))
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  colTab: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
  },
  pill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  itemBody: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  coverThumb: {
    width: 68,
    height: 102,
    borderWidth: 1,
    borderRadius: RADII.image,
  },
  scoresRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
  },
  scoreCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scoreBar: {
    width: 3,
    height: 13,
  },
  scoreText: {
    ...TYPOGRAPHY.monoSmall,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.4,
  },
  reviewBox: {
    borderTopWidth: 1,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
  },
});
