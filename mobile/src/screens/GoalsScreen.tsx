import { Check, Pencil, Plus, Target, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { api, ApiError } from '../api/client';
import { Goal, GoalCategory, GoalHorizon, GoalStatus } from '../api/types';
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
import { FONTS, ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr, parseBrDateToIso } from '../utils/format';

const CATEGORY_LABELS: Record<GoalCategory, string> = {
  casa: 'Casa',
  viagem: 'Viagem',
  financas: 'Finanças',
  saude: 'Saúde',
  carreira: 'Carreira',
  casal: 'Casal',
  outro: 'Outro',
};

const HORIZON_LABELS: Record<GoalHorizon, string> = {
  curto_prazo: 'Curto prazo',
  medio_prazo: 'Médio prazo',
  longo_prazo: 'Longo prazo',
  sonho: 'Sonho',
};

const STATUS_LABELS: Record<GoalStatus, string> = {
  planejada: 'Planejada',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
  pausada: 'Pausada',
};

const ALL_CATEGORIES: GoalCategory[] = ['casal', 'casa', 'viagem', 'financas', 'saude', 'carreira', 'outro'];
const ALL_HORIZONS: GoalHorizon[] = ['curto_prazo', 'medio_prazo', 'longo_prazo', 'sonho'];
const ALL_STATUSES: GoalStatus[] = ['planejada', 'em_andamento', 'concluida', 'pausada'];

type StatusFilter = 'ativas' | 'concluida' | 'todas';

export function GoalsScreen() {
  const { colors } = useTheme();
  const scrollRef = useRef<ScrollView | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [filter, setFilter] = useState<StatusFilter>('ativas');
  const [horizonFilter, setHorizonFilter] = useState<GoalHorizon | 'todos'>('todos');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GoalCategory>('casal');
  const [horizon, setHorizon] = useState<GoalHorizon>('medio_prazo');
  const [goalStatus, setGoalStatus] = useState<GoalStatus>('em_andamento');
  const [targetDate, setTargetDate] = useState('');

  const [stepDrafts, setStepDrafts] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadGoals = useCallback(async () => {
    try {
      const list = await api.listGoals();
      setGoals(list);
      setOfflineMode(false);
      setError(null);
      await setCached('goals', list);
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<Goal[]>('goals');
        if (cached) {
          setGoals(cached);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar metas.');
    }
  }, []);

  useEffect(() => {
    void loadGoals();
  }, [loadGoals]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadGoals();
    setRefreshing(false);
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setCategory('casal');
    setHorizon('medio_prazo');
    setGoalStatus('em_andamento');
    setTargetDate('');
    setShowForm(false);
  };

  const startEdit = (g: Goal) => {
    setEditingId(g.id);
    setTitle(g.title);
    setDescription(g.description ?? '');
    setCategory(g.category);
    setHorizon(g.horizon);
    setGoalStatus(g.status);
    setTargetDate(g.target_date ? formatDateBr(g.target_date) : '');
    setShowForm(true);
    setError(null);
    setStatusMsg(null);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const handleSaveGoal = async () => {
    if (!title.trim()) {
      setError('Informe o título da meta.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const isoDate = targetDate.trim() ? parseBrDateToIso(targetDate.trim()) : null;
      if (editingId) {
        await api.updateGoal(editingId, {
          title: title.trim(),
          description: description.trim() || null,
          category,
          horizon,
          status: goalStatus,
          target_date: isoDate,
        });
        setStatusMsg('Meta atualizada.');
      } else {
        await api.createGoal({
          title: title.trim(),
          description: description.trim() || null,
          category,
          horizon,
          status: goalStatus,
          target_date: isoDate,
        });
        setStatusMsg('Meta registrada.');
      }
      resetForm();
      await loadGoals();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar meta.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    try {
      await api.deleteGoal(goalId);
      setConfirmDeleteId(null);
      setGoals((prev) => prev.filter((g) => g.id !== goalId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao apagar meta.');
    }
  };

  const handleAdvanceProgress = async (g: Goal, nextProgress: number) => {
    const clamped = Math.max(0, Math.min(100, nextProgress));
    try {
      const updated = await api.updateGoal(g.id, {
        progress: clamped,
        status: clamped >= 100 ? 'concluida' : 'em_andamento',
      });
      setGoals((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar progresso.');
    }
  };

  const handleAddStep = async (goalId: string) => {
    const text = (stepDrafts[goalId] ?? '').trim();
    if (!text) return;
    try {
      const updated = await api.createGoalStep(goalId, { title: text });
      setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      setStepDrafts((prev) => ({ ...prev, [goalId]: '' }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao adicionar etapa.');
    }
  };

  const handleToggleStep = async (goalId: string, stepId: string, isDone: boolean) => {
    try {
      const updated = await api.updateGoalStep(goalId, stepId, { is_done: !isDone });
      setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar etapa.');
    }
  };

  const handleDeleteStep = async (goalId: string, stepId: string) => {
    try {
      const updated = await api.deleteGoalStep(goalId, stepId);
      setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover etapa.');
    }
  };

  const filteredGoals = goals.filter((g) => {
    if (filter === 'ativas' && g.status === 'concluida') return false;
    if (filter === 'concluida' && g.status !== 'concluida') return false;
    if (horizonFilter !== 'todos' && g.horizon !== horizonFilter) return false;
    return true;
  });

  const activeCount = goals.filter((g) => g.status !== 'concluida').length;
  const doneCount = goals.filter((g) => g.status === 'concluida').length;

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.scroll, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      <View style={styles.inner}>
        <View style={styles.headerRow}>
          <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Metas</Text>
          <EditorialButton
            label={showForm ? 'Fechar' : 'Nova meta'}
            variant="secondary"
            icon={showForm ? undefined : <Plus size={14} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => {
              if (showForm) resetForm();
              else setShowForm(true);
            }}
          />
        </View>

        <OfflineBanner visible={offlineMode} />
        <ErrorBanner message={error} />
        <StatusBanner message={statusMsg} />

        {/* Resumo numérico discreto */}
        {goals.length > 0 ? (
          <View style={[styles.summaryBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.summaryItem}>
              <Text style={[TYPOGRAPHY.mono, { color: colors.textPrimary, fontSize: 16 }]}>
                {activeCount}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>EM ABERTO</Text>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
            <View style={styles.summaryItem}>
              <Text style={[TYPOGRAPHY.mono, { color: colors.success, fontSize: 16 }]}>
                {doneCount}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>CONCLUÍDAS</Text>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
            <View style={styles.summaryItem}>
              <Text style={[TYPOGRAPHY.mono, { color: colors.accent, fontSize: 16 }]}>
                {goals.length > 0
                  ? `${Math.round(goals.reduce((acc, g) => acc + g.progress, 0) / goals.length)}%`
                  : '0%'}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>MÉDIA GERAL</Text>
            </View>
          </View>
        ) : null}

        {/* Formulário de criação/edição */}
        {showForm ? (
          <EditorialCard style={{ gap: SPACING.md }}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
              {editingId ? 'EDITAR META' : 'NOVA META'}
            </Text>
            <EditorialInput
              label="TÍTULO"
              value={title}
              onChangeText={setTitle}
              placeholder=""
            />
            <EditorialInput
              label="NOTAS (OPCIONAL)"
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              placeholder=""
            />
            <EditorialInput
              label="PRAZO ALVO (DD/MM/AAAA, OPCIONAL)"
              value={targetDate}
              onChangeText={setTargetDate}
              placeholder=""
            />

            <View style={{ gap: SPACING.xs }}>
              <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>CATEGORIA</Text>
              <View style={styles.chipRow}>
                {ALL_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accentSoft : colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? colors.accent : colors.textSecondary },
                        ]}
                      >
                        {CATEGORY_LABELS[cat]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: SPACING.xs }}>
              <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>HORIZONTE</Text>
              <View style={styles.chipRow}>
                {ALL_HORIZONS.map((hor) => {
                  const active = horizon === hor;
                  return (
                    <Pressable
                      key={hor}
                      onPress={() => setHorizon(hor)}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accentSoft : colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? colors.accent : colors.textSecondary },
                        ]}
                      >
                        {HORIZON_LABELS[hor]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: SPACING.xs }}>
              <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>STATUS</Text>
              <View style={styles.chipRow}>
                {ALL_STATUSES.map((st) => {
                  const active = goalStatus === st;
                  return (
                    <Pressable
                      key={st}
                      onPress={() => setGoalStatus(st)}
                      style={[
                        styles.chip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accentSoft : colors.surface,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: active ? colors.accent : colors.textSecondary },
                        ]}
                      >
                        {STATUS_LABELS[st]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.formActions}>
              <EditorialButton
                label={submitting ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Salvar meta'}
                disabled={submitting}
                onPress={() => void handleSaveGoal()}
              />
              <EditorialButton label="Cancelar" variant="secondary" onPress={resetForm} />
            </View>
          </EditorialCard>
        ) : null}

        {/* Filtros */}
        <View style={styles.filterRow}>
          {(['ativas', 'concluida', 'todas'] as StatusFilter[]).map((f) => {
            const active = filter === f;
            const label = f === 'ativas' ? 'EM ABERTO' : f === 'concluida' ? 'CONCLUÍDAS' : 'TODAS';
            return (
              <Pressable
                key={f}
                onPress={() => setFilter(f)}
                style={[
                  styles.filterChip,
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
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.filterRow}>
          <Pressable
            onPress={() => setHorizonFilter('todos')}
            style={[
              styles.filterChip,
              {
                borderColor: horizonFilter === 'todos' ? colors.textPrimary : colors.border,
                backgroundColor: colors.surface,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.monoSmall,
                { color: horizonFilter === 'todos' ? colors.textPrimary : colors.textSecondary },
              ]}
            >
              TODOS OS PRAZOS
            </Text>
          </Pressable>
          {ALL_HORIZONS.map((hor) => {
            const active = horizonFilter === hor;
            return (
              <Pressable
                key={hor}
                onPress={() => setHorizonFilter(hor)}
                style={[
                  styles.filterChip,
                  {
                    borderColor: active ? colors.textPrimary : colors.border,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.monoSmall,
                    { color: active ? colors.textPrimary : colors.textSecondary },
                  ]}
                >
                  {HORIZON_LABELS[hor].toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Lista de metas */}
        {filteredGoals.length === 0 ? (
          <EmptyState
            icon={<Target size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
            title="Nenhuma meta registrada."
          />
        ) : (
          filteredGoals.map((goal) => (
            <EditorialCard key={goal.id} style={{ gap: SPACING.sm }}>
              <View style={styles.cardTop}>
                <View style={styles.badgesRow}>
                  <TagBadge label={CATEGORY_LABELS[goal.category]} />
                  <TagBadge label={HORIZON_LABELS[goal.horizon]} />
                  {goal.status === 'concluida' ? (
                    <TagBadge label="Concluída" tone="accent" />
                  ) : goal.status === 'pausada' ? (
                    <TagBadge label="Pausada" />
                  ) : null}
                </View>
                <View style={styles.cardIcons}>
                  {goal.target_date ? (
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                      {formatDateBr(goal.target_date)}
                    </Text>
                  ) : null}
                  <Pressable onPress={() => startEdit(goal)} hitSlop={8}>
                    <Pencil size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      setConfirmDeleteId(confirmDeleteId === goal.id ? null : goal.id)
                    }
                    hitSlop={8}
                  >
                    <Trash2 size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  </Pressable>
                </View>
              </View>

              <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>{goal.title}</Text>
              {goal.description ? (
                <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textSecondary, fontSize: 14, lineHeight: 20 }]}>
                  {goal.description}
                </Text>
              ) : null}

              {/* Barra de progresso fina */}
              <View style={styles.progressBlock}>
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceMuted }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${goal.progress}%`,
                        backgroundColor: goal.progress >= 100 ? colors.success : colors.accent,
                      },
                    ]}
                  />
                </View>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                  {goal.progress}%
                </Text>
              </View>

              {/* Ações rápidas de progresso quando não há etapas */}
              {goal.steps.length === 0 && goal.status !== 'concluida' ? (
                <View style={styles.quickRow}>
                  <Pressable
                    onPress={() => void handleAdvanceProgress(goal, goal.progress + 25)}
                    style={[styles.quickBtn, { borderColor: colors.border }]}
                  >
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>+25%</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleAdvanceProgress(goal, 100)}
                    style={[styles.quickBtn, { borderColor: colors.border }]}
                  >
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>Concluir</Text>
                  </Pressable>
                </View>
              ) : null}

              {/* Etapas / Subtarefas */}
              <View style={[styles.stepsSection, { borderTopColor: colors.border }]}>
                {goal.steps.map((step) => (
                  <View key={step.id} style={styles.stepRow}>
                    <Pressable
                      onPress={() => void handleToggleStep(goal.id, step.id, step.is_done)}
                      style={styles.stepMain}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          {
                            borderColor: step.is_done ? colors.accent : colors.borderStrong,
                            backgroundColor: step.is_done ? colors.accent : 'transparent',
                          },
                        ]}
                      >
                        {step.is_done ? (
                          <Check size={11} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.stepText,
                          {
                            color: step.is_done ? colors.textMuted : colors.textPrimary,
                            textDecorationLine: step.is_done ? 'line-through' : 'none',
                          },
                        ]}
                      >
                        {step.title}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleDeleteStep(goal.id, step.id)}
                      hitSlop={8}
                    >
                      <Trash2 size={12} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                    </Pressable>
                  </View>
                ))}

                {/* Adicionar etapa */}
                <View style={styles.addStepRow}>
                  <TextInput
                    value={stepDrafts[goal.id] ?? ''}
                    onChangeText={(txt) =>
                      setStepDrafts((prev) => ({ ...prev, [goal.id]: txt }))
                    }
                    onSubmitEditing={() => void handleAddStep(goal.id)}
                    placeholder="Adicionar etapa..."
                    placeholderTextColor={colors.textMuted}
                    style={[
                      styles.stepInput,
                      {
                        color: colors.textPrimary,
                        borderColor: colors.border,
                        backgroundColor: colors.bg,
                      },
                    ]}
                  />
                  <Pressable
                    onPress={() => void handleAddStep(goal.id)}
                    style={[styles.stepAddBtn, { borderColor: colors.border }]}
                  >
                    <Plus size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
                  </Pressable>
                </View>
              </View>

              {/* Confirmação inline de exclusão */}
              {confirmDeleteId === goal.id ? (
                <View style={[styles.deleteConfirm, { borderTopColor: colors.border }]}>
                  <Text style={[TYPOGRAPHY.bodyUi, { fontSize: 13, color: colors.textSecondary }]}>
                    Apagar esta meta?
                  </Text>
                  <View style={styles.deleteActions}>
                    <Pressable
                      onPress={() => void handleDeleteGoal(goal.id)}
                      style={[styles.deleteBtn, { backgroundColor: colors.danger }]}
                    >
                      <Text style={styles.deleteBtnText}>Apagar</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setConfirmDeleteId(null)}
                      style={[styles.cancelBtn, { borderColor: colors.border }]}
                    >
                      <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
                        Cancelar
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </EditorialCard>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    width: '100%',
  },
  content: {
    padding: SPACING.screen,
    paddingBottom: SPACING.xxxl,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH,
    gap: SPACING.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderWidth: 1,
    borderRadius: RADII.card,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  summaryItem: {
    alignItems: 'center',
    gap: 2,
  },
  summaryDivider: {
    width: 1,
    height: 24,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  chip: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
  formActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  filterChip: {
    height: 34,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.xs,
    flexWrap: 'wrap',
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  cardIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  progressBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  quickRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  quickBtn: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  stepsSection: {
    borderTopWidth: 1,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: 2,
  },
  stepMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  checkbox: {
    width: 16,
    height: 16,
    borderWidth: 1,
    borderRadius: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    flex: 1,
  },
  addStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: 4,
  },
  stepInput: {
    flex: 1,
    height: 34,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
  },
  stepAddBtn: {
    width: 34,
    height: 34,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteConfirm: {
    borderTopWidth: 1,
    paddingTop: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  deleteActions: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  deleteBtn: {
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  deleteBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    color: '#FFFDFA',
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  cancelBtnText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
  },
});
