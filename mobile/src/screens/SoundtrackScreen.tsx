import {
  Disc3,
  ExternalLink,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Linking,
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
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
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
import { formatDateBr, parseBrDateToIso } from '../utils/format';

export interface SoundtrackTrack {
  id: string;
  title: string;
  artist: string;
  link_url: string | null;
  memory_date: string | null;
  why_note: string | null;
  is_favorite: boolean;
  created_by: string;
  author_display_name: string;
  author_role: 'partner_a' | 'partner_b';
  created_at: string;
  updated_at: string;
}

export interface SoundtrackTrackCreatePayload {
  title: string;
  artist: string;
  link_url?: string | null;
  memory_date?: string | null;
  why_note?: string | null;
  is_favorite?: boolean;
}

export interface SoundtrackTrackUpdatePayload {
  title?: string;
  artist?: string;
  link_url?: string | null;
  memory_date?: string | null;
  why_note?: string | null;
  is_favorite?: boolean;
}

type FilterMode = 'all' | 'favorites';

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

function isValidHttpUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return Boolean(parsed.host);
  } catch {
    return false;
  }
}

function buildSoundtrackPath(filter: FilterMode, query: string): string {
  const params = new URLSearchParams();
  if (filter === 'favorites') {
    params.set('favorite', '1');
  }
  const trimmedQuery = query.trim();
  if (trimmedQuery) {
    params.set('q', trimmedQuery);
  }
  const qs = params.toString();
  return qs ? `/api/v1/soundtrack?${qs}` : '/api/v1/soundtrack';
}

