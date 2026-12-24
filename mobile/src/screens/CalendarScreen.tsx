import {
  Bookmark,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import {
  CalendarCategory,
  CalendarEntry,
  CalendarResponse,
  CalendarSource,
} from '../api/types';
import { realtime } from '../api/ws';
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
import {
  ICON_STROKE_WIDTH,
  MAX_CONTENT_WIDTH,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr, parseBrDateToIso } from '../utils/format';

const WEEKDAY_HEADERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

const CATEGORIES: CalendarCategory[] = ['encontro', 'jantar', 'viagem', 'show', 'outro'];

const CATEGORY_LABELS: Record<string, string> = {
  viagem: 'Viagem',
  jantar: 'Jantar',
  show: 'Show',
  encontro: 'Encontro',
  outro: 'Outro',
  marco: 'Marco',
  capsula: 'Cápsula',
  estante: 'Estante',
  restaurante: 'Restaurante',
  cafe: 'Café',
  parque: 'Parque',
};

const SOURCE_LABELS: Record<CalendarSource, string> = {
  event: 'Compromisso',
  milestone: 'Marco',
  capsule: 'Cápsula',
  planner: 'Estante',
  place: 'Lugar',
};

function formatMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildMonthWeeks(year: number, monthIndex: number): (string | null)[][] {
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const monthPrefix = formatMonthKey(year, monthIndex);

  const cells: (string | null)[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${monthPrefix}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

function isCalendarCategory(value: string): value is CalendarCategory {
  return (CATEGORIES as string[]).includes(value);
}

function getSourceTone(
  source: CalendarSource,
): 'accent' | 'partnerA' | 'partnerB' | 'neutral' {
  if (source === 'event' || source === 'capsule') return 'accent';
  if (source === 'milestone') return 'partnerA';
  if (source === 'planner' || source === 'place') return 'partnerB';
  return 'neutral';
}

export function CalendarScreen() {
  const { colors } = useTheme();
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const initialDate = useMemo(() => new Date(), []);

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonthIndex, setViewMonthIndex] = useState(initialDate.getMonth());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const [items, setItems] = useState<CalendarEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Formulário recolhível
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('');
  const [category, setCategory] = useState<CalendarCategory>('encontro');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const monthKey = useMemo(
    () => formatMonthKey(viewYear, viewMonthIndex),
    [viewYear, viewMonthIndex],
  );

  const monthLabel = useMemo(
    () => `${MONTH_NAMES[viewMonthIndex].toUpperCase()} ${viewYear}`,
    [viewMonthIndex, viewYear],
  );

  const weeks = useMemo(
    () => buildMonthWeeks(viewYear, viewMonthIndex),
    [viewYear, viewMonthIndex],
  );

  const loadCalendar = useCallback(async (targetMonth: string) => {
    try {
      const res = await api.getCalendar(targetMonth);
      setItems(res.items);
      setOfflineMode(false);
      setError(null);
      await setCached(`calendar_${targetMonth}`, res);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<CalendarResponse>(`calendar_${targetMonth}`);
        if (cached) {
          setItems(cached.items);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(
        err instanceof ApiError ? err.message : 'Erro ao carregar o calendário.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void loadCalendar(monthKey);
  }, [loadCalendar, monthKey]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'calendar.updated' || ev.event === 'capsule.unlocked') {
        void loadCalendar(monthKey);
      }
    });
  }, [loadCalendar, monthKey]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadCalendar(monthKey);
    setRefreshing(false);
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonthIndex + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonthIndex(next.getMonth());
    setSelectedDay(null);
    setStatusMsg(null);
  };

  const dotsByDay = useMemo(() => {
    const map: Record<string, { terracotta: boolean; slate: boolean; ochre: boolean }> = {};
    for (const item of items) {
      const day = item.event_date.slice(0, 10);
      if (!map[day]) {
        map[day] = { terracotta: false, slate: false, ochre: false };
      }
      if (item.source === 'event' || item.source === 'capsule') {
        map[day].terracotta = true;
      } else if (item.source === 'milestone') {
        map[day].slate = true;
      } else if (item.source === 'planner' || item.source === 'place') {
        map[day].ochre = true;
      }
    }
    return map;
  }, [items]);

  const visibleItems = useMemo(() => {
    if (!selectedDay) return items;
    return items.filter((item) => item.event_date.slice(0, 10) === selectedDay);
  }, [items, selectedDay]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setEventDate('');
    setEventTime('');
    setCategory('encontro');
    setNotes('');
  };

  const toggleNewForm = () => {
    if (showForm) {
      resetForm();
      setShowForm(false);
      return;
    }
    resetForm();
    const defaultDay = selectedDay ?? (todayIso.startsWith(monthKey) ? todayIso : `${monthKey}-01`);
    setEventDate(formatDateBr(defaultDay));
    setError(null);
    setStatusMsg(null);
    setShowForm(true);
  };

  const startEdit = (entry: CalendarEntry) => {
    setEditingId(entry.source_id);
    setTitle(entry.title);
    setEventDate(formatDateBr(entry.event_date));
    setEventTime(entry.event_time ?? '');
    setCategory(isCalendarCategory(entry.category) ? entry.category : 'encontro');
    setNotes(entry.notes ?? '');
    setError(null);
    setStatusMsg(null);
    setShowForm(true);
  };

  const handleSave = async () => {
    const trimmedTitle = title.trim();
    const trimmedDate = eventDate.trim();
    const trimmedTime = eventTime.trim();

    if (!trimmedTitle || !trimmedDate) {
      setError('Informe título e data (DD/MM/AAAA).');
      return;
    }
    const isoDate = parseBrDateToIso(trimmedDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      setError('Informe a data no formato DD/MM/AAAA.');
      return;
    }
    if (trimmedTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmedTime)) {
      setError('Informe o horário no formato HH:MM.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const payload = {
        title: trimmedTitle,
        event_date: isoDate,
        event_time: trimmedTime || null,
        category,
        notes: notes.trim() || null,
      };
      if (editingId) {
        await api.updateCalendarEvent(editingId, payload);
        setStatusMsg('Compromisso atualizado.');
      } else {
        await api.createCalendarEvent(payload);
        setStatusMsg('Compromisso adicionado.');
      }

      const targetMonth = isoDate.slice(0, 7);
      resetForm();
      setShowForm(false);

      if (targetMonth !== monthKey) {
        const [y, m] = targetMonth.split('-').map(Number);
        setViewYear(y);
        setViewMonthIndex(m - 1);
        setSelectedDay(isoDate);
      } else {
        await loadCalendar(monthKey);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Erro ao salvar compromisso.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (eventId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await api.deleteCalendarEvent(eventId);
      if (editingId === eventId) {
        resetForm();
        setShowForm(false);
      }
      setStatusMsg('Compromisso removido.');
      await loadCalendar(monthKey);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Erro ao remover compromisso.',
      );
    }
  };

  const renderSourceIcon = (entry: CalendarEntry) => {
    const tone = getSourceTone(entry.source);
    const iconColor =
      tone === 'accent'
        ? colors.accent
        : tone === 'partnerA'
          ? colors.partnerA
          : tone === 'partnerB'
            ? colors.partnerB
            : colors.textSecondary;

    if (entry.source === 'capsule') {
      return entry.is_locked ? (
        <Lock size={14} color={iconColor} strokeWidth={ICON_STROKE_WIDTH} />
      ) : (
        <Clock size={14} color={iconColor} strokeWidth={ICON_STROKE_WIDTH} />
      );
    }
    if (entry.source === 'milestone') {
      return <Flag size={14} color={iconColor} strokeWidth={ICON_STROKE_WIDTH} />;
    }
    if (entry.source === 'planner') {
      return <Bookmark size={14} color={iconColor} strokeWidth={ICON_STROKE_WIDTH} />;
    }
    if (entry.source === 'place') {
      return <MapPin size={14} color={iconColor} strokeWidth={ICON_STROKE_WIDTH} />;
    }
    return <Calendar size={14} color={iconColor} strokeWidth={ICON_STROKE_WIDTH} />;
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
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
      {/* Cabeçalho */}
      <View style={styles.rowBetween}>
        <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>
          Calendário
        </Text>
        <EditorialButton
          label={showForm ? 'Fechar' : 'Compromisso'}
          variant={showForm ? 'secondary' : 'primary'}
          icon={
            showForm ? (
              <X size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
            ) : (
              <Plus size={15} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />
            )
          }
          onPress={toggleNewForm}
        />
      </View>

      <View style={{ marginTop: SPACING.md }}>
        <OfflineBanner visible={offlineMode} />
        <ErrorBanner message={error} />
        <StatusBanner message={statusMsg} />
      </View>

      {/* Formulário recolhível + Compromisso */}
      {showForm ? (
        <EditorialCard style={{ marginBottom: SPACING.lg }}>
          <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary, marginBottom: SPACING.md }]}>
            {editingId ? 'Editar compromisso' : 'Novo compromisso'}
          </Text>
          <EditorialInput
            label="Título"
            value={title}
            onChangeText={setTitle}
            placeholder=""
          />
          <View style={styles.formRow}>
            <View style={{ flex: 1 }}>
              <EditorialInput
                label="Data (DD/MM/AAAA)"
                value={eventDate}
                onChangeText={setEventDate}
                mono
                placeholder=""
              />
            </View>
            <View style={{ width: 120 }}>
              <EditorialInput
                label="Hora (HH:MM)"
                value={eventTime}
                onChangeText={setEventTime}
                mono
                placeholder=""
              />
            </View>
          </View>

          <Text
            style={[
              TYPOGRAPHY.label,
              { color: colors.textSecondary, marginBottom: 6 },
            ]}
          >
            CATEGORIA
          </Text>
          <View style={[styles.row, { gap: SPACING.xs, marginBottom: SPACING.md }]}>
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <Pressable
                  key={cat}
                  onPress={() => setCategory(cat)}
                  style={[
                    styles.pill,
                    {
                      borderColor: active ? colors.accent : colors.border,
                      backgroundColor: active ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.monoSmall,
                      { color: active ? colors.accent : colors.textSecondary },
                    ]}
                  >
                    {CATEGORY_LABELS[cat].toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <EditorialInput
            label="Nota (opcional)"
            value={notes}
            onChangeText={setNotes}
            multiline
            style={{ minHeight: 68, textAlignVertical: 'top' }}
            placeholder=""
          />

          <View style={[styles.row, { gap: SPACING.sm }]}>
            <EditorialButton
              label={
                submitting
                  ? 'Salvando...'
                  : editingId
                    ? 'Atualizar'
                    : 'Salvar compromisso'
              }
              disabled={submitting}
              onPress={() => void handleSave()}
            />
            {editingId ? (
              <EditorialButton
                label="Cancelar"
                variant="secondary"
                disabled={submitting}
                onPress={() => {
                  resetForm();
                  setShowForm(false);
                }}
              />
            ) : null}
          </View>
        </EditorialCard>
      ) : null}

      {/* Navegação e grade mensal */}
      <EditorialCard style={{ padding: SPACING.md, marginBottom: SPACING.lg }}>
        <View style={[styles.rowBetween, { marginBottom: SPACING.md }]}>
          <Pressable
            onPress={() => shiftMonth(-1)}
            accessibilityLabel="Mês anterior"
            style={({ pressed }) => [
              styles.navButton,
              {
                borderColor: colors.border,
                backgroundColor: colors.surfaceMuted,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <ChevronLeft
              size={18}
              color={colors.textPrimary}
              strokeWidth={ICON_STROKE_WIDTH}
            />
          </Pressable>

          <Text
            style={[
              TYPOGRAPHY.mono,
              {
                color: colors.textPrimary,
                fontSize: 14,
                fontWeight: '600',
                letterSpacing: 1.2,
              },
            ]}
          >
            {monthLabel}
          </Text>

          <Pressable
            onPress={() => shiftMonth(1)}
            accessibilityLabel="Próximo mês"
            style={({ pressed }) => [
              styles.navButton,
              {
                borderColor: colors.border,
                backgroundColor: colors.surfaceMuted,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <ChevronRight
              size={18}
              color={colors.textPrimary}
              strokeWidth={ICON_STROKE_WIDTH}
            />
          </Pressable>
        </View>

        {/* Cabeçalho dos dias da semana */}
        <View style={styles.weekHeaderRow}>
          {WEEKDAY_HEADERS.map((wd, idx) => (
            <View key={`${wd}-${idx}`} style={styles.weekHeaderCell}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                {wd}
              </Text>
            </View>
          ))}
        </View>

        {/* Grade 7 colunas */}
        <View
          style={[
            styles.gridOuter,
            {
              borderTopColor: colors.border,
              borderLeftColor: colors.border,
            },
          ]}
        >
          {weeks.map((week, wIdx) => (
            <View key={`week-${wIdx}`} style={styles.gridRow}>
              {week.map((isoDay, dIdx) => {
                if (!isoDay) {
                  return (
                    <View
                      key={`empty-${wIdx}-${dIdx}`}
                      style={[
                        styles.gridCell,
                        {
                          borderRightColor: colors.border,
                          borderBottomColor: colors.border,
                          backgroundColor: colors.bg,
                        },
                      ]}
                    />
                  );
                }

                const dayNum = Number(isoDay.slice(8, 10));
                const isToday = isoDay === todayIso;
                const isSelected = isoDay === selectedDay;
                const dots = dotsByDay[isoDay];

                return (
                  <Pressable
                    key={isoDay}
                    onPress={() =>
                      setSelectedDay((curr) => (curr === isoDay ? null : isoDay))
                    }
                    accessibilityLabel={`Dia ${dayNum}`}
                    style={({ pressed }) => [
                      styles.gridCell,
                      {
                        borderRightColor: colors.border,
                        borderBottomColor: colors.border,
                        backgroundColor: isSelected
                          ? colors.surfaceMuted
                          : isToday
                            ? colors.accentSoft
                            : colors.surface,
                        opacity: pressed ? 0.78 : 1,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.dayNumberWrap,
                        isSelected && {
                          borderColor: colors.textPrimary,
                          borderWidth: 1,
                        },
                        !isSelected &&
                          isToday && {
                            borderColor: colors.accent,
                            borderWidth: 1,
                          },
                      ]}
                    >
                      <Text
                        style={[
                          TYPOGRAPHY.mono,
                          {
                            fontSize: 12,
                            lineHeight: 16,
                            color: isToday ? colors.accent : colors.textPrimary,
                            fontWeight: isToday || isSelected ? '600' : '400',
                          },
                        ]}
                      >
                        {dayNum}
                      </Text>
                    </View>

                    <View style={styles.dotsRow}>
                      {dots?.terracotta ? (
                        <View
                          style={[styles.dot, { backgroundColor: colors.accent }]}
                        />
                      ) : null}
                      {dots?.slate ? (
                        <View
                          style={[styles.dot, { backgroundColor: colors.partnerA }]}
                        />
                      ) : null}
                      {dots?.ochre ? (
                        <View
                          style={[styles.dot, { backgroundColor: colors.partnerB }]}
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

        {/* Legenda */}
        <View style={[styles.row, styles.legendRow]}>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.accent }]} />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
              Compromissos e cápsulas
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.partnerA }]} />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
              Marcos
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.partnerB }]} />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
              Estante e lugares
            </Text>
          </View>
        </View>
      </EditorialCard>

      {/* Cabeçalho da lista */}
      <View style={[styles.rowBetween, { marginBottom: SPACING.md }]}>
        <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
          {selectedDay
            ? `AGENDA DE ${formatDateBr(selectedDay)}`
            : `AGENDA DO MÊS (${items.length})`}
        </Text>
        {selectedDay ? (
          <Pressable
            onPress={() => setSelectedDay(null)}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
          >
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
              VER MÊS INTEIRO
            </Text>
          </Pressable>
        ) : null}
      </View>

      {/* Lista agregada */}
      {loading && items.length === 0 ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={colors.accent} />
        </View>
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon={
            <Calendar
              size={24}
              color={colors.textMuted}
              strokeWidth={ICON_STROKE_WIDTH}
            />
          }
          title={
            selectedDay
              ? 'Nada marcado neste dia.'
              : 'Nenhum registro neste mês.'
          }
          subtitle={
            selectedDay
              ? 'Toque novamente no dia para ver o mês inteiro ou adicione um compromisso.'
              : 'Use o botão acima para criar o primeiro compromisso do mês.'
          }
        />
      ) : (
        visibleItems.map((entry) => {
          const sourceLabel = SOURCE_LABELS[entry.source] ?? entry.source;
          const categoryLabel =
            entry.source === 'event' || entry.source === 'place'
              ? CATEGORY_LABELS[entry.category] ?? entry.category
              : null;

          return (
            <EditorialCard key={entry.id} style={{ marginBottom: SPACING.sm }}>
              <View style={styles.rowBetween}>
                <View style={[styles.row, { gap: SPACING.sm, flex: 1 }]}>
                  {renderSourceIcon(entry)}
                  <TagBadge
                    label={sourceLabel}
                    tone={getSourceTone(entry.source)}
                  />
                  {categoryLabel ? (
                    <TagBadge label={categoryLabel} tone="neutral" />
                  ) : null}
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                    {formatDateBr(entry.event_date)}
                    {entry.event_time ? ` · ${entry.event_time}` : ''}
                  </Text>
                </View>

                {entry.editable ? (
                  <View style={[styles.row, { gap: SPACING.md }]}>
                    <Pressable
                      onPress={() => startEdit(entry)}
                      accessibilityLabel="Editar compromisso"
                      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                    >
                      <Pencil
                        size={15}
                        color={colors.textSecondary}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    </Pressable>
                    <Pressable
                      onPress={() => void handleDelete(entry.source_id)}
                      accessibilityLabel="Remover compromisso"
                      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                    >
                      <Trash2
                        size={15}
                        color={colors.textMuted}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    </Pressable>
                  </View>
                ) : null}
              </View>

              <Text
                style={[
                  TYPOGRAPHY.heading,
                  { color: colors.textPrimary, marginTop: SPACING.sm },
                ]}
              >
                {entry.title}
              </Text>

              {entry.notes ? (
                <Text
                  style={[
                    TYPOGRAPHY.bodyUi,
                    { color: colors.textSecondary, marginTop: 2 },
                  ]}
                >
                  {entry.notes}
                </Text>
              ) : null}
            </EditorialCard>
          );
        })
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
  formRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  pill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  navButton: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekHeaderRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekHeaderCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  gridOuter: {
    borderTopWidth: 1,
    borderLeftWidth: 1,
  },
  gridRow: {
    flexDirection: 'row',
  },
  gridCell: {
    flex: 1,
    minHeight: 48,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  dayNumberWrap: {
    minWidth: 24,
    height: 24,
    borderRadius: RADII.badge,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 6,
    marginTop: 2,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  legendRow: {
    gap: SPACING.md,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  loadingWrap: {
    paddingVertical: SPACING.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
