import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';

import { useTheme } from '../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { AuthImage } from './AuthImage';

export function EditorialCard({
  children,
  style,
  dashed = false,
  accentBorder = false,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  dashed?: boolean;
  accentBorder?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: accentBorder
            ? colors.accent
            : dashed
              ? colors.borderStrong
              : colors.border,
          borderStyle: dashed ? 'dashed' : 'solid',
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function HairlineDivider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[styles.divider, { backgroundColor: colors.border }, style]} />;
}

export function EditorialButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();

  const bgColor =
    variant === 'primary'
      ? colors.accent
      : variant === 'danger'
        ? colors.danger
        : variant === 'secondary'
          ? colors.surface
          : 'transparent';

  const borderColor =
    variant === 'primary'
      ? colors.accent
      : variant === 'danger'
        ? colors.danger
        : variant === 'secondary'
          ? colors.borderStrong
          : 'transparent';

  const textColor =
    variant === 'primary' || variant === 'danger' ? colors.onAccent : colors.textPrimary;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: bgColor,
          borderColor,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {icon ? <View style={styles.buttonIcon}>{icon}</View> : null}
      <Text style={[TYPOGRAPHY.bodyUi, styles.buttonText, { color: textColor }]}>{label}</Text>
    </Pressable>
  );
}

export function EditorialInput({
  label,
  mono = false,
  style,
  ...props
}: TextInputProps & { label?: string; mono?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.inputGroup}>
      {label ? (
        <Text style={[TYPOGRAPHY.label, styles.inputLabel, { color: colors.textSecondary }]}>
          {label.toUpperCase()}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor={colors.textMuted}
        {...props}
        style={[
          mono ? TYPOGRAPHY.mono : TYPOGRAPHY.bodyUi,
          styles.input,
          {
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border,
            color: colors.textPrimary,
          },
          style,
        ]}
      />
    </View>
  );
}

export function TagBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'accent' | 'partnerA' | 'partnerB' | 'success';
}) {
  const { colors } = useTheme();
  const bg =
    tone === 'accent'
      ? colors.accentSoft
      : tone === 'neutral'
        ? colors.surfaceMuted
        : colors.surface;
  const fg =
    tone === 'accent'
      ? colors.accent
      : tone === 'partnerA'
        ? colors.partnerA
        : tone === 'partnerB'
          ? colors.partnerB
          : tone === 'success'
            ? colors.success
            : colors.textSecondary;
  const border =
    tone === 'partnerA'
      ? colors.partnerA
      : tone === 'partnerB'
        ? colors.partnerB
        : colors.border;

  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: border }]}>
      <Text style={[TYPOGRAPHY.monoSmall, { color: fg }]}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  subtitle,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.emptyBox, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <View style={styles.emptyIcon}>{icon}</View>
      <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary, textAlign: 'center' }]}>
        {title}
      </Text>
      {subtitle ? (
        <Text
          style={[
            TYPOGRAPHY.bodyUi,
            { color: colors.textSecondary, textAlign: 'center', marginTop: SPACING.xs },
          ]}
        >
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

export function ErrorBanner({ message }: { message: string | null }) {
  const { colors } = useTheme();
  if (!message) return null;
  return (
    <View
      style={[
        styles.errorBanner,
        { borderColor: colors.danger, backgroundColor: colors.accentSoft },
      ]}
    >
      <Text style={[TYPOGRAPHY.bodyUi, { color: colors.danger }]}>{message}</Text>
    </View>
  );
}

export function StatusBanner({ message }: { message: string | null }) {
  const { colors } = useTheme();
  if (!message) return null;
  return (
    <View
      style={[
        styles.errorBanner,
        { borderColor: colors.success, backgroundColor: colors.surface },
      ]}
    >
      <Text style={[TYPOGRAPHY.bodyUi, { color: colors.success }]}>{message}</Text>
    </View>
  );
}

export function OfflineBanner({ visible }: { visible: boolean }) {
  const { colors } = useTheme();
  if (!visible) return null;
  return (
    <View
      style={[
        styles.errorBanner,
        { borderColor: colors.border, backgroundColor: colors.surfaceMuted },
      ]}
    >
      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
        Modo offline — exibindo dados salvos
      </Text>
    </View>
  );
}

export function AvatarBadge({
  name,
  avatarUrl,
  accentColor,
  size = 28,
}: {
  name: string;
  avatarUrl?: string | null;
  accentColor: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const initial = (name.trim()[0] || '?').toUpperCase();
  const radius = size / 2;

  if (avatarUrl) {
    return (
      <AuthImage
        path={avatarUrl}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
          borderWidth: 1,
          borderColor: accentColor,
        }}
      />
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        borderWidth: 1,
        borderColor: accentColor,
        backgroundColor: colors.surfaceMuted,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={[TYPOGRAPHY.monoSmall, { color: accentColor, fontSize: Math.max(10, size * 0.42) }]}>
        {initial}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: SPACING.lg,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: 10,
    paddingHorizontal: SPACING.lg,
    minHeight: 40,
  },
  buttonIcon: {
    marginRight: SPACING.sm,
  },
  buttonText: {
    fontWeight: '500',
  },
  inputGroup: {
    marginBottom: SPACING.md,
  },
  inputLabel: {
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
  },
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: RADII.card,
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.lg,
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcon: {
    marginBottom: SPACING.sm,
  },
  errorBanner: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
});
