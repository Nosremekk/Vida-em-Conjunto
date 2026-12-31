import { Calendar, Pencil, Plus, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Milestone, MilestoneKind } from '../api/types';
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
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr, formatShortDate, parseBrDateToIso } from '../utils/format';
import { refreshAndroidWidgets } from '../widgets/registerWidgets';

const KIND_LABELS: Record<MilestoneKind, string> = {
  past: 'Passado',
  upcoming: 'Futuro',
  recurring_annual: 'Anual',
};

export function MilestonesScreen() {
  const { colors } = useTheme();
  const [items, setItems] = useState<Milestone[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [kind, setKind] = useState<MilestoneKind>('past');
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadMilestones = useCallback(async () => {
    try {
      const list = await api.listMilestones();
      setItems(list);
      setOfflineMode(false);
      setError(null);
      await setCached('milestones', list.slice(0, 30));
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<Milestone[]>('milestones');
        if (cached) {
          setItems(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar marcos.');
    }
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadMilestones();
    setRefreshing(false);
  };

  useEffect(() => {
    void loadMilestones();
  }, [loadMilestones]);

  const handleCreate = async () => {
    if (!title.trim() || !eventDate.trim()) {
      setError('Informe título e data (DD/MM/AAAA).');
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const isoDate = parseBrDateToIso(eventDate);
      if (editingId) {
        await api.updateMilestone(editingId, {
          title: title.trim(),
          description: description.trim() || null,
          event_date: isoDate,
          kind,
        });
        setStatusMsg('Marco atualizado.');
      } else {
        await api.createMilestone({
          title: title.trim(),
          description: description.trim() || null,
          event_date: isoDate,
          kind,
        });
        setStatusMsg('Marco registrado.');
      }
      setTitle('');
      setDescription('');
      setEventDate('');
      setEditingId(null);
      setShowForm(false);
      await loadMilestones();
      void refreshAndroidWidgets();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar marco.');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (m: Milestone) => {
    setEditingId(m.id);
    setTitle(m.title);
    setDescription(m.description ?? '');
    setEventDate(formatDateBr(m.event_date));
    setKind(m.kind);
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await api.deleteMilestone(id);
      await loadMilestones();
      void refreshAndroidWidgets();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover marco.');
    }
  };

  // Cartão principal no topo: prioriza data passada/anual mais antiga (início do casal) ou próximo marco
  const featuredMilestone = React.useMemo(() => {
    if (items.length === 0) return null;
    const pastOrAnnual = items
      .filter((m) => m.kind === 'past' || m.kind === 'recurring_annual')
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
    if (pastOrAnnual.length > 0) return pastOrAnnual[0];
    const upcoming = [...items].sort((a, b) => a.days_count - b.days_count);
    return upcoming[0] ?? null;
  }, [items]);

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
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Marcos</Text>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Novo marco'}
          variant="secondary"
          icon={
            showForm ? undefined : (
              <Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          onPress={() => {
            if (showForm) {
              setEditingId(null);
              setTitle('');
              setDescription('');
              setEventDate('');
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

      {/* Cartão principal de contagem */}
      <EditorialCard style={{ marginBottom: SPACING.lg }}>
        {featuredMilestone ? (
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[TYPOGRAPHY.label, { color: colors.accent }]}>
                CONTAGEM PRINCIPAL · {formatDateBr(featuredMilestone.event_date)}
              </Text>
              <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: 4 }]}>
                {featuredMilestone.title}
              </Text>
              {featuredMilestone.description ? (
                <Text
                  style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 2 }]}
                  numberOfLines={2}
                >
                  {featuredMilestone.description}
                </Text>
              ) : null}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text
                style={[
                  TYPOGRAPHY.mono,
                  { color: colors.accent, fontSize: 28, lineHeight: 32, fontWeight: '600' },
                ]}
              >
                {Math.abs(featuredMilestone.days_count)}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, marginTop: 2 }]}>
                {featuredMilestone.counter_label.toUpperCase()}
              </Text>
            </View>
          </View>
        ) : (
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={[TYPOGRAPHY.label, { color: colors.textMuted }]}>
                CONTAGEM PRINCIPAL
              </Text>
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: 4 }]}>
                Defina a data principal do casal para acompanhar os dias juntos aqui no topo.
              </Text>
            </View>
            <EditorialButton
              label="Definir data"
              variant="secondary"
              onPress={() => {
                setEditingId(null);
                setKind('past');
                setShowForm(true);
              }}
            />
          </View>
        )}
      </EditorialCard>

      {showForm ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <EditorialInput
            label="Título"
            value={title}
            onChangeText={setTitle}
            placeholder=""
          />
          <EditorialInput
            label="Data (DD/MM/AAAA)"
            value={eventDate}
            onChangeText={setEventDate}
            mono
            placeholder=""
          />
          <EditorialInput
            label="Descrição (opcional)"
            value={description}
            onChangeText={setDescription}
            placeholder=""
          />
          <View style={[styles.row, { gap: SPACING.xs, marginBottom: SPACING.md }]}>
            {(['past', 'upcoming', 'recurring_annual'] as MilestoneKind[]).map((k) => (
              <Pressable
                key={k}
                onPress={() => setKind(k)}
                style={[
                  styles.pill,
                  {
                    borderColor: kind === k ? colors.accent : colors.border,
                    backgroundColor: kind === k ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {KIND_LABELS[k].toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </View>
          <EditorialButton
            label={submitting ? 'Salvando...' : 'Salvar marco'}
            disabled={submitting}
            onPress={() => void handleCreate()}
          />
        </EditorialCard>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          icon={<Calendar size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhuma data registrada."
        />
      ) : (
        items.map((m) => (
          <EditorialCard key={m.id} style={{ marginBottom: SPACING.md }}>
            <View style={styles.rowBetween}>
              <View style={[styles.row, { gap: SPACING.sm }]}>
                <TagBadge
                  label={KIND_LABELS[m.kind]}
                  tone={m.kind === 'upcoming' ? 'accent' : 'neutral'}
                />
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                  {formatShortDate(m.event_date)}
                </Text>
              </View>
              <View style={[styles.row, { gap: SPACING.md }]}>
                <Pressable onPress={() => startEdit(m)} accessibilityLabel="Editar marco">
                  <Pencil size={16} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                </Pressable>
                <Pressable onPress={() => void handleDelete(m.id)}>
                  <Trash2 size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                </Pressable>
              </View>
            </View>

            <View style={[styles.rowBetween, { marginTop: SPACING.md, alignItems: 'flex-end' }]}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary }]}>{m.title}</Text>
                {m.description ? (
                  <Text
                    style={[
                      TYPOGRAPHY.bodyEditorial,
                      { color: colors.textSecondary, marginTop: 2 },
                    ]}
                  >
                    {m.description}
                  </Text>
                ) : null}
              </View>
              <View
                style={[
                  styles.counterBox,
                  { borderColor: colors.borderStrong, backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Text style={[TYPOGRAPHY.mono, { color: colors.accent }]}>
                  {m.counter_label}
                </Text>
              </View>
            </View>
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
  pill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  counterBox: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
  },
});
