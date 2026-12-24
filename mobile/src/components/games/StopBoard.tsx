import { Check, Clock, Hand, X } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { EditorialButton, EditorialCard, HairlineDivider, TagBadge } from '../EditorialPrimitives';

interface StopRoundHistory {
  round: number;
  letter: string | null;
  points: Record<string, number>;
}

interface StopBoardProps {
  state: Record<string, unknown>;
  players: Record<string, string>;
  myUserId: string;
  partnerAId?: string;
  partnerBId?: string;
  partnerAName: string;
  partnerBName: string;
  isActive: boolean;
  onSubmitMove: (move: Record<string, unknown>) => void;
}

function formatSeconds(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function StopBoard({
  state,
  players,
  myUserId,
  partnerAId,
  partnerBId,
  partnerAName,
  partnerBName,
  isActive,
  onSubmitMove,
}: StopBoardProps) {
  const { colors } = useTheme();

  const phase = String(state.phase ?? 'lobby') as
    | 'lobby'
    | 'playing'
    | 'collecting'
    | 'review'
    | 'finished';
  const categories = useMemo(
    () => (Array.isArray(state.categories) ? (state.categories as string[]) : []),
    [state.categories],
  );
  const roundsTotal = Number(state.rounds_total ?? 3);
  const roundSeconds = Number(state.round_seconds ?? 90);
  const currentRound = Number(state.current_round ?? 1);
  const currentLetter =
    typeof state.current_letter === 'string' ? state.current_letter : null;
  const roundStartedAt =
    typeof state.round_started_at === 'string' ? state.round_started_at : null;
  const stoppedAt =
    typeof state.stopped_at === 'string' ? state.stopped_at : null;

  const readyMap = (state.ready as Record<string, boolean> | undefined) ?? {};
  const submittedMap = (state.submitted as Record<string, boolean> | undefined) ?? {};
  const scoresMap = (state.scores as Record<string, number> | undefined) ?? {};
  const answersMap =
    (state.answers as Record<string, Record<string, string>> | undefined) ?? {};
  const validMap =
    (state.valid as Record<string, Record<string, boolean>> | undefined) ?? {};
  const roundPointsMap = (state.round_points as Record<string, number> | undefined) ?? {};
  const roundCatPointsMap =
    (state.round_category_points as Record<string, Record<string, number>> | undefined) ?? {};
  const confirmedMap =
    (state.confirmed_round as Record<string, boolean> | undefined) ?? {};
  const roundsHistory =
    (state.rounds_history as StopRoundHistory[] | undefined) ?? [];

  const uidA = partnerAId ?? players.a ?? '';
  const uidB = partnerBId ?? players.b ?? '';
  const opponentId = myUserId === uidA ? uidB : uidA;
  const myReady = Boolean(readyMap[myUserId]);
  const opponentReady = Boolean(readyMap[opponentId]);
  const mySubmitted = Boolean(submittedMap[myUserId]);
  const myConfirmed = Boolean(confirmedMap[myUserId]);

  const [draft, setDraft] = useState<Record<string, string>>({});
  const draftRef = useRef<Record<string, string>>({});
  draftRef.current = draft;

  const [secondsLeft, setSecondsLeft] = useState<number>(roundSeconds);
  const [canForceReview, setCanForceReview] = useState(false);

  const autoSentRoundRef = useRef<string | null>(null);
  const timeoutSentRoundRef = useRef<string | null>(null);

  // Limpa rascunho ao iniciar nova rodada
  useEffect(() => {
    if (phase === 'lobby') {
      setDraft({});
      autoSentRoundRef.current = null;
      timeoutSentRoundRef.current = null;
      setCanForceReview(false);
    }
  }, [phase, currentRound]);

  // Cronômetro sincronizado pelo timestamp do servidor
  useEffect(() => {
    if (phase !== 'playing' || !roundStartedAt) {
      setSecondsLeft(roundSeconds);
      return;
    }
    const startMs = new Date(roundStartedAt).getTime();
    const tick = () => {
      const elapsed = (Date.now() - startMs) / 1000;
      const rem = Math.max(0, Math.ceil(roundSeconds - elapsed));
      setSecondsLeft(rem);
      const roundKey = `${currentRound}_${roundStartedAt}`;
      if (rem <= 0 && !mySubmitted && timeoutSentRoundRef.current !== roundKey) {
        timeoutSentRoundRef.current = roundKey;
        onSubmitMove({ action: 'timeout', answers: draftRef.current });
      }
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [phase, roundStartedAt, roundSeconds, currentRound, mySubmitted, onSubmitMove]);

  // Auto-envio imediato quando o parceiro aperta STOP! (phase === 'collecting')
  useEffect(() => {
    if (phase !== 'collecting') {
      setCanForceReview(false);
      return;
    }
    const roundKey = `${currentRound}_${roundStartedAt ?? ''}`;
    if (!mySubmitted && autoSentRoundRef.current !== roundKey) {
      autoSentRoundRef.current = roundKey;
      onSubmitMove({ action: 'submit', answers: draftRef.current });
    }
    const baseMs = stoppedAt ? new Date(stoppedAt).getTime() : Date.now();
    const waitMs = Math.max(0, 6000 - (Date.now() - baseMs));
    const t = setTimeout(() => setCanForceReview(true), waitMs);
    return () => clearTimeout(t);
  }, [phase, mySubmitted, currentRound, roundStartedAt, stoppedAt, onSubmitMove]);

  const scoreA = Number(scoresMap[uidA] ?? 0);
  const scoreB = Number(scoresMap[uidB] ?? 0);

  return (
    <View style={{ gap: SPACING.md }}>
      {/* Cabeçalho de placar e rodada */}
      <View style={[styles.scoreHeader, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}>
        <View style={styles.scoreCol}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
            {partnerAName.toUpperCase()}
          </Text>
          <Text style={[TYPOGRAPHY.mono, { color: colors.partnerA, fontWeight: '600', fontSize: 18 }]}>
            {scoreA}
          </Text>
        </View>
        <View style={[styles.scoreCol, { alignItems: 'center' }]}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>RODADA</Text>
          <Text style={[TYPOGRAPHY.mono, { color: colors.textPrimary, fontWeight: '600' }]}>
            {Math.min(currentRound, roundsTotal)}/{roundsTotal}
          </Text>
        </View>
        <View style={[styles.scoreCol, { alignItems: 'flex-end' }]}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
            {partnerBName.toUpperCase()}
          </Text>
          <Text style={[TYPOGRAPHY.mono, { color: colors.partnerB, fontWeight: '600', fontSize: 18 }]}>
            {scoreB}
          </Text>
        </View>
      </View>

      {/* FASE 1: LOBBY SÍNCRONO */}
      {phase === 'lobby' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View style={styles.rowBetween}>
            <TagBadge label="Sala de espera" tone="accent" />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              {roundSeconds}S POR RODADA
            </Text>
          </View>

          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
            Quando os dois tocarem em &ldquo;Estou pronto&rdquo;, a letra será sorteada ao mesmo tempo.
          </Text>

          <View style={[styles.row, { gap: 6 }]}>
            {categories.map((cat) => (
              <View
                key={cat}
                style={[
                  styles.catChip,
                  { borderColor: colors.border, backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {cat.toUpperCase()}
                </Text>
              </View>
            ))}
          </View>

          <View style={[styles.readyRow, { borderColor: colors.border }]}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: myReady ? colors.success : colors.textMuted }]}>
              VOCÊ: {myReady ? 'PRONTO' : 'AGUARDANDO'}
            </Text>
            <Text
              style={[
                TYPOGRAPHY.monoSmall,
                { color: opponentReady ? colors.success : colors.textMuted },
              ]}
            >
              PARCEIRO: {opponentReady ? 'PRONTO' : 'AGUARDANDO'}
            </Text>
          </View>

          <EditorialButton
            label={myReady ? 'Aguardando parceiro...' : 'Estou pronto'}
            disabled={myReady}
            onPress={() => onSubmitMove({ action: 'ready' })}
          />
        </View>
      ) : null}

      {/* FASE 2: JOGANDO AO VIVO */}
      {phase === 'playing' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View style={[styles.letterBanner, { borderColor: colors.borderStrong, backgroundColor: colors.surfaceMuted }]}>
            <View>
              <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>LETRA DA RODADA</Text>
              <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, fontSize: 44, lineHeight: 50 }]}>
                {currentLetter ?? '—'}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <View style={[styles.row, { gap: 4 }]}>
                <Clock
                  size={14}
                  color={secondsLeft <= 15 ? colors.accent : colors.textSecondary}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
                <Text
                  style={[
                    TYPOGRAPHY.mono,
                    {
                      color: secondsLeft <= 15 ? colors.accent : colors.textPrimary,
                      fontSize: 20,
                      fontWeight: '600',
                    },
                  ]}
                >
                  {formatSeconds(secondsLeft)}
                </Text>
              </View>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, marginTop: 2 }]}>
                TEMPO RESTANTE
              </Text>
            </View>
          </View>

          <View style={{ gap: SPACING.sm }}>
            {categories.map((cat) => (
              <View key={cat}>
                <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 4 }]}>
                  {cat.toUpperCase()}
                </Text>
                <TextInput
                  value={draft[cat] ?? ''}
                  onChangeText={(val) => setDraft((prev) => ({ ...prev, [cat]: val }))}
                  placeholder=""
                  autoCapitalize="words"
                  style={[
                    TYPOGRAPHY.bodyUi,
                    styles.answerInput,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                      color: colors.textPrimary,
                    },
                  ]}
                />
              </View>
            ))}
          </View>

          <EditorialButton
            label="STOP!"
            icon={<Hand size={16} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={() => onSubmitMove({ action: 'stop', answers: draft })}
          />
        </View>
      ) : null}

      {/* FASE 3: COLETANDO RESPOSTAS */}
      {phase === 'collecting' && isActive ? (
        <View style={{ gap: SPACING.md, alignItems: 'center', paddingVertical: SPACING.md }}>
          <TagBadge label={`STOP! · Letra ${currentLetter ?? ''}`} tone="accent" />
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, textAlign: 'center' }]}>
            Sincronizando as respostas da rodada...
          </Text>
          {canForceReview ? (
            <EditorialButton
              label="Avançar para conferência"
              variant="secondary"
              onPress={() => onSubmitMove({ action: 'force_review' })}
            />
          ) : null}
        </View>
      ) : null}

      {/* FASE 4: CONFERÊNCIA E PONTUAÇÃO */}
      {phase === 'review' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View style={styles.rowBetween}>
            <TagBadge label={`Conferência · Letra ${currentLetter ?? ''}`} tone="accent" />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              TOQUE PARA VALIDAR OU ANULAR
            </Text>
          </View>

          {categories.map((cat) => {
            const ansA = answersMap[uidA]?.[cat] ?? '';
            const ansB = answersMap[uidB]?.[cat] ?? '';
            const validA = Boolean(validMap[uidA]?.[cat]);
            const validB = Boolean(validMap[uidB]?.[cat]);
            const ptsA = Number(roundCatPointsMap[uidA]?.[cat] ?? 0);
            const ptsB = Number(roundCatPointsMap[uidB]?.[cat] ?? 0);

            return (
              <View
                key={cat}
                style={[styles.reviewCard, { borderColor: colors.border, backgroundColor: colors.surface }]}
              >
                <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
                  {cat.toUpperCase()}
                </Text>
                <View style={styles.reviewCols}>
                  <Pressable
                    onPress={() =>
                      onSubmitMove({
                        action: 'toggle_valid',
                        target_user_id: uidA,
                        category: cat,
                      })
                    }
                    style={[
                      styles.reviewCell,
                      {
                        borderColor: validA ? colors.partnerA : colors.border,
                        backgroundColor: validA ? colors.surface : colors.surfaceMuted,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
                        {partnerAName.toUpperCase()}
                      </Text>
                      <View style={[styles.row, { gap: 4 }]}>
                        {validA ? (
                          <Check size={13} color={colors.success} strokeWidth={ICON_STROKE_WIDTH} />
                        ) : (
                          <X size={13} color={colors.danger} strokeWidth={ICON_STROKE_WIDTH} />
                        )}
                        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                          +{ptsA}
                        </Text>
                      </View>
                    </View>
                    <Text
                      style={[
                        TYPOGRAPHY.bodyUi,
                        {
                          color: ansA ? colors.textPrimary : colors.textMuted,
                          textDecorationLine: !validA && ansA ? 'line-through' : 'none',
                          marginTop: 4,
                        },
                      ]}
                    >
                      {ansA || '—'}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      onSubmitMove({
                        action: 'toggle_valid',
                        target_user_id: uidB,
                        category: cat,
                      })
                    }
                    style={[
                      styles.reviewCell,
                      {
                        borderColor: validB ? colors.partnerB : colors.border,
                        backgroundColor: validB ? colors.surface : colors.surfaceMuted,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
                        {partnerBName.toUpperCase()}
                      </Text>
                      <View style={[styles.row, { gap: 4 }]}>
                        {validB ? (
                          <Check size={13} color={colors.success} strokeWidth={ICON_STROKE_WIDTH} />
                        ) : (
                          <X size={13} color={colors.danger} strokeWidth={ICON_STROKE_WIDTH} />
                        )}
                        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                          +{ptsB}
                        </Text>
                      </View>
                    </View>
                    <Text
                      style={[
                        TYPOGRAPHY.bodyUi,
                        {
                          color: ansB ? colors.textPrimary : colors.textMuted,
                          textDecorationLine: !validB && ansB ? 'line-through' : 'none',
                          marginTop: 4,
                        },
                      ]}
                    >
                      {ansB || '—'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}

          <View style={[styles.readyRow, { borderColor: colors.border }]}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
              RODADA {partnerAName.toUpperCase()}: +{Number(roundPointsMap[uidA] ?? 0)}
            </Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
              RODADA {partnerBName.toUpperCase()}: +{Number(roundPointsMap[uidB] ?? 0)}
            </Text>
          </View>

          <EditorialButton
            label={
              myConfirmed
                ? 'Aguardando parceiro confirmar...'
                : currentRound >= roundsTotal
                  ? 'Confirmar e encerrar partida'
                  : 'Confirmar rodada'
            }
            disabled={myConfirmed}
            onPress={() => onSubmitMove({ action: 'confirm_round' })}
          />
        </View>
      ) : null}

      {/* HISTÓRICO DE RODADAS / FINAL */}
      {roundsHistory.length > 0 ? (
        <EditorialCard>
          <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
            HISTÓRICO DE RODADAS
          </Text>
          <HairlineDivider style={{ marginVertical: SPACING.sm }} />
          {roundsHistory.map((r) => (
            <View
              key={r.round}
              style={[styles.rowBetween, { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }]}
            >
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                R{r.round} · LETRA {r.letter ?? '—'}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                {partnerAName} +{Number(r.points?.[uidA] ?? 0)} · {partnerBName} +
                {Number(r.points?.[uidB] ?? 0)}
              </Text>
            </View>
          ))}
        </EditorialCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
  scoreHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  scoreCol: {
    flex: 1,
  },
  catChip: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  readyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: SPACING.sm,
  },
  letterBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.card,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  answerInput: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
  },
  reviewCard: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.sm,
  },
  reviewCols: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  reviewCell: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.sm,
  },
});
