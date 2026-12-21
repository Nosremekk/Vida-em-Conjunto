import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import { api, API_BASE_URL, ApiError } from '../api/client';
import { UserPublic } from '../api/types';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  ErrorBanner,
  HairlineDivider,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { SPACING, TYPOGRAPHY } from '../theme/tokens';

export function LoginScreen({ onLoggedIn }: { onLoggedIn: (user: UserPublic) => void }) {
  const { colors } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!username.trim() || !password) {
      setError('Informe usuário e senha.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.login(username.trim(), password);
      onLoggedIn(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
        setError(`Não foi possível conectar ao servidor em ${API_BASE_URL}${detail}.`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View style={styles.inner}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, letterSpacing: 1.4 }]}>
          CADERNO PRIVADO · ACESSO RESTRITO
        </Text>
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginTop: SPACING.sm }]}>
          Diário
        </Text>
        <Text
          style={[
            TYPOGRAPHY.bodyEditorial,
            { color: colors.textSecondary, marginTop: SPACING.xs, marginBottom: SPACING.xl },
          ]}
        >
          Memórias, estante compartilhada, cápsulas do tempo e partidas.
        </Text>

        <EditorialCard>
          <ErrorBanner message={error} />
          <EditorialInput
            label="Usuário"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="parceiro_a"
          />
          <EditorialInput
            label="Senha"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Digite sua senha"
            onSubmitEditing={handleSubmit}
          />
          <HairlineDivider style={{ marginVertical: SPACING.md }} />
          <EditorialButton
            label={loading ? 'Entrando...' : 'Entrar no caderno'}
            onPress={handleSubmit}
            disabled={loading}
          />
        </EditorialCard>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.screen,
  },
  inner: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
});
