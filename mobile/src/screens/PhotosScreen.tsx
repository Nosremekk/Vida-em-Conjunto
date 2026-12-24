import * as ImagePicker from 'expo-image-picker';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Feather,
  Image as ImageIcon,
  LockOpen,
  MapPin,
  Play,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { Photo, PhotoContextResponse, PhotoKindFilter, Place } from '../api/types';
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
} from '../components/EditorialPrimitives';
import { PhotoSlideshowModal } from '../components/PhotoSlideshowModal';
import { TagSelector } from '../components/TagSelector';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr, parseBrDateToIso } from '../utils/format';

type NavTarget = 'feed' | 'milestones' | 'places' | 'capsules';

interface PickedPhoto {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  base64?: string | null;
}

function extractExifDateBr(exif: Record<string, unknown> | null | undefined): string | null {
  if (!exif) return null;
  const raw = exif.DateTimeOriginal ?? exif.DateTimeDigitized ?? exif.DateTime;
  if (typeof raw !== 'string' || raw.length < 10) return null;
  const iso = raw.slice(0, 10).replace(/:/g, '-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return formatDateBr(iso);
}

const MONTH_NAMES_PT = [
  'JANEIRO',
  'FEVEREIRO',
  'MARÇO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
];

function formatMonthHeading(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-');
  const idx = Number(m) - 1;
  if (idx >= 0 && idx < 12 && y) {
    return `${MONTH_NAMES_PT[idx]} ${y}`;
  }
  return yyyyMm;
}

function todayBr(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${now.getFullYear()}`;
}

export function PhotosScreen({
  onNavigate,
}: {
  onNavigate?: (target: NavTarget) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const isDesktop = width > 768;
  const columns = isDesktop ? 4 : 3;

  const [photos, setPhotos] = useState<Photo[]>([]);
  const [tagsByPhoto, setTagsByPhoto] = useState<Record<string, string[]>>({});
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [kindFilter, setKindFilter] = useState<PhotoKindFilter>('photo');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [placeFilter, setPlaceFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [pickedPhoto, setPickedPhoto] = useState<PickedPhoto | null>(null);
  const [caption, setCaption] = useState('');
  const [takenDateBr, setTakenDateBr] = useState(todayBr());
  const [dateEditedByUser, setDateEditedByUser] = useState(false);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [shareToFeed, setShareToFeed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editDateBr, setEditDateBr] = useState('');
  const [editPlaceId, setEditPlaceId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [contextData, setContextData] = useState<PhotoContextResponse | null>(null);

  const [slideshowOpen, setSlideshowOpen] = useState(false);
  const [slideshowPhotos, setSlideshowPhotos] = useState<Photo[]>([]);

  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const cacheKey = `photos_${kindFilter}_${onlyFavorites ? 'fav' : 'all'}_${placeFilter ?? 'all'}`;
    try {
      const [photoList, placeList] = await Promise.all([
        api.listPhotos({
          kind: kindFilter,
          place_id: placeFilter ?? undefined,
          favorite: onlyFavorites || undefined,
          q: searchQuery.trim() || undefined,
          limit: 150,
        }),
        api.listPlaces(),
      ]);
      setPhotos(photoList);
      setPlaces(placeList);
      setOfflineMode(false);
      setError(null);
      if (!searchQuery.trim()) {
        await setCached(cacheKey, photoList.slice(0, 30));
      }
      const photoIds = photoList.map((p) => p.id);
      const [tagsBatchRes, allTagsRes] = await Promise.allSettled([
        photoIds.length > 0
          ? api.getTagsByEntities('photo', photoIds)
          : Promise.resolve({} as Record<string, string[]>),
        api.listTags(),
      ]);
      if (tagsBatchRes.status === 'fulfilled') {
        setTagsByPhoto(tagsBatchRes.value);
      }
      if (allTagsRes.status === 'fulfilled') {
        setAvailableTags(allTagsRes.value.map((t) => t.tag));
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<Photo[]>(cacheKey);
        if (cached) {
          setPhotos(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar fotos.');
    }
  }, [kindFilter, onlyFavorites, placeFilter, searchQuery]);

  const handleToggleFavorite = async (photo: Photo) => {
    setError(null);
    try {
      const updated = await api.updatePhoto(photo.id, { is_favorite: !photo.is_favorite });
      setPhotos((prev) =>
        onlyFavorites && !updated.is_favorite
          ? prev.filter((p) => p.id !== photo.id)
          : prev.map((p) => (p.id === photo.id ? updated : p)),
      );
      if (onlyFavorites && !updated.is_favorite) {
        setViewerIndex(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar favorito.');
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'photos.updated') {
        void loadData();
      }
    });
  }, [loadData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const activePhoto = viewerIndex !== null ? (photos[viewerIndex] ?? null) : null;

  useEffect(() => {
    if (!activePhoto) {
      setContextData(null);
      return;
    }
    setEditCaption(activePhoto.caption ?? '');
    setEditDateBr(formatDateBr(activePhoto.taken_date));
    setEditPlaceId(activePhoto.place_id);
    api
      .getPhotoContext(activePhoto.id)
      .then(setContextData)
      .catch(() => setContextData(null));
  }, [activePhoto]);

  useEffect(() => {
    if (viewerIndex === null || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') {
        setViewerIndex(null);
      } else if (e.key === 'ArrowRight') {
        setViewerIndex((i) => (i !== null && i + 1 < photos.length ? i + 1 : i));
      } else if (e.key === 'ArrowLeft') {
        setViewerIndex((i) => (i !== null && i > 0 ? i - 1 : i));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewerIndex, photos.length]);

  const handlePickPhoto = async () => {
    setFormError(null);
    setError(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setFormError('Permissão para acessar a galeria negada.');
          return;
        }
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        exif: true,
        base64: Platform.OS !== 'web',
      });
      if (res.canceled || !res.assets || !res.assets[0]) {
        return;
      }
      const asset = res.assets[0];
      if (!asset.uri) {
        setFormError('Não foi possível ler o arquivo selecionado.');
        return;
      }
      setPickedPhoto({
        uri: asset.uri,
        fileName: asset.fileName ?? null,
        mimeType: asset.mimeType ?? null,
        base64: asset.base64 ?? null,
      });
      const exifBr = extractExifDateBr(asset.exif);
      if (exifBr && !dateEditedByUser) {
        setTakenDateBr(exifBr);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erro desconhecido';
      setFormError(`Não foi possível selecionar a imagem (${detail}).`);
    }
  };

  const handleCreatePhoto = async () => {
    if (!pickedPhoto) {
      setFormError('Escolha uma foto primeiro.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    setError(null);
    setStatusMsg(null);
    try {
      const uploaded = await api.uploadImage(
        pickedPhoto.uri,
        'post',
        pickedPhoto.fileName ?? 'photo.jpg',
        pickedPhoto.mimeType ?? 'image/jpeg',
        { base64: pickedPhoto.base64 },
      );
      if (!uploaded?.id) {
        throw new Error('O servidor não retornou o identificador da imagem.');
      }

      let finalDate: string | undefined;
      if (!dateEditedByUser && uploaded.exif_date) {
        finalDate = uploaded.exif_date;
      } else if (takenDateBr.trim()) {
        const parsed = parseBrDateToIso(takenDateBr);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(parsed)) {
          setFormError('Data inválida. Use o formato DD/MM/AAAA.');
          return;
        }
        finalDate = parsed;
      } else {
        finalDate = uploaded.exif_date ?? undefined;
      }

      await api.createPhoto({
        upload_id: uploaded.id,
        caption: caption.trim() || null,
        taken_date: finalDate,
        kind: 'photo',
        place_id: selectedPlaceId,
        share_to_feed: shareToFeed,
      });
      setPickedPhoto(null);
      setCaption('');
      setTakenDateBr(todayBr());
      setDateEditedByUser(false);
      setSelectedPlaceId(null);
      setShareToFeed(false);
      setShowForm(false);
      setStatusMsg('Foto adicionada ao álbum.');
      await loadData();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else if (err instanceof Error && err.message) {
        setFormError(`Erro ao enviar foto: ${err.message}`);
      } else {
        setFormError('Erro ao enviar foto. Verifique a conexão e tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveViewerEdit = async () => {
    if (!activePhoto) return;
    setSavingEdit(true);
    setError(null);
    try {
      await api.updatePhoto(activePhoto.id, {
        caption: editCaption.trim() || null,
        taken_date: parseBrDateToIso(editDateBr),
        place_id: editPlaceId,
      });
      setStatusMsg('Foto atualizada.');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar foto.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteActivePhoto = async () => {
    if (!activePhoto) return;
    setError(null);
    try {
      await api.deletePhoto(activePhoto.id);
      setViewerIndex(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover foto.');
    }
  };

  const handleOpenSlide = async () => {
    setError(null);
    try {
      const mems = await api.listPhotoMemories({
        kind: kindFilter,
        place_id: placeFilter ?? undefined,
        favorite: onlyFavorites || undefined,
        limit: 20,
      });
      const list = mems.length > 0 ? mems : photos;
      if (list.length === 0) {
        setError('Nenhuma foto disponível para o modo Slide.');
        return;
      }
      setSlideshowPhotos(list);
      setSlideshowOpen(true);
    } catch {
      if (photos.length > 0) {
        setSlideshowPhotos(photos);
        setSlideshowOpen(true);
      }
    }
  };

  // Lugares que têm fotos vinculadas (para chips de filtro)
  const linkedPlaces = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of photos) {
      if (p.place_id && p.place_name) {
        map.set(p.place_id, p.place_name);
      }
    }
    if (placeFilter && !map.has(placeFilter)) {
      const found = places.find((pl) => pl.id === placeFilter);
      if (found) map.set(found.id, found.name);
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [photos, placeFilter, places]);

  // Agrupamento por mês/ano (YYYY-MM) mantendo o índice original em `photos`
  const groupedByMonth = useMemo(() => {
    const groups: { monthKey: string; items: { photo: Photo; globalIndex: number }[] }[] = [];
    const byKey = new Map<string, { photo: Photo; globalIndex: number }[]>();
    photos.forEach((photo, idx) => {
      const key = photo.taken_date.slice(0, 7);
      let list = byKey.get(key);
      if (!list) {
        list = [];
        byKey.set(key, list);
        groups.push({ monthKey: key, items: list });
      }
      list.push({ photo, globalIndex: idx });
    });
    return groups;
  }, [photos]);

  const hasContext = Boolean(
    contextData &&
      (contextData.posts.length > 0 ||
        contextData.milestones.length > 0 ||
        contextData.places.length > 0 ||
        contextData.capsules.length > 0),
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
      <View style={styles.rowBetween}>
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Fotos</Text>
        <View style={[styles.row, { gap: SPACING.sm }]}>
          <EditorialButton
            label="Slide"
            variant="secondary"
            icon={<Play size={14} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => void handleOpenSlide()}
          />
          <EditorialButton
            label={showForm ? 'Fechar' : 'Nova foto'}
            variant="secondary"
            icon={
              showForm ? undefined : (
                <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              )
            }
            onPress={() => setShowForm((v) => !v)}
          />
        </View>
      </View>

      <View style={{ marginTop: SPACING.md }}>
        <OfflineBanner visible={offlineMode} />
        <ErrorBanner message={error} />
        <StatusBanner message={statusMsg} />
      </View>

      {showForm ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <View style={[styles.row, { gap: SPACING.sm, marginBottom: SPACING.md }]}>
            <EditorialButton
              label={pickedPhoto ? 'Trocar imagem' : 'Escolher imagem'}
              variant="secondary"
              icon={<ImageIcon size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => void handlePickPhoto()}
            />
            {pickedPhoto ? (
              <EditorialButton
                label="Remover"
                variant="ghost"
                onPress={() => {
                  setPickedPhoto(null);
                  setFormError(null);
                }}
              />
            ) : null}
          </View>

          {pickedPhoto ? (
            <View
              style={[
                styles.previewWrap,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
            >
              <Image
                source={{ uri: pickedPhoto.uri }}
                style={styles.previewImage}
                resizeMode="contain"
              />
            </View>
          ) : null}

          <EditorialInput
            label="Descrição (opcional)"
            value={caption}
            onChangeText={setCaption}
            placeholder=""
          />
          <EditorialInput
            label="Data (DD/MM/AAAA)"
            value={takenDateBr}
            onChangeText={(val) => {
              setTakenDateBr(val);
              setDateEditedByUser(true);
            }}
            mono
            placeholder=""
          />

          {places.length > 0 ? (
            <View style={{ marginBottom: SPACING.md }}>
              <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
                LUGAR (OPCIONAL)
              </Text>
              <View style={[styles.row, { gap: SPACING.xs }]}>
                <Pressable
                  onPress={() => setSelectedPlaceId(null)}
                  style={[
                    styles.pill,
                    {
                      borderColor: selectedPlaceId === null ? colors.accent : colors.border,
                      backgroundColor:
                        selectedPlaceId === null ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>NENHUM</Text>
                </Pressable>
                {places.slice(0, 12).map((pl) => (
                  <Pressable
                    key={pl.id}
                    onPress={() => setSelectedPlaceId(pl.id)}
                    style={[
                      styles.pill,
                      {
                        borderColor: selectedPlaceId === pl.id ? colors.accent : colors.border,
                        backgroundColor:
                          selectedPlaceId === pl.id ? colors.accentSoft : colors.surface,
                      },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                      {pl.name.toUpperCase()}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          <Pressable
            onPress={() => setShareToFeed((v) => !v)}
            style={styles.toggleRow}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: shareToFeed ? colors.accent : colors.borderStrong,
                  backgroundColor: shareToFeed ? colors.accent : 'transparent',
                },
              ]}
            />
            <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
              Publicar também no Diário
            </Text>
          </Pressable>

          <ErrorBanner message={formError} />

          <View style={[styles.row, { gap: SPACING.sm }]}>
            <EditorialButton
              label={submitting ? 'Enviando...' : 'Salvar foto'}
              disabled={submitting}
              onPress={() => void handleCreatePhoto()}
            />
            {formError && pickedPhoto && !submitting ? (
              <EditorialButton
                label="Tentar novamente"
                variant="secondary"
                onPress={() => void handleCreatePhoto()}
              />
            ) : null}
          </View>
        </EditorialCard>
      ) : null}

      {/* Filtros */}
      <View style={[styles.filterBar, { marginBottom: SPACING.sm }]}>
        <View style={[styles.row, { gap: SPACING.xs }]}>
          {(['photo', 'sketch', 'all'] as const).map((k) => (
            <Pressable
              key={k}
              onPress={() => setKindFilter(k)}
              style={[
                styles.filterPill,
                {
                  borderColor: kindFilter === k ? colors.borderStrong : colors.border,
                  backgroundColor: kindFilter === k ? colors.surface : 'transparent',
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>
                {k === 'photo' ? 'FOTOS' : k === 'sketch' ? 'RABISCOS' : 'TUDO'}
              </Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => setOnlyFavorites((v) => !v)}
            style={[
              styles.filterPill,
              {
                borderColor: onlyFavorites ? colors.accent : colors.border,
                backgroundColor: onlyFavorites ? colors.accentSoft : 'transparent',
              },
            ]}
          >
            <View style={[styles.row, { gap: 4 }]}>
              <Star
                size={12}
                color={onlyFavorites ? colors.accent : colors.textSecondary}
                fill={onlyFavorites ? colors.accent : 'transparent'}
                strokeWidth={ICON_STROKE_WIDTH}
              />
              <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>FAVORITOS</Text>
            </View>
          </Pressable>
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

      {linkedPlaces.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: SPACING.md }}
          contentContainerStyle={{ gap: SPACING.xs }}
        >
          <Pressable
            onPress={() => setPlaceFilter(null)}
            style={[
              styles.pill,
              {
                borderColor: placeFilter === null ? colors.accent : colors.border,
                backgroundColor: placeFilter === null ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
              TODOS OS LUGARES
            </Text>
          </Pressable>
          {linkedPlaces.map((pl) => (
            <Pressable
              key={pl.id}
              onPress={() => setPlaceFilter(pl.id)}
              style={[
                styles.pill,
                {
                  borderColor: placeFilter === pl.id ? colors.accent : colors.border,
                  backgroundColor: placeFilter === pl.id ? colors.accentSoft : colors.surface,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                {pl.name.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* Grade de álbum */}
      {photos.length === 0 ? (
        <EmptyState
          icon={<ImageIcon size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhuma foto ainda."
        />
      ) : (
        groupedByMonth.map((group) => (
          <View key={group.monthKey} style={{ marginBottom: SPACING.xl }}>
            <View style={[styles.monthHeader, { borderBottomColor: colors.border }]}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                {formatMonthHeading(group.monthKey)}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                {group.items.length}
              </Text>
            </View>
            <View style={styles.grid}>
              {group.items.map(({ photo, globalIndex }) => (
                <Pressable
                  key={photo.id}
                  onPress={() => setViewerIndex(globalIndex)}
                  style={[
                    styles.thumbCell,
                    {
                      width: `${100 / columns}%`,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.thumbFrame,
                      { borderColor: colors.border, backgroundColor: colors.surface },
                    ]}
                  >
                    <AuthImage
                      path={photo.thumb_url}
                      resizeMode={photo.kind === 'sketch' ? 'contain' : 'cover'}
                      style={styles.thumbImg}
                    />
                    {photo.is_favorite ? (
                      <View
                        style={[
                          styles.favCorner,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <Star
                          size={11}
                          color={colors.accent}
                          fill={colors.accent}
                          strokeWidth={ICON_STROKE_WIDTH}
                        />
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        ))
      )}

      {/* Visualizador + Nesse mesmo dia */}
      <Modal
        visible={activePhoto !== null}
        animationType="fade"
        onRequestClose={() => setViewerIndex(null)}
      >
        <View style={[styles.viewerRoot, { backgroundColor: colors.bg }]}>
          <View style={[styles.viewerTopBar, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
              {viewerIndex !== null ? `${viewerIndex + 1}/${photos.length}` : ''}
              {activePhoto ? ` · ${formatDateBr(activePhoto.taken_date)}` : ''}
            </Text>
            <View style={[styles.row, { gap: SPACING.sm }]}>
              {activePhoto ? (
                <Pressable
                  onPress={() => void handleToggleFavorite(activePhoto)}
                  style={styles.navIconBtn}
                  accessibilityLabel={activePhoto.is_favorite ? 'Remover favorito' : 'Favoritar'}
                >
                  <Star
                    size={18}
                    color={activePhoto.is_favorite ? colors.accent : colors.textSecondary}
                    fill={activePhoto.is_favorite ? colors.accent : 'transparent'}
                    strokeWidth={ICON_STROKE_WIDTH}
                  />
                </Pressable>
              ) : null}
              <Pressable
                disabled={viewerIndex === null || viewerIndex <= 0}
                onPress={() => setViewerIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                style={[styles.navIconBtn, { opacity: viewerIndex && viewerIndex > 0 ? 1 : 0.35 }]}
              >
                <ChevronLeft size={18} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
              <Pressable
                disabled={viewerIndex === null || viewerIndex >= photos.length - 1}
                onPress={() =>
                  setViewerIndex((i) => (i !== null && i + 1 < photos.length ? i + 1 : i))
                }
                style={[
                  styles.navIconBtn,
                  { opacity: viewerIndex !== null && viewerIndex < photos.length - 1 ? 1 : 0.35 },
                ]}
              >
                <ChevronRight size={18} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
              <Pressable onPress={() => setViewerIndex(null)} style={styles.navIconBtn}>
                <X size={20} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
            </View>
          </View>

          <ScrollView contentContainerStyle={styles.viewerBody}>
            {activePhoto ? (
              <>
                <AuthImage
                  path={activePhoto.url}
                  resizeMode="contain"
                  style={[
                    styles.viewerImage,
                    { borderColor: colors.border, backgroundColor: colors.surface },
                  ]}
                />

                <EditorialCard style={{ marginTop: SPACING.lg }}>
                  <EditorialInput
                    label="Descrição"
                    value={editCaption}
                    onChangeText={setEditCaption}
                    placeholder=""
                  />
                  <EditorialInput
                    label="Data (DD/MM/AAAA)"
                    value={editDateBr}
                    onChangeText={setEditDateBr}
                    mono
                    placeholder=""
                  />

                  {places.length > 0 ? (
                    <View style={{ marginBottom: SPACING.md }}>
                      <Text
                        style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}
                      >
                        LUGAR
                      </Text>
                      <View style={[styles.row, { gap: SPACING.xs }]}>
                        <Pressable
                          onPress={() => setEditPlaceId(null)}
                          style={[
                            styles.pill,
                            {
                              borderColor: editPlaceId === null ? colors.accent : colors.border,
                              backgroundColor:
                                editPlaceId === null ? colors.accentSoft : colors.surface,
                            },
                          ]}
                        >
                          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                            NENHUM
                          </Text>
                        </Pressable>
                        {places.slice(0, 12).map((pl) => (
                          <Pressable
                            key={pl.id}
                            onPress={() => setEditPlaceId(pl.id)}
                            style={[
                              styles.pill,
                              {
                                borderColor: editPlaceId === pl.id ? colors.accent : colors.border,
                                backgroundColor:
                                  editPlaceId === pl.id ? colors.accentSoft : colors.surface,
                              },
                            ]}
                          >
                            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                              {pl.name.toUpperCase()}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : null}

                  <View style={{ marginBottom: SPACING.md }}>
                    <Text
                      style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}
                    >
                      ETIQUETAS
                    </Text>
                    <TagSelector
                      entityType="photo"
                      entityId={activePhoto.id}
                      initialTags={tagsByPhoto[activePhoto.id] ?? []}
                      availableTags={availableTags}
                      onChange={(nextTags) => {
                        setTagsByPhoto((prev) => ({ ...prev, [activePhoto.id]: nextTags }));
                        setAvailableTags((prev) => {
                          const merged = new Set([...prev, ...nextTags]);
                          return Array.from(merged);
                        });
                      }}
                    />
                  </View>

                  <View style={styles.rowBetween}>
                    <EditorialButton
                      label={savingEdit ? 'Salvando...' : 'Salvar'}
                      disabled={savingEdit}
                      onPress={() => void handleSaveViewerEdit()}
                    />
                    <EditorialButton
                      label="Apagar"
                      variant="secondary"
                      icon={
                        <Trash2 size={15} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                      }
                      onPress={() => void handleDeleteActivePhoto()}
                    />
                  </View>
                </EditorialCard>

                {hasContext && contextData ? (
                  <EditorialCard style={{ marginTop: SPACING.md }}>
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
                      NESSE MESMO DIA · {formatDateBr(contextData.taken_date)}
                    </Text>
                    <HairlineDivider style={{ marginVertical: SPACING.sm }} />

                    {contextData.posts.map((item) => (
                      <Pressable
                        key={`p-${item.id}`}
                        onPress={() => {
                          setViewerIndex(null);
                          onNavigate?.('feed');
                        }}
                        style={[styles.ctxRow, { borderBottomColor: colors.border }]}
                      >
                        <Feather size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                        <View style={{ flex: 1 }}>
                          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
                            {item.title}
                          </Text>
                          {item.snippet ? (
                            <Text
                              style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, fontSize: 13 }]}
                              numberOfLines={2}
                            >
                              {item.snippet}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ))}

                    {contextData.milestones.map((item) => (
                      <Pressable
                        key={`m-${item.id}`}
                        onPress={() => {
                          setViewerIndex(null);
                          onNavigate?.('milestones');
                        }}
                        style={[styles.ctxRow, { borderBottomColor: colors.border }]}
                      >
                        <Calendar size={14} color={colors.partnerA} strokeWidth={ICON_STROKE_WIDTH} />
                        <View style={{ flex: 1 }}>
                          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
                            {item.title}
                          </Text>
                          {item.snippet ? (
                            <Text
                              style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, fontSize: 13 }]}
                            >
                              {item.snippet}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ))}

                    {contextData.places.map((item) => (
                      <Pressable
                        key={`pl-${item.id}`}
                        onPress={() => {
                          setViewerIndex(null);
                          onNavigate?.('places');
                        }}
                        style={[styles.ctxRow, { borderBottomColor: colors.border }]}
                      >
                        <MapPin size={14} color={colors.partnerB} strokeWidth={ICON_STROKE_WIDTH} />
                        <View style={{ flex: 1 }}>
                          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
                            {item.title}
                          </Text>
                          {item.snippet ? (
                            <Text
                              style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, fontSize: 13 }]}
                            >
                              {item.snippet}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ))}

                    {contextData.capsules.map((item) => (
                      <Pressable
                        key={`c-${item.id}`}
                        onPress={() => {
                          setViewerIndex(null);
                          onNavigate?.('capsules');
                        }}
                        style={[styles.ctxRow, { borderBottomColor: colors.border }]}
                      >
                        <LockOpen size={14} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                        <View style={{ flex: 1 }}>
                          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
                            {item.title}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </EditorialCard>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      <PhotoSlideshowModal
        visible={slideshowOpen}
        photos={slideshowPhotos}
        onClose={() => setSlideshowOpen(false)}
      />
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
    flexWrap: 'wrap',
  },
  pill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 4,
    marginBottom: SPACING.md,
  },
  checkbox: {
    width: 14,
    height: 14,
    borderWidth: 1,
    borderRadius: 2,
  },
  previewWrap: {
    width: '100%',
    height: 200,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
    marginBottom: SPACING.md,
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingBottom: 6,
    marginBottom: SPACING.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -3,
  },
  thumbCell: {
    padding: 3,
  },
  thumbFrame: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
    position: 'relative',
  },
  favCorner: {
    position: 'absolute',
    top: 5,
    right: 5,
    borderWidth: 1,
    borderRadius: RADII.badge,
    padding: 3,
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
    maxWidth: 220,
    height: 34,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 0,
  },
  thumbImg: {
    width: '100%',
    height: '100%',
  },
  viewerRoot: {
    flex: 1,
  },
  viewerTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.screen,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
  },
  navIconBtn: {
    padding: 6,
  },
  viewerBody: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH + SPACING.screen * 2,
    alignSelf: 'center',
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xxxl,
  },
  viewerImage: {
    width: '100%',
    height: 360,
    borderWidth: 1,
    borderRadius: RADII.image,
  },
  ctxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
});
