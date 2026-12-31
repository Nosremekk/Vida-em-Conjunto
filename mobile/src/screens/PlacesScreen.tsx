import * as ImagePicker from 'expo-image-picker';
import { Image as ImageIcon, MapPin, Pencil, Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { Place, PlaceCategory, PlaceStatus, UserPublic } from '../api/types';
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
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr, formatRating, parseBrDateToIso } from '../utils/format';

function todayLocalIso(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

interface PickedPhoto {
  uri: string;
  fileName?: string | null;
  mimeType?: string | null;
  base64?: string | null;
}

const CATEGORY_LABELS: Record<PlaceCategory, string> = {
  restaurante: 'Restaurante',
  cafe: 'Café',
  parque: 'Parque',
  viagem: 'Viagem',
  outro: 'Outro',
};

export function PlacesScreen({ currentUser }: { currentUser: UserPublic }) {
  const { colors } = useTheme();
  const [places, setPlaces] = useState<Place[]>([]);
  const [partner, setPartner] = useState<UserPublic | null>(null);
  const [filterStatus, setFilterStatus] = useState<PlaceStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('restaurante');
  const [locationText, setLocationText] = useState('');
  const [status, setStatus] = useState<PlaceStatus>('quero_ir');
  const [visitDateBr, setVisitDateBr] = useState('');
  const [pickedPhoto, setPickedPhoto] = useState<PickedPhoto | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [myRating, setMyRating] = useState('');
  const [myNotes, setMyNotes] = useState('');

  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadPlaces = useCallback(async () => {
    const cacheKey = `places_${filterStatus}`;
    try {
      const [list, meRes] = await Promise.all([
        api.listPlaces({
          status: filterStatus === 'all' ? undefined : filterStatus,
          q: searchQuery.trim() || undefined,
        }),
        api.getMe().catch(() => null),
      ]);
      setPlaces(list);
      if (meRes) setPartner(meRes.partner);
      setOfflineMode(false);
      setError(null);
      if (!searchQuery.trim()) {
        await setCached(cacheKey, list.slice(0, 25));
      }
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<Place[]>(cacheKey);
        if (cached) {
          setPlaces(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar lugares.');
    }
  }, [filterStatus, searchQuery]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadPlaces();
    setRefreshing(false);
  };

  useEffect(() => {
    void loadPlaces();
  }, [loadPlaces]);

  const handlePickPhoto = async () => {
    setError(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setError('Permissão para acessar a galeria negada.');
          return;
        }
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        base64: Platform.OS !== 'web',
      });
      if (res.canceled || !res.assets || !res.assets[0]) {
        return;
      }
      const asset = res.assets[0];
      if (!asset.uri) {
        setError('Não foi possível ler o arquivo selecionado.');
        return;
      }
      setPickedPhoto({
        uri: asset.uri,
        fileName: asset.fileName ?? null,
        mimeType: asset.mimeType ?? null,
        base64: asset.base64 ?? null,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erro desconhecido';
      setError(`Não foi possível selecionar a imagem (${detail}).`);
    }
  };

  const handleCreate = async () => {
    if (!name.trim()) {
      setError('Informe o nome do lugar.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      let photoUploadId: string | null = null;
      if (pickedPhoto) {
        const up = await api.uploadImage(
          pickedPhoto.uri,
          'post',
          pickedPhoto.fileName ?? 'lugar.jpg',
          pickedPhoto.mimeType ?? 'image/jpeg',
          { base64: pickedPhoto.base64 },
        );
        if (!up?.id) {
          throw new Error('O servidor não retornou o identificador da imagem.');
        }
        photoUploadId = up.id;
      }
      let resolvedDate: string | null = null;
      if (visitDateBr.trim()) {
        const parsedDate = parseBrDateToIso(visitDateBr);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(parsedDate)) {
          setError('Data inválida. Use o formato DD/MM/AAAA.');
          return;
        }
        resolvedDate = parsedDate;
      } else if (status === 'fomos') {
        resolvedDate = todayLocalIso();
      }

      if (editingPlaceId) {
        await api.updatePlace(editingPlaceId, {
          name: name.trim(),
          category,
          location_text: locationText.trim() || null,
          status,
          visit_date: resolvedDate,
          ...(photoUploadId ? { photo_upload_id: photoUploadId } : {}),
        });
        setStatusMsg('Lugar atualizado.');
      } else {
        await api.createPlace({
          name: name.trim(),
          category,
          location_text: locationText.trim() || null,
          status,
          visit_date: resolvedDate,
          photo_upload_id: photoUploadId,
        });
        setStatusMsg('Lugar adicionado ao caderno.');
      }
      setName('');
      setLocationText('');
      setVisitDateBr('');
      setPickedPhoto(null);
      setEditingPlaceId(null);
      setShowForm(false);
      await loadPlaces();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar lugar.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleVisited = async (place: Place) => {
    const next: PlaceStatus = place.status === 'quero_ir' ? 'fomos' : 'quero_ir';
    try {
      await api.updatePlace(place.id, {
        status: next,
        visit_date: next === 'fomos' ? place.visit_date || todayLocalIso() : null,
      });
      await loadPlaces();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao alterar status.');
    }
  };

  const startReview = (place: Place) => {
    setEditingId(place.id);
    const r = currentUser.role === 'partner_a' ? place.rating_a : place.rating_b;
    const n = currentUser.role === 'partner_a' ? place.notes_a : place.notes_b;
    setMyRating(r !== null ? String(r) : '');
    setMyNotes(n ?? '');
  };

  const handleSaveReview = async (placeId: string) => {
    const parsed = myRating.trim() === '' ? null : Number(myRating.replace(',', '.'));
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 0 || parsed > 10)) {
      setError('A nota deve estar entre 0 e 10.');
      return;
    }
    setError(null);
    try {
      const patch =
        currentUser.role === 'partner_a'
          ? { rating_a: parsed, notes_a: myNotes.trim() || null }
          : { rating_b: parsed, notes_b: myNotes.trim() || null };
      await api.updatePlace(placeId, patch);
      setEditingId(null);
      setStatusMsg('Avaliação registrada.');
      await loadPlaces();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar avaliação.');
    }
  };

  const startEditPlace = (place: Place) => {
    setEditingPlaceId(place.id);
    setName(place.name);
    setCategory(place.category);
    setLocationText(place.location_text ?? '');
    setStatus(place.status);
    setVisitDateBr(place.visit_date ? formatDateBr(place.visit_date) : '');
    setPickedPhoto(null);
    setShowForm(true);
  };

  const partnerAName =
    (currentUser.role === 'partner_a' ? currentUser.display_name : partner?.display_name) ?? 'Você';
  const partnerBName =
    (currentUser.role === 'partner_b' ? currentUser.display_name : partner?.display_name) ??
    'Parceiro';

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
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Lugares</Text>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Novo lugar'}
          variant="secondary"
          icon={
            showForm ? undefined : (
              <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          onPress={() => {
            if (showForm) {
              setEditingPlaceId(null);
              setName('');
              setLocationText('');
              setVisitDateBr('');
              setPickedPhoto(null);
            }
            setShowForm((v) => !v);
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
          <EditorialInput
            label="Nome do lugar"
            value={name}
            onChangeText={setName}
            placeholder=""
          />
          <EditorialInput
            label="Bairro / Cidade (opcional)"
            value={locationText}
            onChangeText={setLocationText}
            placeholder=""
          />
          <EditorialInput
            label="Data da visita (DD/MM/AAAA, opcional)"
            value={visitDateBr}
            onChangeText={setVisitDateBr}
            mono
            placeholder=""
          />
          <View style={[styles.row, { gap: SPACING.xs, marginBottom: SPACING.md }]}>
            {(['restaurante', 'cafe', 'parque', 'viagem', 'outro'] as PlaceCategory[]).map((c) => (
              <Pressable
                key={c}
                onPress={() => setCategory(c)}
                style={[
                  styles.pill,
                  {
                    borderColor: category === c ? colors.accent : colors.border,
                    backgroundColor: category === c ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {CATEGORY_LABELS[c].toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={[styles.row, { gap: SPACING.sm, marginBottom: SPACING.md }]}>
            {(['quero_ir', 'fomos'] as PlaceStatus[]).map((st) => (
              <Pressable
                key={st}
                onPress={() => setStatus(st)}
                style={[
                  styles.pill,
                  {
                    borderColor: status === st ? colors.accent : colors.border,
                    backgroundColor: status === st ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {st === 'quero_ir' ? 'QUERO IR' : 'FOMOS'}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={[styles.row, { gap: SPACING.sm }]}>
            <EditorialButton
              label={pickedPhoto ? 'Foto anexada' : 'Foto'}
              variant="secondary"
              icon={<ImageIcon size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => void handlePickPhoto()}
            />
            <EditorialButton
              label={submitting ? 'Salvando...' : 'Salvar lugar'}
              disabled={submitting}
              onPress={() => void handleCreate()}
            />
          </View>
        </EditorialCard>
      ) : null}

      <View style={[styles.filterBar, { marginBottom: SPACING.md }]}>
        <View style={[styles.row, { gap: SPACING.xs }]}>
          {(['all', 'quero_ir', 'fomos'] as const).map((st) => (
            <Pressable
              key={st}
              onPress={() => setFilterStatus(st)}
              style={[
                styles.filterPill,
                {
                  borderColor: filterStatus === st ? colors.borderStrong : colors.border,
                  backgroundColor: filterStatus === st ? colors.surface : 'transparent',
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>
                {st === 'all' ? 'TODOS' : st === 'quero_ir' ? 'QUERO IR' : 'FOMOS'}
              </Text>
            </Pressable>
          ))}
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

      {places.length === 0 ? (
        <EmptyState
          icon={<MapPin size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhum lugar anotado."
        />
      ) : (
        places.map((p) => (
          <EditorialCard key={p.id} style={{ marginBottom: SPACING.md }}>
            <View style={styles.rowBetween}>
              <View style={[styles.row, { gap: SPACING.sm }]}>
                <Pressable onPress={() => void handleToggleVisited(p)}>
                  <TagBadge
                    label={p.status === 'fomos' ? 'Fomos' : 'Quero ir'}
                    tone={p.status === 'fomos' ? 'success' : 'accent'}
                  />
                </Pressable>
                <TagBadge label={CATEGORY_LABELS[p.category]} />
              </View>
              <View style={[styles.row, { gap: SPACING.sm }]}>
                {p.visit_date ? (
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                    {formatDateBr(p.visit_date)}
                  </Text>
                ) : null}
                <Pressable onPress={() => startEditPlace(p)} accessibilityLabel="Editar lugar">
                  <Pencil size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                </Pressable>
              </View>
            </View>

            {p.photo_url ? (
              <AuthImage
                path={p.photo_url}
                style={[styles.photo, { borderColor: colors.border }]}
              />
            ) : null}

            <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: SPACING.sm }]}>
              {p.name}
            </Text>
            {p.location_text ? (
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}>
                {p.location_text}
              </Text>
            ) : null}

            <View style={[styles.scoresRow, { borderColor: colors.border }]}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
                {partnerAName.toUpperCase()} {formatRating(p.rating_a)}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
                {partnerBName.toUpperCase()} {formatRating(p.rating_b)}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary, fontWeight: '600' }]}>
                MÉDIA {formatRating(p.rating_avg)}
              </Text>
            </View>

            {p.notes_a ? (
              <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 6 }]}>
                {partnerAName}: {p.notes_a}
              </Text>
            ) : null}
            {p.notes_b ? (
              <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary, marginTop: 4 }]}>
                {partnerBName}: {p.notes_b}
              </Text>
            ) : null}

            <HairlineDivider style={{ marginVertical: SPACING.md }} />

            {editingId === p.id ? (
              <View>
                <EditorialInput
                  label="Sua nota (0 a 10)"
                  value={myRating}
                  onChangeText={setMyRating}
                  keyboardType="decimal-pad"
                  mono
                />
                <EditorialInput
                  label="Suas anotações"
                  value={myNotes}
                  onChangeText={setMyNotes}
                  multiline
                />
                <View style={[styles.row, { gap: SPACING.sm }]}>
                  <EditorialButton label="Salvar" onPress={() => void handleSaveReview(p.id)} />
                  <EditorialButton
                    label="Cancelar"
                    variant="secondary"
                    onPress={() => setEditingId(null)}
                  />
                </View>
              </View>
            ) : (
              <EditorialButton
                label="Avaliar e anotar"
                variant="secondary"
                onPress={() => startReview(p)}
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
    flexWrap: 'wrap',
  },
  pill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 5,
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
  photo: {
    width: '100%',
    height: 200,
    borderWidth: 1,
    borderRadius: RADII.image,
    marginTop: SPACING.md,
  },
  scoresRow: {
    flexDirection: 'row',
    gap: SPACING.lg,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
  },
});
