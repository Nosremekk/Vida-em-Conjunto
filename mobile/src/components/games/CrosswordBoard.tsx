import { CheckCircle2, Delete, Eye } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { formatDateBr } from '../../utils/format';
import { TagBadge } from '../EditorialPrimitives';

export interface CrosswordClue {
  number: number;
  row: number;
  col: number;
  length: number;
  cells: number[][];
  clue: string;
}

const KEY_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
];

const DIFFICULTY_LABELS: Record<string, string> = {
  facil: 'Fácil',
  medio: 'Médio',
  dificil: 'Difícil',
};

export function CrosswordBoard({
  mode,
  dailyDate,
  size,
  difficulty,
  blocks,
  numbers,
  currentGrid,
  acrossClues,
  downClues,
  checkedCells,
  filledCount,
  totalCells,
  hintsUsed,
  maxHints,
  canMove,
  onSetLetter,
  onCheckWord,
  onRevealCell,
}: {
  mode: 'daily' | 'free';
  dailyDate: string | null;
  size: number;
  difficulty: string;
  blocks: boolean[][];
  numbers: (number | null)[][];
  currentGrid: (string | null)[][];
  acrossClues: CrosswordClue[];
  downClues: CrosswordClue[];
  checkedCells: Record<string, 'correct' | 'wrong'>;
  filledCount: number;
  totalCells: number;
  hintsUsed: number;
  maxHints: number;
  canMove: boolean;
  onSetLetter: (row: number, col: number, letter: string) => void;
  onCheckWord: (direction: 'across' | 'down', number: number) => void;
  onRevealCell: (row: number, col: number) => void;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<[number, number] | null>(() => {
    const first = acrossClues[0] ?? downClues[0];
    return first ? [first.row, first.col] : null;
  });
  const [direction, setDirection] = useState<'across' | 'down'>('across');

  const activeClue = useMemo(() => {
    if (!selected) return acrossClues[0] ?? downClues[0] ?? null;
    const [sr, sc] = selected;
    const primary = direction === 'across' ? acrossClues : downClues;
    const secondary = direction === 'across' ? downClues : acrossClues;
    const matchPrimary = primary.find((cl) => cl.cells.some(([r, c]) => r === sr && c === sc));
    if (matchPrimary) return matchPrimary;
    return secondary.find((cl) => cl.cells.some(([r, c]) => r === sr && c === sc)) ?? null;
  }, [selected, direction, acrossClues, downClues]);

  const activeDirection: 'across' | 'down' = useMemo(() => {
    if (!activeClue) return direction;
    const inAcross = acrossClues.some(
      (c) => c.number === activeClue.number && c.row === activeClue.row && c.col === activeClue.col,
    );
    const inDown = downClues.some(
      (c) => c.number === activeClue.number && c.row === activeClue.row && c.col === activeClue.col,
    );
    if (direction === 'across' && inAcross) return 'across';
    if (direction === 'down' && inDown) return 'down';
    return inAcross ? 'across' : 'down';
  }, [activeClue, direction, acrossClues, downClues]);

  const activeWordSet = useMemo(() => {
    const s = new Set<string>();
    if (activeClue) {
      for (const [r, c] of activeClue.cells) s.add(`${r},${c}`);
    }
    return s;
  }, [activeClue]);

  const advanceCursor = useCallback(
    (fromR: number, fromC: number, step: 1 | -1) => {
      if (!activeClue) return;
      const idx = activeClue.cells.findIndex(([r, c]) => r === fromR && c === fromC);
      if (idx < 0) return;
      const next = activeClue.cells[idx + step];
      if (next) setSelected([next[0], next[1]]);
    },
    [activeClue],
  );

  const handleKey = useCallback(
    (k: string) => {
      if (!canMove || !selected) return;
      const [r, c] = selected;
      if (blocks[r]?.[c]) return;

      if (k === 'BACK') {
        if (currentGrid[r]?.[c]) {
          onSetLetter(r, c, '');
        } else {
          advanceCursor(r, c, -1);
        }
        return;
      }
      if (/^[A-Z]$/.test(k)) {
        onSetLetter(r, c, k);
        advanceCursor(r, c, 1);
      }
    },
    [canMove, selected, blocks, currentGrid, onSetLetter, advanceCursor],
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !canMove || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleKey('BACK');
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        handleKey(e.key.toUpperCase());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canMove, handleKey]);

  const handleCellPress = (r: number, c: number) => {
    if (blocks[r]?.[c]) return;
    if (selected && selected[0] === r && selected[1] === c) {
      setDirection((d) => (d === 'across' ? 'down' : 'across'));
    } else {
      setSelected([r, c]);
    }
  };

  const hintsRemaining = Math.max(0, maxHints - hintsUsed);
  const badgeText =
    mode === 'daily' && dailyDate
      ? `Diário · ${formatDateBr(dailyDate)}`
      : `Livre · ${size}x${size} · ${DIFFICULTY_LABELS[difficulty] ?? difficulty}`;
  const letterFontSize = size >= 9 ? 13 : size >= 7 ? 15 : 18;

  return (
    <View style={styles.wrapper}>
      <View style={styles.metaRow}>
        <TagBadge label={badgeText} tone={mode === 'daily' ? 'accent' : 'neutral'} />
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
          {filledCount}/{totalCells}
        </Text>
      </View>

      {activeClue ? (
        <View
          style={[
            styles.activeClueBar,
            { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
          ]}
        >
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
            {activeClue.number}
            {activeDirection === 'across' ? 'H' : 'V'}
          </Text>
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1 }]}>
            {activeClue.clue}
          </Text>
        </View>
      ) : null}

      <View style={[styles.gridFrame, { borderColor: colors.textPrimary }]}>
        {Array.from({ length: size }).map((_, r) => (
          <View key={r} style={styles.gridRow}>
            {Array.from({ length: size }).map((__, c) => {
              const isBlock = Boolean(blocks[r]?.[c]);
              if (isBlock) {
                return (
                  <View
                    key={c}
                    style={[
                      styles.cell,
                      { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary },
                    ]}
                  />
                );
              }
              const key = `${r},${c}`;
              const isSel = selected !== null && selected[0] === r && selected[1] === c;
              const isInWord = activeWordSet.has(key);
              const val = currentGrid[r]?.[c] ?? '';
              const num = numbers[r]?.[c];
              const checkStatus = checkedCells[key];

              const bg = isSel
                ? colors.accentSoft
                : isInWord
                  ? '#EFEAE0'
                  : colors.surface;
              const textColor =
                checkStatus === 'wrong'
                  ? colors.accent
                  : checkStatus === 'correct'
                    ? colors.partnerA
                    : colors.textPrimary;

              return (
                <Pressable
                  key={c}
                  onPress={() => handleCellPress(r, c)}
                  style={[
                    styles.cell,
                    {
                      backgroundColor: bg,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {isSel ? (
                    <View
                      pointerEvents="none"
                      style={[styles.selOutline, { borderColor: colors.accent }]}
                    />
                  ) : null}
                  {num ? (
                    <Text style={[styles.cellNum, { color: colors.textMuted }]}>{num}</Text>
                  ) : null}
                  <Text style={[styles.cellLetter, { color: textColor, fontSize: letterFontSize }]}>
                    {val}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {canMove ? (
        <>
          <View style={styles.toolbar}>
            <Pressable
              disabled={!activeClue}
              onPress={() => activeClue && onCheckWord(activeDirection, activeClue.number)}
              style={[
                styles.toolBtn,
                { borderColor: colors.borderStrong, backgroundColor: colors.surface },
              ]}
            >
              <CheckCircle2 size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>CONFERIR</Text>
            </Pressable>

            <Pressable
              disabled={!selected || hintsRemaining <= 0}
              onPress={() => selected && onRevealCell(selected[0], selected[1])}
              style={[
                styles.toolBtn,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surface,
                  opacity: hintsRemaining > 0 ? 1 : 0.45,
                },
              ]}
            >
              <Eye size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                REVELAR {hintsRemaining}/{maxHints}
              </Text>
            </Pressable>

            <Pressable
              disabled={!selected}
              onPress={() => selected && onSetLetter(selected[0], selected[1], '')}
              style={[
                styles.toolBtn,
                { borderColor: colors.borderStrong, backgroundColor: colors.surface },
              ]}
            >
              <Delete size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>LIMPAR</Text>
            </Pressable>
          </View>

          <View style={styles.keyboard}>
            {KEY_ROWS.map((rowKeys, rIdx) => (
              <View key={rIdx} style={styles.keyRow}>
                {rowKeys.map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => handleKey(k)}
                    style={({ pressed }) => [
                      styles.key,
                      k === 'BACK' ? { flex: 1.4 } : null,
                      {
                        borderColor: colors.borderStrong,
                        backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                      },
                    ]}
                  >
                    {k === 'BACK' ? (
                      <Delete size={14} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />
                    ) : (
                      <Text style={[styles.keyText, { color: colors.textPrimary }]}>{k}</Text>
                    )}
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        </>
      ) : null}

      <View style={styles.cluesContainer}>
        <View style={styles.clueCol}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, marginBottom: 4 }]}>
            HORIZONTAIS
          </Text>
          {acrossClues.map((cl) => {
            const isActive =
              activeDirection === 'across' && activeClue?.number === cl.number;
            return (
              <Pressable
                key={`h-${cl.number}`}
                onPress={() => {
                  setDirection('across');
                  setSelected([cl.row, cl.col]);
                }}
                style={[
                  styles.clueRow,
                  { backgroundColor: isActive ? '#EFEAE0' : 'transparent' },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent, width: 20 }]}>
                  {cl.number}.
                </Text>
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1, fontSize: 13 }]}>
                  {cl.clue}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.clueCol}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, marginBottom: 4 }]}>
            VERTICAIS
          </Text>
          {downClues.map((cl) => {
            const isActive =
              activeDirection === 'down' && activeClue?.number === cl.number;
            return (
              <Pressable
                key={`v-${cl.number}`}
                onPress={() => {
                  setDirection('down');
                  setSelected([cl.row, cl.col]);
                }}
                style={[
                  styles.clueRow,
                  { backgroundColor: isActive ? '#EFEAE0' : 'transparent' },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent, width: 20 }]}>
                  {cl.number}.
                </Text>
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary, flex: 1, fontSize: 13 }]}>
                  {cl.clue}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  activeClueBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 7,
    marginBottom: SPACING.sm,
  },
  gridFrame: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: 1.5,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  gridRow: {
    flex: 1,
    flexDirection: 'row',
  },
  cell: {
    flex: 1,
    borderWidth: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  selOutline: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 2,
  },
  cellNum: {
    position: 'absolute',
    top: 1,
    left: 2,
    fontFamily: FONTS.monoRegular,
    fontSize: 8,
  },
  cellLetter: {
    fontFamily: FONTS.monoSemiBold,
  },
  toolbar: {
    flexDirection: 'row',
    gap: 6,
    marginTop: SPACING.md,
  },
  toolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  keyboard: {
    marginTop: SPACING.sm,
    gap: 5,
  },
  keyRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  key: {
    flex: 1,
    minHeight: 36,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontFamily: FONTS.monoMedium,
    fontSize: 12,
  },
  cluesContainer: {
    marginTop: SPACING.lg,
    gap: SPACING.md,
  },
  clueCol: {
    gap: 2,
  },
  clueRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: RADII.control,
  },
});
