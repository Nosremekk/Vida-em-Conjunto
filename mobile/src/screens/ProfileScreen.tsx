import * as ImagePicker from 'expo-image-picker';
import * as Updates from 'expo-updates';
import { Camera, Check } from 'lucide-react-native';
import React, { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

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
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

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
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const partnerColor =
    currentUser.role === 'partner_a' ? colors.partnerA : colors.partnerB;
  const appVersion = Platform.OS !== 'web' ? Updates.runtimeVersion ?? '0.1.0' : '0.1.0';
  const showClearStatus = Boolean(statusNote.trim() || currentUser.status_note);

  const handlePickAvatar = async () => {
    setError(null);
    setSuccess(null);
    let asset: ImagePicker.ImagePickerAsset | null = null;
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
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
        base64: Platform.OS !== 'web',
      });
      if (res.canceled || !res.assets || !res.assets[0]) return;
      asset = res.assets[0];
      if (!asset.uri) {
        setError('Não foi possível ler o arquivo selecionado.');
        return;
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erro desconhecido';
      setError(`Não foi possível selecionar a imagem (${detail}).`);
      return;
    }

    setUploadingAvatar(true);
    try {
      const up = await api.uploadImage(
        asset.uri,
        'avatar',
        asset.fileName ?? 'avatar.jpg',
        asset.mimeType ?? 'image/jpeg',
        { base64: asset.base64 ?? null },
      );
      if (!up?.id) {
        throw new Error('O servidor não retornou o identificador da imagem.');
      }
      const updated = await api.updateMe({ avatar_upload_id: up.id });
      onUserUpdated(updated);
      setSuccess('Foto de perfil atualizada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar foto.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async () => {
    if (!displayName.trim()) {
      setError('O nome exibido não pode ficar vazio.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await api.updateMe({
        display_name: displayName.trim(),
        status_note: statusNote.trim() || null,
      });
      setDisplayName(updated.display_name);
      setStatusNote(updated.status_note ?? '');
      onUserUpdated(updated);
      setSuccess('Perfil salvo.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar perfil.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearStatus = async () => {
    setError(null);
    setSuccess(null);
    setStatusNote('');
    if (!currentUser.status_note) return;

    setSaving(true);
    try {
      const updated = await api.updateMe({ status_note: null });
      setStatusNote(updated.status_note ?? '');
      onUserUpdated(updated);
      setSuccess('Status de hoje removido.');
    } catch (err) {
      setStatusNote(currentUser.status_note ?? '');
      setError(err instanceof ApiError ? err.message : 'Erro ao limpar status.');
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
      setSuccess('Atualização encontrada. Baixando...');
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch {
      setError('Não foi possível verificar atualizações agora.');
    } finally {
      setCheckingUpdate(false);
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
          <Pressable
            onPress={() => void handlePickAvatar()}
            disabled={uploadingAvatar}
            style={({ pressed }) => [styles.avatarTouch, { opacity: pressed ? 0.8 : 1 }]}
            accessibilityLabel="Alterar foto de perfil"
          >
            <AvatarBadge
              name={currentUser.display_name}
              avatarUrl={currentUser.avatar_url}
              accentColor={partnerColor}
              size={64}
            />
            <View
              style={[
                styles.cameraBadge,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Camera size={12} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </View>
          </Pressable>

          <View style={styles.identityCol}>
            <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary }]} numberOfLines={1}>
              {currentUser.display_name}
            </Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, marginTop: 2 }]}>
              @{currentUser.username} ·{' '}
              {currentUser.role === 'partner_a' ? 'PARCEIRO A' : 'PARCEIRO B'}
            </Text>
            <Pressable
              onPress={() => void handlePickAvatar()}
              disabled={uploadingAvatar}
              style={styles.changePhotoLink}
            >
              <Text style={[TYPOGRAPHY.bodyUi, styles.subtleLink, { color: colors.textMuted }]}>
                {uploadingAvatar ? 'Enviando foto...' : 'Alterar foto'}
              </Text>
            </Pressable>
          </View>
        </View>

        <HairlineDivider style={{ marginVertical: SPACING.lg }} />

        <EditorialInput
          label="Nome exibido"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder=""
        />

        <View style={styles.fieldGroup}>
          <View style={styles.labelRow}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
              STATUS DE HOJE
            </Text>
            {showClearStatus ? (
              <Pressable onPress={() => void handleClearStatus()} disabled={saving}>
                <Text style={[TYPOGRAPHY.label, styles.clearLink, { color: colors.textMuted }]}>
                  Limpar
                </Text>
              </Pressable>
            ) : null}
          </View>
          <TextInput
            value={statusNote}
            onChangeText={(text) => setStatusNote(text.slice(0, 24))}
            maxLength={24}
            placeholder=""
            placeholderTextColor={colors.textMuted}
            style={[
              TYPOGRAPHY.bodyUi,
              styles.input,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.border,
                color: colors.textPrimary,
              },
            ]}
          />
        </View>

        <EditorialButton
          label={saving ? 'Salvando...' : 'Salvar'}
          disabled={saving}
          icon={<Check size={16} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
          onPress={() => void handleSave()}
        />
      </EditorialCard>

      <View style={styles.footerRow}>
        <View style={styles.footerMeta}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>v{appVersion}</Text>
          {Platform.OS !== 'web' ? (
            <Pressable onPress={() => void handleCheckUpdate()} disabled={checkingUpdate}>
              <Text style={[TYPOGRAPHY.bodyUi, styles.footerLink, { color: colors.textSecondary }]}>
                {checkingUpdate ? 'Verificando...' : 'Buscar atualização'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable onPress={onLogout} hitSlop={8}>
          <Text style={[TYPOGRAPHY.bodyUi, styles.logoutLink, { color: colors.danger }]}>Sair</Text>
        </Pressable>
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
  avatarTouch: {
    position: 'relative',
  },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityCol: {
    flex: 1,
    minWidth: 0,
  },
  changePhotoLink: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  subtleLink: {
    fontSize: 13,
    lineHeight: 18,
  },
  fieldGroup: {
    marginBottom: SPACING.md,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  clearLink: {
    letterSpacing: 0,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.xs,
  },
  footerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  footerLink: {
    fontSize: 13,
    lineHeight: 18,
  },
  logoutLink: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '500',
  },
});
