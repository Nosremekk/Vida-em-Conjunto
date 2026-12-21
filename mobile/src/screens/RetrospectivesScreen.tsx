import { BarChart3 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { RetrospectivePeriod, RetrospectiveResponse } from '../api/types';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatRating } from '../utils/format';

const PERIODS: { key: RetrospectivePeriod; label: string }[] = [
  { key: 'weekly', label: 'Semanal' },
  { key: 'monthly', label: 'Mensal' },
  { key: 'semiannual', label: 'Semestral' },
  { key: 'annual', label: 'Anual' },
  { key: 'custom', label: 'Customizado' },
];

export function RetrospectivesScreen() {
  const { colors } = useTheme();
  const [period, setPeriod] = useState<RetrospectivePeriod>('monthly');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [report, setReport] = useState<RetrospectiveResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (period === 'custom' && (!customStart.trim() || !customEnd.trim())) {
      return;
    }
    setError(null);
    try {
      const data = await api.getRetrospective({
        period,
        start: period === 'custom' ? customStart.trim() : undefined,
        end: period === 'custom' ? customEnd.trim() : undefined,
      });
      setReport(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao gerar retrospectiva.');
    }
  }, [period, customStart, customEnd]);

  useEffect(() => {
    if (period !== 'custom') {
      void loadReport();
    }
  }, [period, loadReport]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, letterSpacing: 1.2 }]}>
        EDIÇÕES E ÍNDICES DO CASAL
      </Text>
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginTop: 4 }]}>
        Retrospectivas
      </Text>

      <View style={[styles.row, { gap: SPACING.xs, marginVertical: SPACING.lg }]}>
        {PERIODS.map((p) => (
          <Pressable
            key={p.key}
            onPress={() => setPeriod(p.key)}
            style={[
              styles.periodTab,
              {
                borderColor: period === p.key ? colors.accent : colors.border,
                backgroundColor: period === p.key ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.label, { color: colors.textPrimary }]}>
              {p.label.toUpperCase()}
            </Text>
          </Pressable>
        ))}
      </View>

      {period === 'custom' ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <View style={[styles.row, { gap: SPACING.md }]}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <EditorialInput
                label="Início (YYYY-MM-DD)"
                value={customStart}
                onChangeText={setCustomStart}
                mono
                placeholder="2026-01-01"
              />
            </View>
            <View style={{ flex: 1, minWidth: 140 }}>
              <EditorialInput
                label="Fim (YYYY-MM-DD)"
                value={customEnd}
                onChangeText={setCustomEnd}
                mono
                placeholder="2026-12-31"
              />
            </View>
          </View>
          <EditorialButton label="Gerar edição do período" onPress={() => void loadReport()} />
        </EditorialCard>
      ) : null}

      <ErrorBanner message={error} />

      {!report ? (
        <EmptyState
          icon={<BarChart3 size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Selecione um período."
          subtitle="Defina as datas acima para gerar o resumo editorial."
        />
      ) : (
        <View style={{ gap: SPACING.lg }}>
          <EditorialCard>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              PERÍODO {report.range.start} A {report.range.end}
            </Text>
            <HairlineDivider style={{ marginVertical: SPACING.md }} />
            <View style={styles.metricsGrid}>
              <MetricCell label="CONCLUÍDOS" value={String(report.summary.items_completed)} />
              <MetricCell
                label="MÉDIA DO CASAL"
                value={formatRating(report.summary.avg_rating_couple)}
              />
              <MetricCell label="DIÁRIO" value={String(report.summary.posts_diary)} />
              <MetricCell label="RECADOS" value={String(report.summary.notes_sent)} />
              <MetricCell label="FOTOS" value={String(report.summary.photos_shared)} />
              <MetricCell
                label="CÁPSULAS"
                value={`${report.summary.capsules_created}/${report.summary.capsules_opened}`}
              />
            </View>
          </EditorialCard>

          <EditorialCard>
            <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
              Notas mais altas
            </Text>
            <HairlineDivider style={{ marginVertical: SPACING.md }} />
            {report.top_rated.length === 0 ? (
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                Nenhum item avaliado neste período.
              </Text>
            ) : (
              report.top_rated.map((item, idx) => (
                <View
                  key={item.id}
                  style={[styles.rankRow, { borderBottomColor: colors.border }]}
                >
                  <Text style={[TYPOGRAPHY.mono, { color: colors.textMuted, width: 28 }]}>
                    {String(idx + 1).padStart(2, '0')}
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary }]}>
                      {item.title}
                    </Text>
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                      {item.collection_name.toUpperCase()}
                    </Text>
                  </View>
                  <Text style={[TYPOGRAPHY.mono, { color: colors.accent }]}>
                    {formatRating(item.rating_avg)}
                  </Text>
                </View>
              ))
            )}
          </EditorialCard>

          <EditorialCard>
            <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
              Maiores divergências
            </Text>
            <HairlineDivider style={{ marginVertical: SPACING.md }} />
            {report.biggest_divergences.length === 0 ? (
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                Ainda não há itens com notas dos dois parceiros neste período.
              </Text>
            ) : (
              report.biggest_divergences.map((item) => (
                <View
                  key={item.id}
                  style={[styles.rankRow, { borderBottomColor: colors.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary }]}>
                      {item.title}
                    </Text>
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                      A {formatRating(item.rating_a)} · B {formatRating(item.rating_b)}
                    </Text>
                  </View>
                  <Text style={[TYPOGRAPHY.mono, { color: colors.textPrimary }]}>
                    Δ {formatRating(item.rating_diff)}
                  </Text>
                </View>
              ))
            )}
          </EditorialCard>

          {report.by_collection.map((col) => (
            <EditorialCard key={col.collection_id}>
              <View style={styles.rowBetween}>
                <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
                  {col.collection_name}
                </Text>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                  {col.completed_count} ITENS · MÉDIA {formatRating(col.avg_rating)}
                </Text>
              </View>
              <HairlineDivider style={{ marginVertical: SPACING.sm }} />
              {col.top_items.map((item, idx) => (
                <View
                  key={item.id}
                  style={[styles.rankRow, { borderBottomColor: colors.border }]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, width: 24 }]}>
                    {idx + 1}.
                  </Text>
                  <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1 }]}>
                    {item.title}
                  </Text>
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                    {formatRating(item.rating_avg)}
                  </Text>
                </View>
              ))}
            </EditorialCard>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function MetricCell({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.metricCell, { borderColor: colors.border }]}>
      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[TYPOGRAPHY.title, { color: colors.textPrimary, marginTop: 4 }]}>{value}</Text>
    </View>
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
  periodTab: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  metricCell: {
    minWidth: 110,
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    gap: SPACING.sm,
  },
});
