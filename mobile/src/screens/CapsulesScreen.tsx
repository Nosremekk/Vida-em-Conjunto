import * as ImagePicker from 'expo-image-picker';
import { Image as ImageIcon, Lock, LockOpen, Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Capsule } from '../api/types';
import { realtime } from '../api/ws';
import { AudioPlayer, AudioRecorder, RecordedAudio } from '../components/AudioNoteControls';
import { AuthImage } from '../components/AuthImage';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  TagBadge,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatCountdown, formatShortDate, parseBrDateToIso } from '../utils/format';

export function CapsulesScreen() {
  const { colors } = useTheme();
  const [capsules, setCapsules] = useState<Capsule[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [teaser, setTeaser] = useState('');
  const [releaseDate, setReleaseDate] = useState('');
  const [payloadText, setPayloadText] = useState('');
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [recordedAudio, setRecordedAudio] = useState<RecordedAudio | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCapsules = useCallback(async () => {
    try {
      const list = await api.listCapsules();
      setCapsules(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar cápsulas.');
    }
  }, []);

  useEffect(() => {
    void loadCapsules();
  }, [loadCapsules]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'capsule.unlocked') {
        void loadCapsules();
      }
    });
  }, [loadCapsules]);

  const handlePickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets[0]) {
      setPickedUri(res.assets[0].uri);
    }
  };

  const handleCreate = async () => {
    if (!title.trim() || !releaseDate.trim()) {
      setError('Informe título e data de abertura (DD/MM/AAAA).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let photoUploadId: string | null = null;
      if (pickedUri) {
        const up = await api.uploadImage(pickedUri, 'capsule');
        photoUploadId = up.id;
      }
      let audioUploadId: string | null = null;
      if (recordedAudio) {
        const audioUp = await api.uploadAudio(
          recordedAudio.uri,
          recordedAudio.mimeType,
          recordedAudio.durationSec,
          { base64: recordedAudio.base64 },
        );
        audioUploadId = audioUp.id;
      }
      const normalizedDate = parseBrDateToIso(releaseDate);
      const isoRelease = normalizedDate.includes('T')
        ? normalizedDate
        : `${normalizedDate}T12:00:00.000Z`;
      await api.createCapsule({
        title: title.trim(),
        teaser: teaser.trim() || null,
        kind: photoUploadId ? 'photo' : 'message',
        release_at: isoRelease,
        payload_text: payloadText.trim() || null,
        photo_upload_id: photoUploadId,
        audio_upload_id: audioUploadId,
      });
      setTitle('');
      setTeaser('');
      setReleaseDate('');
      setPayloadText('');
      setPickedUri(null);
      setRecordedAudio(null);
      setShowForm(false);
      await loadCapsules();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao lacrar cápsula.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpen = async (capsuleId: string) => {
    setError(null);
    try {
      await api.openCapsule(capsuleId);
      await loadCapsules();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ainda não é possível abrir esta cápsula.');
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadCapsules();
    setRefreshing(false);
  };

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
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Cápsulas</Text>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Lacrar cápsula'}
          variant="secondary"
          icon={
            showForm ? undefined : (
              <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          onPress={() => setShowForm((v) => !v)}
        />
      </View>

      <ErrorBanner message={error} />

      {showForm ? (
        <EditorialCard style={{ marginTop: SPACING.md, marginBottom: SPACING.lg }}>
          <EditorialInput
            label="Título público"
            value={title}
            onChangeText={setTitle}
            placeholder=""
          />
          <EditorialInput
            label="Dica pública (opcional)"
            value={teaser}
            onChangeText={setTeaser}
            placeholder=""
          />
          <EditorialInput
            label="Data de abertura (DD/MM/AAAA)"
            value={releaseDate}
            onChangeText={setReleaseDate}
            mono
            placeholder=""
          />
          <EditorialInput
            label="Conteúdo privado (oculto até a data)"
            value={payloadText}
            onChangeText={setPayloadText}
            multiline
            placeholder=""
            style={{ minHeight: 96, textAlignVertical: 'top' }}
          />
          <View style={{ marginBottom: SPACING.md }}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: SPACING.xs }]}>
              NOTA DE VOZ (OPCIONAL)
            </Text>
            <AudioRecorder
              onRecorded={(audio) => setRecordedAudio(audio)}
              onClear={() => setRecordedAudio(null)}
              disabled={submitting}
            />
          </View>
          <View style={[styles.row, { gap: SPACING.sm }]}>
            <EditorialButton
              label={pickedUri ? 'Foto anexada' : 'Anexar foto'}
              variant="secondary"
              icon={<ImageIcon size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={handlePickPhoto}
            />
            <EditorialButton
              label={submitting ? 'Lacrando...' : 'Lacrar agora'}
              onPress={() => void handleCreate()}
              disabled={submitting}
            />
          </View>
        </EditorialCard>
      ) : null}

      <View style={{ marginTop: SPACING.lg }}>
        {capsules.length === 0 ? (
          <EmptyState
            icon={<Lock size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
            title="Nenhuma cápsula lacrada."
          />
        ) : (
          capsules.map((cap) => (
            <EditorialCard
              key={cap.id}
              dashed={!cap.is_unlocked}
              accentBorder={cap.is_unlocked}
              style={{ marginBottom: SPACING.md }}
            >
              <View style={styles.rowBetween}>
                <View style={[styles.row, { gap: SPACING.sm }]}>
                  {cap.is_unlocked ? (
                    <LockOpen size={16} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                  ) : (
                    <Lock size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                  )}
                  <TagBadge
                    label={cap.is_unlocked ? 'Liberada' : 'Lacrada'}
                    tone={cap.is_unlocked ? 'accent' : 'neutral'}
                  />
                </View>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                  {formatShortDate(cap.release_at)}
                </Text>
              </View>

              <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: SPACING.md }]}>
                {cap.title}
              </Text>
              {cap.teaser ? (
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 4 }]}>
                  {cap.teaser}
                </Text>
              ) : null}

              {!cap.is_unlocked ? (
                <View style={[styles.countdownBox, { borderColor: colors.border }]}>
                  <Text style={[TYPOGRAPHY.label, { color: colors.textMuted }]}>
                    ABERTURA EM
                  </Text>
                  <Text style={[TYPOGRAPHY.mono, { color: colors.textPrimary, marginTop: 2 }]}>
                    {formatCountdown(cap.seconds_remaining)}
                  </Text>
                </View>
              ) : (
                <View style={{ marginTop: SPACING.md }}>
                  <HairlineDivider style={{ marginBottom: SPACING.md }} />
                  {cap.photo_url ? (
                    <AuthImage
                      path={cap.photo_url}
                      style={[styles.photo, { borderColor: colors.border }]}
                    />
                  ) : null}
                  {cap.audio_url ? (
                    <View style={{ marginBottom: SPACING.md }}>
                      <AudioPlayer path={cap.audio_url} durationSec={cap.audio_duration_sec} />
                    </View>
                  ) : null}
                  {cap.payload_text ? (
                    <Text
                      style={[
                        TYPOGRAPHY.bodyEditorial,
                        { color: colors.textPrimary, marginBottom: SPACING.md },
                      ]}
                    >
                      {cap.payload_text}
                    </Text>
                  ) : null}
                  {!cap.opened_at ? (
                    <EditorialButton
                      label="Abrir cápsula"
                      onPress={() => void handleOpen(cap.id)}
                    />
                  ) : (
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                      ABERTA EM {formatShortDate(cap.opened_at)}
                    </Text>
                  )}
                </View>
              )}
            </EditorialCard>
          ))
        )}
      </View>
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
  countdownBox: {
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
  },
  photo: {
    width: '100%',
    height: 240,
    borderWidth: 1,
    borderRadius: RADII.image,
    marginBottom: SPACING.md,
  },
});
