import * as ImagePicker from 'expo-image-picker';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  Compass,
  Image as ImageIcon,
  MapPin,
  NotebookPen,
  Plus,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { realtime } from '../api/ws';
import { AuthImage } from '../components/AuthImage';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  OfflineBanner,
  StatusBanner,
  TagBadge,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import {
  FONTS,
  ICON_STROKE_WIDTH,
  MAX_CONTENT_WIDTH,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr, formatRating, parseBrDateToIso } from '../utils/format';

export interface TripSummary {
  id: string;
  title: string;
  destination: string | null;
  start_date: string;
  end_date: string;
  cover_upload_id: string | null;
  cover_url: string | null;
  cover_thumb_url: string | null;
  checklist_list_id: string | null;
  checklist_list_name: string | null;
  notes: string | null;
  photos_count: number;
  posts_count: number;
  places_count: number;
  checklist_pending_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TripPhotoItem {
  id: string;
  upload_id: string;
  url: string;
  thumb_url: string;
  caption: string | null;
  taken_date: string;
  kind: 'photo' | 'sketch';
  place_id: string | null;
  place_name: string | null;
  post_id: string | null;
  is_favorite: boolean;
  created_by: string;
  author_display_name: string;
  created_at: string;
  updated_at: string;
}

export interface TripPostItem {
  id: string;
  author_id: string;
  author_role: 'partner_a' | 'partner_b';
  author_display_name: string;
  author_accent_color: string;
  kind: 'diary' | 'note';
  body: string;
  photo_upload_id: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  taken_at: string | null;
  created_at: string;
}

export interface TripPlaceItem {
  id: string;
  name: string;
  category: string;
  location_text: string | null;
  status: string;
  visit_date: string | null;
  photo_upload_id: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
  rating_a: number | null;
  rating_b: number | null;
  rating_avg: number | null;
  notes_a: string | null;
  notes_b: string | null;
}

export interface TripChecklistItem {
  id: string;
  list_id: string | null;
  text: string;
  is_done: boolean;
  created_by: string;
  done_by: string | null;
  created_at: string;
  done_at: string | null;
}

export interface TripDetail extends TripSummary {
  photos: TripPhotoItem[];
  posts: TripPostItem[];
  places: TripPlaceItem[];
  checklist_items: TripChecklistItem[];
}

export interface TripCreatePayload {
  title: string;
  destination?: string | null;
  start_date: string;
  end_date: string;
  cover_upload_id?: string | null;
  checklist_list_id?: string | null;
  create_checklist?: boolean;
  notes?: string | null;
}

export interface TripUpdatePayload {
  title?: string;
  destination?: string | null;
  start_date?: string;
  end_date?: string;
  cover_upload_id?: string | null;
  checklist_list_id?: string | null;
  notes?: string | null;
}

const PLACE_CATEGORY_LABELS: Record<string, string> = {
  restaurante: 'Restaurante',
  cafe: 'Café',
  parque: 'Parque',
  viagem: 'Viagem',
  outro: 'Outro',
};

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function formatTripRange(startDate: string, endDate: string): string {
  return `${formatDateBr(startDate)} – ${formatDateBr(endDate)}`;
}

function formatTripCounters(trip: {
  photos_count: number;
  posts_count: number;
  places_count: number;
}): string {
  const photosLabel = trip.photos_count === 1 ? 'foto' : 'fotos';
  const placesLabel = trip.places_count === 1 ? 'lugar' : 'lugares';
  return `${trip.photos_count} ${photosLabel} · ${trip.posts_count} diário · ${trip.places_count} ${placesLabel}`;
}

export function TripsScreen() {
  const { colors } = useTheme();
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TripDetail | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [startDateInput, setStartDateInput] = useState('');
  const [endDateInput, setEndDateInput] = useState('');
  const [notes, setNotes] = useState('');
  const [createChecklist, setCreateChecklist] = useState(true);
  const [coverPickedUri, setCoverPickedUri] = useState<string | null>(null);
  const [coverPickedMime, setCoverPickedMime] = useState<string | null>(null);
  const [coverPickedName, setCoverPickedName] = useState<string | null>(null);
  const [coverPickedBase64, setCoverPickedBase64] = useState<string | null>(null);

  const [newItemText, setNewItemText] = useState('');
  const [itemBusy, setItemBusy] = useState(false);
  const [creatingList, setCreatingList] = useState(false);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    setTitle('');
    setDestination('');
    setStartDateInput('');
    setEndDateInput('');
    setNotes('');
    setCreateChecklist(true);
    setCoverPickedUri(null);
    setCoverPickedMime(null);
    setCoverPickedName(null);
    setCoverPickedBase64(null);
  }, []);

  const loadTrips = useCallback(async () => {
    const cacheKey = 'trips_list';
    try {
      const list = await api.request<TripSummary[]>('/api/v1/trips');
      setTrips(list);
      setOfflineMode(false);
      setError(null);
      await setCached(cacheKey, list.slice(0, 50));
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<TripSummary[]>(cacheKey);
        if (cached) {
          setTrips(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar viagens.');
    }
  }, []);

  const loadTripDetail = useCallback(async (tripId: string) => {
    const cacheKey = `trip_detail_${tripId}`;
    try {
      const data = await api.request<TripDetail>(`/api/v1/trips/${tripId}`);
      setDetail(data);
      setOfflineMode(false);
      setError(null);
      await setCached(cacheKey, data);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<TripDetail>(cacheKey);
        if (cached) {
          setDetail(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(
        err instanceof ApiError ? err.message : 'Erro ao carregar detalhes da viagem.',
      );
    }
  }, []);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  useEffect(() => {
    if (!selectedTripId) {
      setDetail(null);
      setConfirmDeleteTrip(false);
      return;
    }
    void loadTripDetail(selectedTripId);
  }, [selectedTripId, loadTripDetail]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (
        ev.event === 'trips.updated' ||
        ev.event === 'checklist.updated' ||
        ev.event === 'photos.updated'
      ) {
        void loadTrips();
        if (selectedTripId) {
          void loadTripDetail(selectedTripId);
        }
      }
    });
  }, [loadTrips, loadTripDetail, selectedTripId]);

  const handleRefresh = async () => {
    setRefreshing(true);
    if (selectedTripId) {
      await Promise.all([loadTrips(), loadTripDetail(selectedTripId)]);
    } else {
      await loadTrips();
    }
    setRefreshing(false);
  };

  const handlePickCover = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      base64: true,
    });
    if (!res.canceled && res.assets[0]) {
      const asset = res.assets[0];
      setCoverPickedUri(asset.uri);
      setCoverPickedMime(asset.mimeType ?? null);
      setCoverPickedName(asset.fileName ?? 'capa-viagem.jpg');
      setCoverPickedBase64(asset.base64 ?? null);
    }
  };

  const handleCreateTrip = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Informe o título da viagem.');
      return;
    }

    const startIso = parseBrDateToIso(startDateInput);
    const endIso = parseBrDateToIso(endDateInput);
    if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) {
      setError('Informe as datas de início e término no formato DD/MM/AAAA.');
      return;
    }
    if (startIso > endIso) {
      setError('A data de início deve ser anterior ou igual à data de término.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      let coverUploadId: string | null = null;
      if (coverPickedUri) {
        const uploaded = await api.uploadImage(
          coverPickedUri,
          'cover',
          coverPickedName ?? 'capa-viagem.jpg',
          coverPickedMime,
          { base64: coverPickedBase64 },
        );
        coverUploadId = uploaded.id;
      }

      const payload: TripCreatePayload = {
        title: trimmedTitle,
        destination: destination.trim() || null,
        start_date: startIso,
        end_date: endIso,
        cover_upload_id: coverUploadId,
        create_checklist: createChecklist,
        notes: notes.trim() || null,
      };
      await api.request<TripSummary>('/api/v1/trips', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      resetForm();
      setShowForm(false);
      setStatusMsg('Viagem registrada no diário.');
      await loadTrips();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar viagem.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTrip = async (tripId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await api.request<void>(`/api/v1/trips/${tripId}`, { method: 'DELETE' });
      setConfirmDeleteTrip(false);
      setSelectedTripId(null);
      setDetail(null);
      setStatusMsg('Viagem removida.');
      await loadTrips();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover viagem.');
    }
  };

  const handleCreateChecklistForTrip = async (trip: TripDetail) => {
    setCreatingList(true);
    setError(null);
    try {
      const createdList = await api.request<{ id: string; name: string }>(
        '/api/v1/checklist/lists',
        {
          method: 'POST',
          body: JSON.stringify({
            name: `Viagem: ${trip.title}`.slice(0, 60),
            color: '#4A6B82',
          }),
        },
      );
      const patchPayload: TripUpdatePayload = { checklist_list_id: createdList.id };
      await api.request<TripSummary>(`/api/v1/trips/${trip.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patchPayload),
      });
      await Promise.all([loadTripDetail(trip.id), loadTrips()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar lista da viagem.');
    } finally {
      setCreatingList(false);
    }
  };

  const handleAddChecklistItem = async () => {
    if (!detail?.checklist_list_id) return;
    const text = newItemText.trim();
    if (!text) return;

    setItemBusy(true);
    setError(null);
    try {
      await api.request<TripChecklistItem>('/api/v1/checklist', {
        method: 'POST',
        body: JSON.stringify({
          text,
          list_id: detail.checklist_list_id,
        }),
      });
      setNewItemText('');
      await Promise.all([loadTripDetail(detail.id), loadTrips()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao adicionar item.');
    } finally {
      setItemBusy(false);
    }
  };

  const handleToggleChecklistItem = async (item: TripChecklistItem) => {
    if (!detail) return;
    setError(null);
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            checklist_items: prev.checklist_items.map((entry) =>
              entry.id === item.id ? { ...entry, is_done: !entry.is_done } : entry,
            ),
          }
        : prev,
    );
    try {
      await api.request<TripChecklistItem>(`/api/v1/checklist/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_done: !item.is_done }),
      });
      await Promise.all([loadTripDetail(detail.id), loadTrips()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar item.');
      await loadTripDetail(detail.id);
    }
  };

  const handleDeleteChecklistItem = async (itemId: string) => {
    if (!detail) return;
    setError(null);
    try {
      await api.request<void>(`/api/v1/checklist/${itemId}`, {
        method: 'DELETE',
      });
      await Promise.all([loadTripDetail(detail.id), loadTrips()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover item.');
    }
  };

  // ---- Modo Detalhe ----
  if (selectedTripId) {
    return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        <View style={styles.detailTopBar}>
          <EditorialButton
            label="Voltar"
            variant="secondary"
            icon={<ArrowLeft size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => {
              setSelectedTripId(null);
              setDetail(null);
              setConfirmDeleteTrip(false);
              setNewItemText('');
              setError(null);
              setStatusMsg(null);
            }}
          />

          {detail ? (
            confirmDeleteTrip ? (
              <View style={[styles.row, { gap: SPACING.xs }]}>
                <EditorialButton
                  label="Confirmar exclusão"
                  variant="danger"
                  onPress={() => void handleDeleteTrip(detail.id)}
                />
                <EditorialButton
                  label="Cancelar"
                  variant="secondary"
                  onPress={() => setConfirmDeleteTrip(false)}
                />
              </View>
            ) : (
              <EditorialButton
                label="Remover"
                variant="ghost"
                icon={<Trash2 size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />}
                onPress={() => setConfirmDeleteTrip(true)}
              />
            )
          ) : null}
        </View>

        <View style={{ marginTop: SPACING.md }}>
          <OfflineBanner visible={offlineMode} />
          <ErrorBanner message={error} />
          <StatusBanner message={statusMsg} />
        </View>

        {!detail ? (
          <EditorialCard dashed>
            <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
              Carregando diário da viagem...
            </Text>
          </EditorialCard>
        ) : (
          <>
            <EditorialCard style={styles.detailHeroCard}>
              {detail.cover_url ? (
                <AuthImage path={detail.cover_url} style={styles.detailCover} resizeMode="cover" />
              ) : null}

              <View style={styles.detailHeroBody}>
                <View style={[styles.row, { gap: SPACING.sm }]}>
                  <Calendar size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  <Text style={[TYPOGRAPHY.mono, { color: colors.textSecondary }]}>
                    {formatTripRange(detail.start_date, detail.end_date)}
                  </Text>
                </View>

                <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginTop: SPACING.sm }]}>
                  {detail.title}
                </Text>

                {detail.destination ? (
                  <View style={[styles.row, { gap: 6, marginTop: SPACING.xs }]}>
                    <MapPin size={14} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                      {detail.destination}
                    </Text>
                  </View>
                ) : null}

                <Text
                  style={[
                    TYPOGRAPHY.monoSmall,
                    { color: colors.textMuted, marginTop: SPACING.md },
                  ]}
                >
                  {formatTripCounters(detail)}
                  {detail.checklist_list_id
                    ? ` · ${detail.checklist_pending_count} ${
                        detail.checklist_pending_count === 1 ? 'pendente' : 'pendentes'
                      }`
                    : ''}
                </Text>

                {detail.notes ? (
                  <View style={[styles.notesBlock, { borderLeftColor: colors.borderStrong }]}>
                    <Text
                      style={[
                        TYPOGRAPHY.bodyEditorial,
                        styles.notesText,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {detail.notes}
                    </Text>
                  </View>
                ) : null}
              </View>
            </EditorialCard>

            {/* Roteiro e Malas */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
                  Roteiro e Malas
                </Text>
                {detail.checklist_list_name ? (
                  <TagBadge label={detail.checklist_list_name} tone="partnerA" />
                ) : null}
              </View>

              <EditorialCard>
                {!detail.checklist_list_id ? (
                  <View style={styles.emptySectionInline}>
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                      Nenhuma lista vinculada a esta viagem.
                    </Text>
                    <EditorialButton
                      label={creatingList ? 'Criando...' : 'Criar lista de roteiro e malas'}
                      variant="secondary"
                      disabled={creatingList}
                      onPress={() => void handleCreateChecklistForTrip(detail)}
                      style={{ marginTop: SPACING.md, alignSelf: 'flex-start' }}
                    />
                  </View>
                ) : (
                  <>
                    <View style={styles.quickAddRow}>
                      <TextInput
                        value={newItemText}
                        onChangeText={setNewItemText}
                        placeholder="Novo item do roteiro ou da mala"
                        placeholderTextColor={colors.textMuted}
                        onSubmitEditing={() => void handleAddChecklistItem()}
                        returnKeyType="done"
                        style={[
                          TYPOGRAPHY.bodyUi,
                          styles.quickAddInput,
                          {
                            backgroundColor: colors.surfaceMuted,
                            borderColor: colors.border,
                            color: colors.textPrimary,
                          },
                        ]}
                      />
                      <EditorialButton
                        label={itemBusy ? '...' : 'Adicionar'}
                        variant="primary"
                        disabled={itemBusy || !newItemText.trim()}
                        onPress={() => void handleAddChecklistItem()}
                      />
                    </View>

                    {detail.checklist_items.length === 0 ? (
                      <Text
                        style={[
                          TYPOGRAPHY.bodyUi,
                          { color: colors.textSecondary, marginTop: SPACING.md },
                        ]}
                      >
                        Lista vazia. Adicione reservas, passeios ou itens para levar.
                      </Text>
                    ) : (
                      <View style={{ marginTop: SPACING.md }}>
                        {detail.checklist_items.map((item, idx) => (
                          <View key={item.id}>
                            {idx > 0 ? <HairlineDivider style={{ marginVertical: SPACING.sm }} /> : null}
                            <View style={styles.checklistRow}>
                              <Pressable
                                onPress={() => void handleToggleChecklistItem(item)}
                                style={styles.checklistMain}
                                accessibilityLabel={
                                  item.is_done ? 'Desmarcar item' : 'Marcar item como concluído'
                                }
                              >
                                <View
                                  style={[
                                    styles.checkbox,
                                    {
                                      borderColor: item.is_done ? colors.accent : colors.borderStrong,
                                      backgroundColor: item.is_done ? colors.accent : colors.surface,
                                    },
                                  ]}
                                >
                                  {item.is_done ? (
                                    <Check size={12} color={colors.onAccent} strokeWidth={2} />
                                  ) : null}
                                </View>
                                <Text
                                  style={[
                                    TYPOGRAPHY.bodyUi,
                                    {
                                      flex: 1,
                                      color: item.is_done ? colors.textMuted : colors.textPrimary,
                                      textDecorationLine: item.is_done ? 'line-through' : 'none',
                                    },
                                  ]}
                                >
                                  {item.text}
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => void handleDeleteChecklistItem(item.id)}
                                accessibilityLabel="Remover item"
                                style={({ pressed }) => [
                                  styles.iconAction,
                                  { opacity: pressed ? 0.6 : 1 },
                                ]}
                              >
                                <Trash2
                                  size={14}
                                  color={colors.textMuted}
                                  strokeWidth={ICON_STROKE_WIDTH}
                                />
                              </Pressable>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}
                  </>
                )}
              </EditorialCard>
            </View>

            {/* Fotos da viagem */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
                  Fotos da viagem
                </Text>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  {detail.photos.length}
                </Text>
              </View>

              {detail.photos.length === 0 ? (
                <EditorialCard dashed>
                  <View style={[styles.row, { gap: SPACING.sm }]}>
                    <ImageIcon size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                      Nenhuma foto registrada entre estas datas.
                    </Text>
                  </View>
                </EditorialCard>
              ) : (
                <View style={styles.photoGrid}>
                  {detail.photos.map((photo) => (
                    <View
                      key={photo.id}
                      style={[
                        styles.photoCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <AuthImage
                        path={photo.thumb_url || photo.url}
                        style={styles.photoThumb}
                        resizeMode="cover"
                      />
                      <View style={styles.photoMeta}>
                        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                          {formatDateBr(photo.taken_date)}
                        </Text>
                        {photo.caption ? (
                          <Text
                            numberOfLines={2}
                            style={[
                              TYPOGRAPHY.bodyUi,
                              { color: colors.textPrimary, fontSize: 13, lineHeight: 18, marginTop: 2 },
                            ]}
                          >
                            {photo.caption}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Diário */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>Diário</Text>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  {detail.posts.length}
                </Text>
              </View>

              {detail.posts.length === 0 ? (
                <EditorialCard dashed>
                  <View style={[styles.row, { gap: SPACING.sm }]}>
                    <NotebookPen size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                      Nenhum registro do diário entre estas datas.
                    </Text>
                  </View>
                </EditorialCard>
              ) : (
                detail.posts.map((post) => {
                  const tone = post.author_role === 'partner_a' ? 'partnerA' : 'partnerB';
                  const postDate = post.taken_at || post.created_at;
                  return (
                    <EditorialCard key={post.id} style={{ marginBottom: SPACING.sm }}>
                      <View style={[styles.row, { gap: SPACING.sm, marginBottom: SPACING.xs }]}>
                        <TagBadge label={post.author_display_name} tone={tone} />
                        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                          {formatDateBr(postDate)}
                        </Text>
                      </View>
                      <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary }]}>
                        {post.body}
                      </Text>
                      {post.photo_url ? (
                        <AuthImage
                          path={post.photo_thumb_url || post.photo_url}
                          style={styles.postImage}
                          resizeMode="cover"
                        />
                      ) : null}
                    </EditorialCard>
                  );
                })
              )}
            </View>

            {/* Lugares visitados */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
                  Lugares visitados
                </Text>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  {detail.places.length}
                </Text>
              </View>

              {detail.places.length === 0 ? (
                <EditorialCard dashed>
                  <View style={[styles.row, { gap: SPACING.sm }]}>
                    <MapPin size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                      Nenhum lugar com visita registrada neste período.
                    </Text>
                  </View>
                </EditorialCard>
              ) : (
                detail.places.map((place) => (
                  <EditorialCard key={place.id} style={{ marginBottom: SPACING.sm }}>
                    <View style={styles.placeRow}>
                      {place.photo_url ? (
                        <AuthImage
                          path={place.photo_thumb_url || place.photo_url}
                          style={styles.placeThumb}
                          resizeMode="cover"
                        />
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <View style={[styles.row, { gap: SPACING.xs, marginBottom: 4 }]}>
                          <TagBadge
                            label={PLACE_CATEGORY_LABELS[place.category] ?? place.category}
                            tone="neutral"
                          />
                          {place.visit_date ? (
                            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                              {formatDateBr(place.visit_date)}
                            </Text>
                          ) : null}
                        </View>
                        <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
                          {place.name}
                        </Text>
                        {place.location_text ? (
                          <Text
                            style={[
                              TYPOGRAPHY.bodyUi,
                              { color: colors.textSecondary, marginTop: 2 },
                            ]}
                          >
                            {place.location_text}
                          </Text>
                        ) : null}
                      </View>
                      {place.rating_avg !== null ? (
                        <Text style={[TYPOGRAPHY.mono, { color: colors.accent }]}>
                          {formatRating(place.rating_avg)}
                        </Text>
                      ) : null}
                    </View>
                  </EditorialCard>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    );
  }

  // ---- Modo Lista ----
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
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
        <View style={styles.titleBlock}>
          <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Viagens</Text>
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}>
            Roteiros, fotos, diário e lugares reunidos por período.
          </Text>
        </View>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Nova viagem'}
          variant="secondary"
          icon={
            showForm ? undefined : (
              <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          onPress={() => {
            if (showForm) {
              resetForm();
              setShowForm(false);
              setError(null);
            } else {
              setError(null);
              setStatusMsg(null);
              setShowForm(true);
            }
          }}
        />
      </View>

      <View style={{ marginTop: SPACING.md }}>
        <OfflineBanner visible={offlineMode} />
        <ErrorBanner message={error} />
        <StatusBanner message={statusMsg} />
      </View>

      {showForm ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <Text
            style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: SPACING.md }]}
          >
            NOVA VIAGEM
          </Text>

          <EditorialInput
            label="Título"
            value={title}
            onChangeText={setTitle}
            placeholder=""
          />
          <EditorialInput
            label="Destino (opcional)"
            value={destination}
            onChangeText={setDestination}
            placeholder=""
          />

          <View style={styles.dateRow}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <EditorialInput
                label="Início (DD/MM/AAAA)"
                value={startDateInput}
                onChangeText={setStartDateInput}
                keyboardType="numbers-and-punctuation"
                mono
                placeholder=""
              />
            </View>
            <View style={{ flex: 1, minWidth: 140 }}>
              <EditorialInput
                label="Término (DD/MM/AAAA)"
                value={endDateInput}
                onChangeText={setEndDateInput}
                keyboardType="numbers-and-punctuation"
                mono
                placeholder=""
              />
            </View>
          </View>

          <EditorialInput
            label="Notas (opcional)"
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            style={styles.multilineInput}
            placeholder=""
          />

          <View style={[styles.row, { gap: SPACING.sm, marginBottom: SPACING.md }]}>
            <EditorialButton
              label={coverPickedUri ? 'Trocar capa' : 'Escolher capa'}
              variant="secondary"
              icon={<Camera size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => void handlePickCover()}
            />
            {coverPickedUri ? (
              <EditorialButton
                label="Remover capa"
                variant="ghost"
                onPress={() => {
                  setCoverPickedUri(null);
                  setCoverPickedMime(null);
                  setCoverPickedName(null);
                  setCoverPickedBase64(null);
                }}
              />
            ) : null}
          </View>

          {coverPickedUri ? (
            <Image
              source={{ uri: coverPickedUri }}
              style={[styles.formCoverPreview, { borderColor: colors.border }]}
              resizeMode="cover"
            />
          ) : null}

          <Pressable
            onPress={() => setCreateChecklist((prev) => !prev)}
            style={styles.checkboxOption}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: createChecklist ? colors.accent : colors.borderStrong,
                  backgroundColor: createChecklist ? colors.accent : colors.surface,
                },
              ]}
            >
              {createChecklist ? (
                <Check size={12} color={colors.onAccent} strokeWidth={2} />
              ) : null}
            </View>
            <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1 }]}>
              Criar lista de roteiro e malas automaticamente
            </Text>
          </Pressable>

          <View style={[styles.row, { gap: SPACING.sm, marginTop: SPACING.lg }]}>
            <EditorialButton
              label={submitting ? 'Salvando...' : 'Salvar viagem'}
              disabled={submitting}
              onPress={() => void handleCreateTrip()}
            />
            <EditorialButton
              label="Cancelar"
              variant="secondary"
              disabled={submitting}
              onPress={() => {
                resetForm();
                setShowForm(false);
                setError(null);
              }}
            />
          </View>
        </EditorialCard>
      ) : null}

      {trips.length === 0 ? (
        <EmptyState
          icon={<Compass size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhuma viagem registrada."
          subtitle="Adicione o primeiro roteiro para reunir fotos, relatos e lugares do período."
        />
      ) : (
        trips.map((trip) => (
          <Pressable
            key={trip.id}
            onPress={() => {
              setError(null);
              setStatusMsg(null);
              setSelectedTripId(trip.id);
            }}
            style={({ pressed }) => ({ marginBottom: SPACING.md, opacity: pressed ? 0.88 : 1 })}
          >
            <EditorialCard style={styles.tripCard}>
              {trip.cover_url ? (
                <AuthImage
                  path={trip.cover_thumb_url || trip.cover_url}
                  style={styles.tripCardCover}
                  resizeMode="cover"
                />
              ) : null}
              <View style={styles.tripCardBody}>
                <View style={styles.rowBetween}>
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                    {formatTripRange(trip.start_date, trip.end_date)}
                  </Text>
                  {trip.checklist_pending_count > 0 ? (
                    <TagBadge
                      label={`${trip.checklist_pending_count} ${
                        trip.checklist_pending_count === 1 ? 'pendente' : 'pendentes'
                      }`}
                      tone="partnerA"
                    />
                  ) : null}
                </View>

                <Text
                  style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: SPACING.xs }]}
                >
                  {trip.title}
                </Text>

                {trip.destination ? (
                  <View style={[styles.row, { gap: 5, marginTop: 4 }]}>
                    <MapPin size={13} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                      {trip.destination}
                    </Text>
                  </View>
                ) : null}

                {trip.notes ? (
                  <Text
                    numberOfLines={2}
                    style={[
                      TYPOGRAPHY.bodyEditorial,
                      { color: colors.textSecondary, marginTop: SPACING.sm },
                    ]}
                  >
                    {trip.notes}
                  </Text>
                ) : null}

                <HairlineDivider style={{ marginVertical: SPACING.md }} />

                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  {formatTripCounters(trip)}
                </Text>
              </View>
            </EditorialCard>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  container: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH + SPACING.screen * 2,
    alignSelf: 'center',
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxxl,
  },
  titleBlock: {
    flex: 1,
    minWidth: 180,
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
    flexWrap: 'wrap',
  },
  detailTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  dateRow: {
    flexDirection: 'row',
    gap: SPACING.md,
    flexWrap: 'wrap',
  },
  multilineInput: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  formCoverPreview: {
    width: '100%',
    height: 160,
    borderRadius: RADII.image,
    borderWidth: 1,
    marginBottom: SPACING.md,
  },
  checkboxOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tripCard: {
    padding: 0,
    overflow: 'hidden',
  },
  tripCardCover: {
    width: '100%',
    height: 180,
  },
  tripCardBody: {
    padding: SPACING.lg,
  },
  detailHeroCard: {
    padding: 0,
    overflow: 'hidden',
  },
  detailCover: {
    width: '100%',
    height: 220,
  },
  detailHeroBody: {
    padding: SPACING.lg,
  },
  notesBlock: {
    marginTop: SPACING.md,
    paddingLeft: SPACING.md,
    borderLeftWidth: 2,
  },
  notesText: {
    fontFamily: FONTS.serifItalic,
  },
  sectionBlock: {
    marginTop: SPACING.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  emptySectionInline: {
    paddingVertical: SPACING.xs,
  },
  quickAddRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  quickAddInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    height: 40,
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  checklistMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  iconAction: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  photoCard: {
    width: '48%',
    maxWidth: 260,
    borderWidth: 1,
    borderRadius: RADII.card,
    overflow: 'hidden',
  },
  photoThumb: {
    width: '100%',
    aspectRatio: 1,
  },
  photoMeta: {
    padding: SPACING.sm,
  },
  postImage: {
    width: '100%',
    height: 200,
    borderRadius: RADII.image,
    marginTop: SPACING.sm,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  placeThumb: {
    width: 56,
    height: 56,
    borderRadius: RADII.image,
  },
});
