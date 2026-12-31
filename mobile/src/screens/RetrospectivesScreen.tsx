import { Archive, BarChart3, Calendar, Image as ImageIcon, Printer } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { RetrospectivePeriod, RetrospectiveResponse } from '../api/types';
import { AuthImage } from '../components/AuthImage';
import {
  EditorialButton,
  EditorialCard,
  EditorialInput,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  StatusBanner,
} from '../components/EditorialPrimitives';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { formatDateBr, formatRating } from '../utils/format';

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
  const [partnerAName, setPartnerAName] = useState('');
  const [partnerBName, setPartnerBName] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingArchive, setExportingArchive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (period === 'custom' && (!customStart.trim() || !customEnd.trim())) {
      return;
    }
    setError(null);
    try {
      const [data, meRes] = await Promise.all([
        api.getRetrospective({
          period,
          start: period === 'custom' ? customStart.trim() : undefined,
          end: period === 'custom' ? customEnd.trim() : undefined,
        }),
        api.getMe().catch(() => null),
      ]);
      setReport(data);
      if (meRes) {
        const a = meRes.user.role === 'partner_a' ? meRes.user : meRes.partner;
        const b = meRes.user.role === 'partner_b' ? meRes.user : meRes.partner;
        setPartnerAName(a?.display_name ?? '');
        setPartnerBName(b?.display_name ?? '');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao gerar retrospectiva.');
    }
  }, [period, customStart, customEnd]);

  useEffect(() => {
    if (period !== 'custom') {
      void loadReport();
    }
  }, [period, loadReport]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadReport();
    setRefreshing(false);
  };

  const handleExportYearBook = async () => {
    const year = report ? Number(report.range.start.slice(0, 4)) : new Date().getFullYear();
    setExporting(true);
    setError(null);
    try {
      const html = await api.getYearBookHtml(year);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        await Share.share({
          title: `Caderno do Ano ${year}`,
          message: `Caderno do Ano ${year} pronto para impressão na versão Web.`,
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao exportar Caderno do Ano.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportArchiveZip = async () => {
    setError(null);
    setStatusMessage(null);
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
      setStatusMessage('O download completo do acervo em .zip está disponível na versão Web.');
      return;
    }

    setExportingArchive(true);
    try {
      const { blob, filename } = await api.downloadArchiveZip();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusMessage(`Acervo exportado: ${filename}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao exportar acervo (.zip).');
    } finally {
      setExportingArchive(false);
    }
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
      <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Edições</Text>
        <View style={[styles.row, { gap: SPACING.sm }]}>
          <EditorialButton
            label={exportingArchive ? 'Exportando...' : 'Exportar acervo (.zip)'}
            variant="secondary"
            disabled={exportingArchive}
            icon={<Archive size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => void handleExportArchiveZip()}
          />
          {period === 'annual' ? (
            <EditorialButton
              label={exporting ? 'Gerando...' : 'Exportar Caderno do Ano'}
              variant="secondary"
              disabled={exporting}
              icon={<Printer size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => void handleExportYearBook()}
            />
          ) : null}
        </View>
      </View>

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
                placeholder=""
              />
            </View>
            <View style={{ flex: 1, minWidth: 140 }}>
              <EditorialInput
                label="Fim (YYYY-MM-DD)"
                value={customEnd}
                onChangeText={setCustomEnd}
                mono
                placeholder=""
              />
            </View>
          </View>
          <EditorialButton label="Gerar edição do período" onPress={() => void loadReport()} />
        </EditorialCard>
      ) : null}

      <StatusBanner message={statusMessage} />
      <ErrorBanner message={error} />

      {!report ? (
        <EmptyState
          icon={<BarChart3 size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Selecione um período."
        />
      ) : (
        <View style={{ gap: SPACING.lg }}>
          <EditorialCard>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              PERÍODO {formatDateBr(report.range.start)} A {formatDateBr(report.range.end)}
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

          {(report.timeline?.length > 0 ||
            report.photos?.length > 0 ||
            report.milestones?.length > 0) ? (
            <EditorialCard>
              <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
                Resumo do período
              </Text>
              <HairlineDivider style={{ marginVertical: SPACING.md }} />

              {report.milestones && report.milestones.length > 0 ? (
                <View style={{ marginBottom: SPACING.md }}>
                  <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
                    MARCOS NO PERÍODO
                  </Text>
                  {report.milestones.map((ms) => (
                    <View
                      key={ms.id}
                      style={[styles.timelineRow, { borderBottomColor: colors.border }]}
                    >
                      <Calendar
                        size={14}
                        color={colors.accent}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                      <Text
                        style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1 }]}
                        numberOfLines={1}
                      >
                        {ms.title}
                      </Text>
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                        {formatDateBr(ms.event_date)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {report.photos && report.photos.length > 0 ? (
                <View style={{ marginBottom: SPACING.md }}>
                  <View style={[styles.row, { gap: 6, marginBottom: 8 }]}>
                    <ImageIcon
                      size={13}
                      color={colors.textSecondary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                    <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
                      FOTOS DO PERÍODO ({report.photos.length})
                    </Text>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {report.photos.map((ph) => (
                      <View
                        key={ph.id}
                        style={[
                          styles.retroPhotoCard,
                          { borderColor: colors.border, backgroundColor: colors.surfaceMuted },
                        ]}
                      >
                        <AuthImage
                          path={ph.thumb_url}
                          resizeMode="cover"
                          style={styles.retroPhotoImg}
                        />
                        <Text
                          style={[
                            TYPOGRAPHY.monoSmall,
                            { color: colors.textSecondary, paddingHorizontal: 6, paddingVertical: 4 },
                          ]}
                          numberOfLines={1}
                        >
                          {formatDateBr(ph.taken_date).slice(0, 5)}
                        </Text>
                      </View>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {report.timeline && report.timeline.length > 0 ? (
                <View>
                  <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
                    LINHA DO TEMPO POR SEMANA
                  </Text>
                  {report.timeline.map((w) => {
                    const parts: string[] = [];
                    if (w.posts_count > 0) parts.push(`${w.posts_count} diário`);
                    if (w.photos_count > 0) {
                      parts.push(`${w.photos_count} foto${w.photos_count === 1 ? '' : 's'}`);
                    }
                    if (w.items_count > 0) parts.push(`${w.items_count} estante`);
                    if (w.milestones_count > 0) {
                      parts.push(`${w.milestones_count} marco${w.milestones_count === 1 ? '' : 's'}`);
                    }
                    return (
                      <View
                        key={w.week_start}
                        style={[styles.timelineRow, { borderBottomColor: colors.border }]}
                      >
                        <Text
                          style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, minWidth: 108 }]}
                        >
                          {formatDateBr(w.week_start).slice(0, 5)} –{' '}
                          {formatDateBr(w.week_end).slice(0, 5)}
                        </Text>
                        <Text
                          style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1 }]}
                          numberOfLines={2}
                        >
                          {parts.join(' · ')}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </EditorialCard>
          ) : null}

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
                      {(partnerAName || '—').toUpperCase()} {formatRating(item.rating_a)} ·{' '}
                      {(partnerBName || '—').toUpperCase()} {formatRating(item.rating_b)}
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
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 7,
    borderBottomWidth: 1,
  },
  retroPhotoCard: {
    width: 84,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  retroPhotoImg: {
    width: 82,
    height: 82,
  },
});
