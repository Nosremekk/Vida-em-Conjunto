import { Calendar, Plus, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Milestone, MilestoneKind } from '../api/types';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  StatusBanner,
  TagBadge,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatShortDate } from '../utils/format';

const KIND_LABELS: Record<MilestoneKind, string> = {
  past: 'Passado',
  upcoming: 'Futuro',
  recurring_annual: 'Anual',
};

export function MilestonesScreen() {
  const { colors } = useTheme();
  const [items, setItems] = useState<Milestone[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [kind, setKind] = useState<MilestoneKind>('past');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadMilestones = useCallback(async () => {
    try {
      const list = await api.listMilestones();
      setItems(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar marcos.');
    }
  }, []);

  useEffect(() => {
    void loadMilestones();
  }, [loadMilestones]);

  const handleCreate = async () => {
    if (!title.trim() || !eventDate.trim()) {
      setError('Informe título e data no formato YYYY-MM-DD.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      await api.createMilestone({
        title: title.trim(),
        description: description.trim() || null,
        event_date: eventDate.trim(),
        kind,
      });
      setTitle('');
      setDescription('');
      setEventDate('');
      setShowForm(false);
      setStatusMsg('Marco registrado.');
      await loadMilestones();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar marco.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await api.deleteMilestone(id);
      await loadMilestones();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover marco.');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.rowBetween}>
        <View>
          <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Datas e Marcos</Text>
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
            Contadores de dias juntos, aniversários e contagens regressivas.
          </Text>
        </View>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Novo marco'}
          variant="secondary"
          icon={<Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
          onPress={() => setShowForm((v) => !v)}
        />
      </View>

      <View style={{ marginTop: SPACING.md }}>
        <ErrorBanner message={error} />
        <StatusBanner message={statusMsg} />
      </View>

      {showForm ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <EditorialInput
            label="Título"
            value={title}
            onChangeText={setTitle}
            placeholder="Ex.: Nosso primeiro encontro"
          />
          <EditorialInput
            label="Data (YYYY-MM-DD)"
            value={eventDate}
            onChangeText={setEventDate}
            mono
            placeholder="2024-05-12"
          />
          <EditorialInput
            label="Descrição (opcional)"
            value={description}
            onChangeText={setDescription}
            placeholder="Um detalhe sobre este dia..."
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
          subtitle="Adicione aniversários, viagens futuras ou marcos importantes."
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
              <Pressable onPress={() => void handleDelete(m.id)}>
                <Trash2 size={16} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
              </Pressable>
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