export function SoundtrackScreen() {
  const { colors } = useTheme();
  const [tracks, setTracks] = useState<SoundtrackTrack[]>([]);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [memoryDate, setMemoryDate] = useState('');
  const [whyNote, setWhyNote] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setTitle('');
    setArtist('');
    setLinkUrl('');
    setMemoryDate('');
    setWhyNote('');
    setIsFavorite(false);
  }, []);

  const loadTracks = useCallback(async () => {
    const cacheKey = `soundtrack_${filterMode}`;
    try {
      const path = buildSoundtrackPath(filterMode, searchQuery);
      const list = await api.request<SoundtrackTrack[]>(path);
      setTracks(list);
      setOfflineMode(false);
      setError(null);
      if (!searchQuery.trim()) {
        await setCached(cacheKey, list.slice(0, 50));
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<SoundtrackTrack[]>(cacheKey);
        if (cached) {
          setTracks(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(
        err instanceof ApiError ? err.message : 'Erro ao carregar a trilha sonora.',
      );
    }
  }, [filterMode, searchQuery]);

  useEffect(() => {
    void loadTracks();
  }, [loadTracks]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'soundtrack.updated') {
        void loadTracks();
      }
    });
  }, [loadTracks]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadTracks();
    setRefreshing(false);
  };

  const handleToggleForm = () => {
    if (showForm) {
      resetForm();
      setShowForm(false);
      setError(null);
    } else {
      resetForm();
      setError(null);
      setStatusMsg(null);
      setShowForm(true);
    }
  };

  const handleSave = async () => {
    const trimmedTitle = title.trim();
    const trimmedArtist = artist.trim();
    const trimmedLink = linkUrl.trim();
    const trimmedDate = memoryDate.trim();
    const trimmedNote = whyNote.trim();

    if (!trimmedTitle || !trimmedArtist) {
      setError('Informe o título da música e o artista.');
      return;
    }

    if (trimmedLink && !isValidHttpUrl(trimmedLink)) {
      setError('Informe um link válido começando com http:// ou https://.');
      return;
    }

    let isoDate: string | null = null;
    if (trimmedDate) {
      const parsed = parseBrDateToIso(trimmedDate);
      if (!isValidIsoDate(parsed)) {
        setError('Informe a data no formato DD/MM/AAAA.');
        return;
      }
      isoDate = parsed;
    }

    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      if (editingId) {
        const payload: SoundtrackTrackUpdatePayload = {
          title: trimmedTitle,
          artist: trimmedArtist,
          link_url: trimmedLink || null,
          memory_date: isoDate,
          why_note: trimmedNote || null,
          is_favorite: isFavorite,
        };
        await api.request<SoundtrackTrack>(`/api/v1/soundtrack/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setStatusMsg('Música atualizada.');
      } else {
        const payload: SoundtrackTrackCreatePayload = {
          title: trimmedTitle,
          artist: trimmedArtist,
          link_url: trimmedLink || null,
          memory_date: isoDate,
          why_note: trimmedNote || null,
          is_favorite: isFavorite,
        };
        await api.request<SoundtrackTrack>('/api/v1/soundtrack', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setStatusMsg('Música registrada no caderno.');
      }
      resetForm();
      setShowForm(false);
      await loadTracks();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar música.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleFavorite = async (track: SoundtrackTrack) => {
    setError(null);
    setStatusMsg(null);
    try {
      const payload: SoundtrackTrackUpdatePayload = {
        is_favorite: !track.is_favorite,
      };
      await api.request<SoundtrackTrack>(`/api/v1/soundtrack/${track.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await loadTracks();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar favorita.');
    }
  };

  const handleOpenLink = async (url: string) => {
    setError(null);
    try {
      await Linking.openURL(url);
    } catch {
      setError('Não foi possível abrir o link desta música.');
    }
  };

  const handleStartEdit = (track: SoundtrackTrack) => {
    setEditingId(track.id);
    setTitle(track.title);
    setArtist(track.artist);
    setLinkUrl(track.link_url ?? '');
    setMemoryDate(track.memory_date ? formatDateBr(track.memory_date) : '');
    setWhyNote(track.why_note ?? '');
    setIsFavorite(track.is_favorite);
    setError(null);
    setStatusMsg(null);
    setShowForm(true);
  };

  const handleDelete = async (trackId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await api.request<void>(`/api/v1/soundtrack/${trackId}`, {
        method: 'DELETE',
      });
      if (editingId === trackId) {
        resetForm();
        setShowForm(false);
      }
      setStatusMsg('Música removida.');
      await loadTracks();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover música.');
    }
  };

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
          <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Trilha</Text>
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}>
            Caderno de discos e músicas que marcam vocês dois.
          </Text>
        </View>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Nova música'}
          variant="secondary"
          icon={
            showForm ? undefined : (
              <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          onPress={handleToggleForm}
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
            style={[
              TYPOGRAPHY.label,
              { color: colors.textSecondary, marginBottom: SPACING.md },
            ]}
          >
            {editingId ? 'EDITAR REGISTRO' : 'NOVO REGISTRO'}
          </Text>

          <EditorialInput
            label="Título da música"
            value={title}
            onChangeText={setTitle}
            placeholder=""
          />
          <EditorialInput
            label="Artista"
            value={artist}
            onChangeText={setArtist}
            placeholder=""
          />
          <EditorialInput
            label="Link opcional (Spotify ou YouTube)"
            value={linkUrl}
            onChangeText={setLinkUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder=""
          />
          <EditorialInput
            label="Data da memória (DD/MM/AAAA, opcional)"
            value={memoryDate}
            onChangeText={setMemoryDate}
            keyboardType="numbers-and-punctuation"
            mono
            placeholder=""
          />
          <EditorialInput
            label="Por que lembra vocês"
            value={whyNote}
            onChangeText={setWhyNote}
            multiline
            numberOfLines={3}
            style={styles.multilineInput}
            placeholder=""
          />

          <Pressable
            onPress={() => setIsFavorite((prev) => !prev)}
            style={({ pressed }) => [
              styles.favoriteToggle,
              {
                borderColor: isFavorite ? colors.accent : colors.border,
                backgroundColor: isFavorite ? colors.accentSoft : colors.surfaceMuted,
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <Star
              size={15}
              color={isFavorite ? colors.accent : colors.textSecondary}
              fill={isFavorite ? colors.accent : 'transparent'}
              strokeWidth={ICON_STROKE_WIDTH}
            />
            <Text
              style={[
                TYPOGRAPHY.label,
                { color: isFavorite ? colors.accent : colors.textSecondary },
              ]}
            >
              {isFavorite ? 'FAVORITA' : 'MARCAR COMO FAVORITA'}
            </Text>
          </Pressable>

          <View style={[styles.row, { gap: SPACING.sm, marginTop: SPACING.md }]}>
            <EditorialButton
              label={submitting ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Salvar música'}
              disabled={submitting}
              onPress={() => void handleSave()}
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

      <View style={[styles.filterBar, { marginBottom: SPACING.md }]}>
        <View style={[styles.row, { gap: SPACING.xs }]}>
          {(['all', 'favorites'] as FilterMode[]).map((mode) => {
            const active = filterMode === mode;
            return (
              <Pressable
                key={mode}
                onPress={() => setFilterMode(mode)}
                style={[
                  styles.filterPill,
                  {
                    borderColor: active ? colors.borderStrong : colors.border,
                    backgroundColor: active ? colors.surface : 'transparent',
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>
                  {mode === 'all' ? 'TODAS' : 'FAVORITAS'}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Buscar"
          placeholderTextColor={colors.textMuted}
          style={[
            TYPOGRAPHY.bodyUi,
            styles.searchInput,
            {
              backgroundColor: colors.surfaceMuted,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />
      </View>

      {tracks.length === 0 ? (
        <EmptyState
          icon={<Disc3 size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title={
            filterMode === 'favorites'
              ? 'Nenhuma favorita marcada.'
              : searchQuery.trim()
                ? 'Nenhuma música encontrada.'
                : 'Nenhuma música anotada.'
          }
          subtitle={
            filterMode === 'all' && !searchQuery.trim()
              ? 'Adicione a primeira faixa para abrir o caderno de discos.'
              : undefined
          }
        />
      ) : (
        tracks.map((track, index) => {
          const trackNumber = String(index + 1).padStart(2, '0');
          const authorTone = track.author_role === 'partner_a' ? 'partnerA' : 'partnerB';

          return (
            <EditorialCard
              key={track.id}
              accentBorder={track.is_favorite}
              style={{ marginBottom: SPACING.md }}
            >
              <View style={styles.cardHeader}>
                <View style={[styles.row, { gap: SPACING.sm, flex: 1 }]}>
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                    {trackNumber}
                  </Text>
                  <Disc3
                    size={14}
                    color={track.is_favorite ? colors.accent : colors.textSecondary}
                    strokeWidth={ICON_STROKE_WIDTH}
                  />
                  {track.memory_date ? (
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                      {formatDateBr(track.memory_date)}
                    </Text>
                  ) : null}
                  <TagBadge label={track.author_display_name} tone={authorTone} />
                </View>

                <View style={styles.actionsRow}>
                  <Pressable
                    onPress={() => void handleToggleFavorite(track)}
                    accessibilityLabel={
                      track.is_favorite ? 'Remover dos favoritos' : 'Marcar como favorita'
                    }
                    style={({ pressed }) => [styles.iconAction, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Star
                      size={16}
                      color={track.is_favorite ? colors.accent : colors.textSecondary}
                      fill={track.is_favorite ? colors.accent : 'transparent'}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  </Pressable>

                  {track.link_url ? (
                    <Pressable
                      onPress={() => void handleOpenLink(track.link_url as string)}
                      accessibilityLabel="Abrir link da música"
                      style={({ pressed }) => [styles.iconAction, { opacity: pressed ? 0.6 : 1 }]}
                    >
                      <ExternalLink
                        size={16}
                        color={colors.textSecondary}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    </Pressable>
                  ) : null}

                  <Pressable
                    onPress={() => handleStartEdit(track)}
                    accessibilityLabel="Editar música"
                    style={({ pressed }) => [styles.iconAction, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Pencil
                      size={15}
                      color={colors.textSecondary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  </Pressable>

                  <Pressable
                    onPress={() => void handleDelete(track.id)}
                    accessibilityLabel="Remover música"
                    style={({ pressed }) => [styles.iconAction, { opacity: pressed ? 0.6 : 1 }]}
                  >
                    <Trash2
                      size={15}
                      color={colors.textMuted}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  </Pressable>
                </View>
              </View>

              <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: SPACING.sm }]}>
                {track.title}
              </Text>
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}>
                {track.artist}
              </Text>

              {track.why_note ? (
                <View
                  style={[
                    styles.noteBlock,
                    {
                      borderLeftColor: track.is_favorite ? colors.accent : colors.borderStrong,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.bodyEditorial,
                      styles.noteText,
                      { color: colors.textPrimary },
                    ]}
                  >
                    {track.why_note}
                  </Text>
                </View>
              ) : null}
            </EditorialCard>
          );
        })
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
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  iconAction: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  multilineInput: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  favoriteToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    height: 34,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  filterPill: {
    height: 34,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    minWidth: 140,
    maxWidth: 260,
    height: 34,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 0,
  },
  noteBlock: {
    marginTop: SPACING.md,
    paddingLeft: SPACING.md,
    borderLeftWidth: 2,
  },
  noteText: {
    fontFamily: FONTS.serifItalic,
  },
});
