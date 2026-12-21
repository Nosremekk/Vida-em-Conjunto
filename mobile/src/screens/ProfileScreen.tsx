import * as ImagePicker from 'expo-image-picker';
import * as Updates from 'expo-updates';
import { Camera, Check, LogOut, RefreshCw } from 'lucide-react-native';
import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { UserPublic } from '../api/types';
import {
  AvatarBadge,
  EditorialButton,
  EditorialCard,
  EditorialInput,
  ErrorBanner,
  HairlineDivider,
  StatusBanner,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, SPACING, TYPOGRAPHY } from '../theme/tokens';

export function ProfileScreen({
  currentUser,
  onUserUpdated,
  onLogout,
}: {
  currentUser: UserPublic;
  onUserUpdated: (user: UserPublic) => void;
  onLogout: () => void;
}) {
  const { colors } = useTheme();
  const [displayName, setDisplayName] = useState(currentUser.display_name);
  const [statusNote, setStatusNote] = useState(currentUser.status_note ?? '');
  const [saving, setSaving] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const partnerColor =
    currentUser.role === 'partner_a' ? colors.partnerA : colors.partnerB;

  const handlePickAvatar = async () => {
    setError(null);
    setSuccess(null);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (res.canceled || !res.assets[0]) return;

    setUploadingAvatar(true);
    try {
      const up = await api.uploadImage(res.assets[0].uri, 'avatar', 'avatar.jpg');
      const updated = await api.updateMe({ avatar_upload_id: up.id });
      onUserUpdated(updated);
      setSuccess('Foto de perfil atualizada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveName = async () => {
    if (!displayName.trim()) {
      setError('O nome exibido não pode ficar vazio.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await api.updateMe({ display_name: displayName.trim() });
      onUserUpdated(updated);
      setSuccess('Perfil salvo.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar perfil.');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckUpdate = async () => {
    if (Platform.OS === 'web') return;
    setCheckingUpdate(true);
    setError(null);
    setSuccess(null);
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) {
        setSuccess('O aplicativo já está na versão mais recente.');
        return;
      }
      setSuccess('Atualização encontrada. Baixando e reiniciando...');
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch {
      setError('Não foi possível verificar atualizações agora.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleSaveStatus = async (nextValue?: string | null) => {
    setSavingStatus(true);
    setError(null);
    setSuccess(null);
    const val = nextValue !== undefined ? nextValue : statusNote.trim();
    try {
      const updated = await api.updateMe({ status_note: val || null });
      setStatusNote(updated.status_note ?? '');
      onUserUpdated(updated);
      setSuccess(updated.status_note ? 'Status do dia atualizado.' : 'Status do dia limpo.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar status.');
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginBottom: SPACING.lg }]}>
        Perfil
      </Text>

      <ErrorBanner message={error} />
      <StatusBanner message={success} />

      <EditorialCard>
        <View style={styles.avatarRow}>
          <AvatarBadge
            name={currentUser.display_name}
            avatarUrl={currentUser.avatar_url}
            accentColor={partnerColor}
            size={64}
          />
          <View style={{ flex: 1 }}>
            <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary }]}>
              {currentUser.display_name}
            </Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, marginTop: 2 }]}>
              @{currentUser.username} ·{' '}
              {currentUser.role === 'partner_a' ? 'PARCEIRO A' : 'PARCEIRO B'}
            </Text>
          </View>
        </View>

        <View style={{ marginTop: SPACING.md }}>
          <EditorialButton
            label={uploadingAvatar ? 'Enviando foto...' : 'Alterar foto de avatar'}
            variant="secondary"
            disabled={uploadingAvatar}
            icon={<Camera size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => void handlePickAvatar()}
          />
        </View>

        <HairlineDivider style={{ marginVertical: SPACING.lg }} />

        <EditorialInput
          label="Nome exibido"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder=""
        />

        <EditorialButton
          label={saving ? 'Salvando...' : 'Salvar alterações'}
          disabled={saving}
          icon={<Check size={16} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
          onPress={() => void handleSaveName()}
        />

        <HairlineDivider style={{ marginVertical: SPACING.lg }} />

        <EditorialInput
          label="Status do dia (até 24 caracteres)"
          value={statusNote}
          onChangeText={(t) => setStatusNote(t.slice(0, 24))}
          maxLength={24}
          placeholder=""
        />
        <View style={{ flexDirection: 'row', gap: SPACING.sm, flexWrap: 'wrap' }}>
          <EditorialButton
            label={savingStatus ? 'Salvando...' : 'Salvar status'}
            disabled={savingStatus}
            onPress={() => void handleSaveStatus()}
          />
          {statusNote || currentUser.status_note ? (
            <EditorialButton
              label="Limpar"
              variant="secondary"
              disabled={savingStatus}
              onPress={() => void handleSaveStatus('')}
            />
          ) : null}
        </View>
      </EditorialCard>

      {Platform.OS !== 'web' ? (
        <EditorialCard style={{ marginTop: SPACING.lg }}>
          <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
            VERSÃO E ATUALIZAÇÕES
          </Text>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, marginTop: 6 }]}>
            RUNTIME: {Updates.runtimeVersion ?? '0.1.0'} · CANAL: {Updates.channel ?? 'local'}
          </Text>
          <View style={{ marginTop: SPACING.md }}>
            <EditorialButton
              label={checkingUpdate ? 'Verificando...' : 'Verificar atualização'}
              variant="secondary"
              disabled={checkingUpdate}
              icon={
                <RefreshCw
                  size={16}
                  color={colors.textPrimary}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
              }
              onPress={() => void handleCheckUpdate()}
            />
          </View>
        </EditorialCard>
      ) : null}

      <View style={{ marginTop: SPACING.lg }}>
        <EditorialButton
          label="Sair da conta"
          variant="secondary"
          icon={<LogOut size={16} color={colors.danger} strokeWidth={ICON_STROKE_WIDTH} />}
          onPress={onLogout}
        />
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
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
});
