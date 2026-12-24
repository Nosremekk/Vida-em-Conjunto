import { Clock, PenTool, Send, SkipForward } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { EditorialButton, EditorialCard, HairlineDivider, TagBadge } from '../EditorialPrimitives';
import { SketchPad, SketchStroke } from '../SketchPad';

interface DrawGuessItem {
  text: string;
  by: string;
  correct: boolean;
  at?: string;
}

interface DrawGuessRoundHistory {
  round: number;
  drawer_id: string | null;
  guesser_id: string | null;
  secret_word: string | null;
  winner_id: string | null;
  reason: string;
  points: Record<string, number>;
}

interface DrawGuessBoardProps {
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

const MAX_SEND_STROKES = 120;
const MAX_SEND_POINTS_PER_STROKE = 200;

function formatSeconds(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function downsamplePoints(points: [number, number][], maxPts: number): [number, number][] {
  if (points.length <= maxPts) return points;
  const result: [number, number][] = [];
  const step = (points.length - 1) / (maxPts - 1);
  for (let i = 0; i < maxPts; i += 1) {
    result.push(points[Math.round(i * step)]);
  }
  return result;
}

function normalizeStrokes(
  strokes: SketchStroke[],
  width: number,
  height: number,
): SketchStroke[] {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return strokes.slice(-MAX_SEND_STROKES).map((s) => {
    const sampled = downsamplePoints(s.points, MAX_SEND_POINTS_PER_STROKE);
    const points: [number, number][] = sampled.map(([x, y]) => [
      Math.max(0, Math.min(1000, Math.round((x / w) * 10000) / 10)),
      Math.max(0, Math.min(1000, Math.round((y / h) * 10000) / 10)),
    ]);
    return { color: s.color, points };
  });
}

function strokeToScaledPath(
  points: [number, number][],
  width: number,
  height: number,
): string {
  if (points.length === 0) return '';
  const sx = width / 1000;
  const sy = height / 1000;
  if (points.length === 1) {
    const x = points[0][0] * sx;
    const y = points[0][1] * sy;
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.5).toFixed(1)} ${(y + 0.5).toFixed(1)}`;
  }
  return points
    .map(
      ([px, py], idx) =>
        `${idx === 0 ? 'M' : 'L'} ${(px * sx).toFixed(1)} ${(py * sy).toFixed(1)}`,
    )
    .join(' ');
}

function reasonLabel(reason: string | null): string {
  if (reason === 'guessed') return 'Palavra descoberta';
  if (reason === 'timeout') return 'Tempo esgotado';
  if (reason === 'gave_up') return 'Rodada pulada';
  return 'Rodada encerrada';
}

function ReadonlyCanvas({ strokes }: { strokes: SketchStroke[] }) {
  const { colors } = useTheme();
  const [size, setSize] = useState({ width: 320, height: 220 });

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize({ width, height });
    }
  };

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.readonlyCanvas,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Svg width={size.width} height={size.height}>
        {strokes.map((s, idx) => (
          <Path
            key={idx}
            d={strokeToScaledPath(s.points, size.width, size.height)}
            stroke={s.color || colors.textPrimary}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </Svg>
      {strokes.length === 0 ? (
        <View style={styles.canvasPlaceholder} pointerEvents="none">
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
            AGUARDANDO OS PRIMEIROS TRAÇOS
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function DrawGuessBoard({
  state,
  players,
  myUserId,
  partnerAId,
  partnerBId,
  partnerAName,
  partnerBName,
  isActive,
  onSubmitMove,
}: DrawGuessBoardProps) {
  const { colors } = useTheme();

  const phase = String(state.phase ?? 'lobby') as
    | 'lobby'
    | 'choosing'
    | 'drawing'
    | 'round_end'
    | 'finished';
  const roundsTotal = Number(state.rounds_total ?? 4);
  const roundSeconds = Number(state.round_seconds ?? 90);
  const currentRound = Number(state.current_round ?? 1);
  const drawerId = typeof state.drawer_id === 'string' ? state.drawer_id : '';
  const guesserId = typeof state.guesser_id === 'string' ? state.guesser_id : '';
  const isDrawer = myUserId === drawerId;
  const isGuesser = myUserId === guesserId;

  const readyMap = (state.ready as Record<string, boolean> | undefined) ?? {};
  const scoresMap = (state.scores as Record<string, number> | undefined) ?? {};
  const roundPointsMap = (state.round_points as Record<string, number> | undefined) ?? {};
  const wordChoices = useMemo(
    () => (Array.isArray(state.word_choices) ? (state.word_choices as string[]) : []),
    [state.word_choices],
  );
  const secretWord = typeof state.secret_word === 'string' ? state.secret_word : null;
  const wordLength = Number(state.word_length ?? 0);
  const roundStartedAt =
    typeof state.round_started_at === 'string' ? state.round_started_at : null;
  const roundEndReason =
    typeof state.round_end_reason === 'string' ? state.round_end_reason : null;
  const roundWinnerId =
    typeof state.round_winner_id === 'string' ? state.round_winner_id : null;
  const remoteStrokes = useMemo(
    () => (Array.isArray(state.strokes) ? (state.strokes as SketchStroke[]) : []),
    [state.strokes],
  );
  const guesses = useMemo(
    () => (Array.isArray(state.guesses) ? (state.guesses as DrawGuessItem[]) : []),
    [state.guesses],
  );
  const roundsHistory = useMemo(
    () =>
      Array.isArray(state.rounds_history)
        ? (state.rounds_history as DrawGuessRoundHistory[])
        : [],
    [state.rounds_history],
  );

  const uidA = partnerAId ?? players.a ?? '';
  const uidB = partnerBId ?? players.b ?? '';
  const opponentId = myUserId === uidA ? uidB : uidA;
  const myReady = Boolean(readyMap[myUserId]);
  const opponentReady = Boolean(readyMap[opponentId]);

  const nameById = useCallback(
    (uid: string | null) => {
      if (!uid) return '';
      if (uid === uidA) return partnerAName;
      if (uid === uidB) return partnerBName;
      return 'Parceiro';
    },
    [uidA, uidB, partnerAName, partnerBName],
  );

  const [localStrokes, setLocalStrokes] = useState<SketchStroke[]>([]);
  const [canvasSize, setCanvasSize] = useState({ width: 320, height: 220 });
  const [guessDraft, setGuessDraft] = useState('');
  const [secondsLeft, setSecondsLeft] = useState<number>(roundSeconds);

  const lastSentSigRef = useRef<string>('[]');
  const timeoutSentRoundRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSubmitMoveRef = useRef(onSubmitMove);
  onSubmitMoveRef.current = onSubmitMove;

  const handleCanvasSizeChange = useCallback((width: number, height: number) => {
    setCanvasSize({ width, height });
  }, []);

  // Reseta estado local ao iniciar nova rodada
  useEffect(() => {
    if (phase === 'lobby' || phase === 'choosing') {
      setLocalStrokes([]);
      setGuessDraft('');
      lastSentSigRef.current = '[]';
      timeoutSentRoundRef.current = null;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    }
  }, [phase, currentRound]);

  // Debounce de ~250ms para sincronizar os traços do desenhista com o servidor
  useEffect(() => {
    if (!isActive || phase !== 'drawing' || !isDrawer) return;
    const normalized = normalizeStrokes(localStrokes, canvasSize.width, canvasSize.height);
    const sig = JSON.stringify(normalized);
    if (sig === lastSentSigRef.current) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      const prevWasEmpty = lastSentSigRef.current === '[]';
      lastSentSigRef.current = sig;
      if (normalized.length === 0) {
        if (!prevWasEmpty) {
          onSubmitMoveRef.current({ action: 'clear_canvas' });
        }
      } else {
        onSubmitMoveRef.current({ action: 'update_canvas', strokes: normalized });
      }
    }, 250);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [localStrokes, canvasSize.width, canvasSize.height, isActive, phase, isDrawer]);

  // Cronômetro sincronizado pelo timestamp do servidor
  useEffect(() => {
    if (!isActive || phase !== 'drawing' || !roundStartedAt) {
      setSecondsLeft(roundSeconds);
      return;
    }
    const startMs = new Date(roundStartedAt).getTime();
    const tick = () => {
      const elapsed = (Date.now() - startMs) / 1000;
      const rem = Math.max(0, Math.ceil(roundSeconds - elapsed));
      setSecondsLeft(rem);
      const roundKey = `${currentRound}_${roundStartedAt}`;
      if (rem <= 0 && timeoutSentRoundRef.current !== roundKey) {
        timeoutSentRoundRef.current = roundKey;
        onSubmitMoveRef.current({ action: 'timeout' });
      }
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [isActive, phase, roundStartedAt, roundSeconds, currentRound]);

  const handleSendGuess = () => {
    const cleaned = guessDraft.trim();
    if (!cleaned) return;
    onSubmitMove({ action: 'guess', text: cleaned });
    setGuessDraft('');
  };

  const scoreA = Number(scoresMap[uidA] ?? 0);
  const scoreB = Number(scoresMap[uidB] ?? 0);
  const dashesText = wordLength > 0 ? Array(wordLength).fill('_').join(' ') : '_';

  return (
    <View style={{ gap: SPACING.md }}>
      {/* Cabeçalho de placar e rodada */}
      <View
        style={[
          styles.scoreHeader,
          { borderColor: colors.border, backgroundColor: colors.surfaceMuted },
        ]}
      >
        <View style={styles.scoreCol}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
            {partnerAName.toUpperCase()}
          </Text>
          <Text
            style={[TYPOGRAPHY.mono, { color: colors.partnerA, fontWeight: '600', fontSize: 18 }]}
          >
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
          <Text
            style={[TYPOGRAPHY.mono, { color: colors.partnerB, fontWeight: '600', fontSize: 18 }]}
          >
            {scoreB}
          </Text>
        </View>
      </View>

      {/* FASE 1: LOBBY */}
      {phase === 'lobby' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View style={styles.rowBetween}>
            <TagBadge label="Sala de espera" tone="accent" />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              {roundsTotal} RODADAS · {roundSeconds}S
            </Text>
          </View>

          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
            Vocês se alternam desenhando e adivinhando. Quando os dois confirmarem, a primeira
            rodada começa.
          </Text>

          <View style={[styles.readyRow, { borderColor: colors.border }]}>
            <Text
              style={[
                TYPOGRAPHY.monoSmall,
                { color: myReady ? colors.success : colors.textMuted },
              ]}
            >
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

      {/* FASE 2: ESCOLHA DA PALAVRA */}
      {phase === 'choosing' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View style={styles.rowBetween}>
            <TagBadge
              label={isDrawer ? 'Sua vez de desenhar' : `Vez de ${nameById(drawerId)}`}
              tone="accent"
            />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              ESCOLHA DA PALAVRA
            </Text>
          </View>

          {isDrawer ? (
            <View style={{ gap: SPACING.sm }}>
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary }]}>
                Escolha uma das palavras abaixo para desenhar nesta rodada:
              </Text>
              <View style={styles.choicesRow}>
                {wordChoices.map((word, idx) => (
                  <Pressable
                    key={`${word}_${idx}`}
                    onPress={() => onSubmitMove({ action: 'choose_word', index: idx })}
                    style={({ pressed }) => [
                      styles.choiceBtn,
                      {
                        borderColor: colors.accent,
                        backgroundColor: pressed ? colors.accentSoft : colors.surface,
                      },
                    ]}
                  >
                    <PenTool size={15} color={colors.accent} strokeWidth={ICON_STROKE_WIDTH} />
                    <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>{word}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            <View style={[styles.waitingBox, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}>
              <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, textAlign: 'center' }]}>
                Aguardando {nameById(drawerId)} escolher a palavra secreta.
              </Text>
            </View>
          )}
        </View>
      ) : null}

      {/* FASE 3: DESENHANDO E ADIVINHANDO */}
      {phase === 'drawing' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View
            style={[
              styles.roundBanner,
              { borderColor: colors.borderStrong, backgroundColor: colors.surfaceMuted },
            ]}
          >
            <View style={{ flex: 1 }}>
              {isDrawer ? (
                <>
                  <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
                    SUA PALAVRA
                  </Text>
                  <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary, marginTop: 2 }]}>
                    {secretWord ?? '—'}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
                    {wordLength} {wordLength === 1 ? 'LETRA' : 'LETRAS'}
                  </Text>
                  <Text style={[styles.dashesText, { color: colors.textPrimary }]}>
                    {dashesText}
                  </Text>
                </>
              )}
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
                TEMPO
              </Text>
            </View>
          </View>

          {isDrawer ? (
            <>
              <SketchPad
                strokes={localStrokes}
                onChangeStrokes={setLocalStrokes}
                onSizeChange={handleCanvasSizeChange}
              />
              <View style={{ alignItems: 'flex-start' }}>
                <EditorialButton
                  label="Pular rodada"
                  variant="ghost"
                  icon={
                    <SkipForward
                      size={14}
                      color={colors.textSecondary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  }
                  onPress={() => onSubmitMove({ action: 'give_up_round' })}
                />
              </View>
            </>
          ) : (
            <>
              <ReadonlyCanvas strokes={remoteStrokes} />
              {isGuesser ? (
                <View style={styles.guessInputRow}>
                  <TextInput
                    value={guessDraft}
                    onChangeText={setGuessDraft}
                    placeholder="Digite seu palpite"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="send"
                    onSubmitEditing={handleSendGuess}
                    style={[
                      TYPOGRAPHY.bodyUi,
                      styles.guessInput,
                      {
                        borderColor: colors.borderStrong,
                        backgroundColor: colors.surface,
                        color: colors.textPrimary,
                      },
                    ]}
                  />
                  <EditorialButton
                    label="Chutar"
                    disabled={!guessDraft.trim()}
                    icon={<Send size={14} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
                    onPress={handleSendGuess}
                  />
                </View>
              ) : null}
            </>
          )}

          {/* Histórico de palpites em tempo real */}
          <View
            style={[
              styles.guessesBox,
              { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
          >
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
              PALPITES ({guesses.length})
            </Text>
            {guesses.length === 0 ? (
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                NENHUM PALPITE ENVIADO AINDA
              </Text>
            ) : (
              <View style={{ gap: 4 }}>
                {[...guesses].reverse().map((g, idx) => (
                  <View
                    key={`${g.at ?? idx}_${idx}`}
                    style={[
                      styles.guessItem,
                      {
                        borderBottomColor: colors.border,
                        borderBottomWidth: idx === guesses.length - 1 ? 0 : 1,
                      },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.bodyUi, { color: g.correct ? colors.success : colors.textPrimary }]}>
                      {g.text}
                    </Text>
                    <Text
                      style={[
                        TYPOGRAPHY.monoSmall,
                        { color: g.correct ? colors.success : colors.textMuted },
                      ]}
                    >
                      {g.correct ? 'ACERTOU' : nameById(g.by).toUpperCase()}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      ) : null}

      {/* FASE 4: FIM DA RODADA */}
      {phase === 'round_end' && isActive ? (
        <View style={{ gap: SPACING.md }}>
          <View
            style={[
              styles.roundEndCard,
              { borderColor: colors.borderStrong, backgroundColor: colors.surfaceMuted },
            ]}
          >
            <TagBadge
              label={reasonLabel(roundEndReason)}
              tone={roundWinnerId ? 'success' : 'neutral'}
            />
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginTop: SPACING.sm }]}>
              A PALAVRA ERA
            </Text>
            <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, fontSize: 30, lineHeight: 36 }]}>
              {secretWord ?? '—'}
            </Text>

            <View style={[styles.readyRow, { borderColor: colors.border, width: '100%', marginTop: SPACING.md }]}>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
                {partnerAName.toUpperCase()}: +{Number(roundPointsMap[uidA] ?? 0)}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
                {partnerBName.toUpperCase()}: +{Number(roundPointsMap[uidB] ?? 0)}
              </Text>
            </View>
          </View>

          <ReadonlyCanvas strokes={remoteStrokes} />

          <EditorialButton
            label={currentRound >= roundsTotal ? 'Encerrar partida' : 'Próxima rodada'}
            onPress={() => onSubmitMove({ action: 'next_round' })}
          />
        </View>
      ) : null}

      {/* HISTÓRICO DE RODADAS */}
      {roundsHistory.length > 0 ? (
        <EditorialCard>
          <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
            HISTÓRICO DE RODADAS
          </Text>
          <HairlineDivider style={{ marginVertical: SPACING.sm }} />
          {roundsHistory.map((r) => (
            <View
              key={r.round}
              style={[
                styles.rowBetween,
                { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
              ]}
            >
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                R{r.round} · {(r.secret_word ?? '—').toUpperCase()}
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
    flexWrap: 'wrap',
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
  readyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: SPACING.sm,
  },
  choicesRow: {
    gap: SPACING.sm,
  },
  choiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  waitingBox: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: SPACING.lg,
  },
  roundBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.card,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    gap: SPACING.md,
  },
  dashesText: {
    fontFamily: FONTS.monoSemiBold,
    fontSize: 20,
    letterSpacing: 1,
    marginTop: 2,
  },
  readonlyCanvas: {
    width: '100%',
    height: 220,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
    position: 'relative',
  },
  canvasPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guessInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  guessInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
  },
  guessesBox: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
  },
  guessItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    gap: SPACING.sm,
  },
  roundEndCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: SPACING.lg,
    alignItems: 'center',
  },
});
