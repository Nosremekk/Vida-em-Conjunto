import { Delete, Eye, Pencil, Undo2 } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

export function SudokuBoard({
  initialBoard,
  currentBoard,
  cellAuthors,
  notes,
  conflicts,
  partnerAId,
  partnerBId,
  filledCount,
  mistakes,
  canUndo,
  hintsUsed,
  maxHints,
  canMove,
  onSetCell,
  onToggleNote,
  onUndo,
  onHint,
}: {
  initialBoard: number[][];
  currentBoard: number[][];
  cellAuthors: Record<string, string>;
  notes: Record<string, number[]>;
  conflicts: number[][];
  partnerAId?: string;
  partnerBId?: string;
  filledCount: number;
  mistakes: number;
  canUndo: boolean;
  hintsUsed: number;
  maxHints: number;
  canMove: boolean;
  onSetCell: (row: number, col: number, value: number) => void;
  onToggleNote: (row: number, col: number, value: number) => void;
  onUndo: () => void;
  onHint: (row?: number, col?: number) => void;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const [pencilMode, setPencilMode] = useState(false);

  const conflictSet = useMemo(
    () => new Set(conflicts.map(([r, c]) => `${r},${c}`)),
    [conflicts],
  );

  const hintsRemaining = Math.max(0, maxHints - hintsUsed);

  const handleNumberPress = (digit: number) => {
    if (!canMove || !selected) return;
    const [r, c] = selected;
    if ((initialBoard[r]?.[c] ?? 0) !== 0) return;

    if (pencilMode && digit !== 0) {
      if ((currentBoard[r]?.[c] ?? 0) !== 0) return;
      onToggleNote(r, c, digit);
      return;
    }
    onSetCell(r, c, digit);
  };

  const handleHintPress = () => {
    if (!canMove || hintsRemaining <= 0) return;
    if (selected) {
      const [r, c] = selected;
      if ((initialBoard[r]?.[c] ?? 0) === 0) {
        onHint(r, c);
        return;
      }
    }
    onHint();
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.metaRow}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
          PREENCHIDAS {filledCount}/81
        </Text>
        <Text
          style={[
            TYPOGRAPHY.monoSmall,
            { color: mistakes > 0 ? colors.accent : colors.textMuted },
          ]}
        >
          ERROS {mistakes}
        </Text>
      </View>

      <View style={[styles.gridFrame, { borderColor: colors.textPrimary }]}>
        {currentBoard.map((row, r) => (
          <View key={r} style={styles.row}>
            {row.map((val, c) => {
              const isFixed = (initialBoard[r]?.[c] ?? 0) !== 0;
              const isSelected = selected !== null && selected[0] === r && selected[1] === c;
              const key = `${r},${c}`;
              const isConflict = conflictSet.has(key);
              const authorId = cellAuthors[key];
              const cellNotes = val === 0 ? (notes[key] ?? []) : [];

              let textColor = colors.textPrimary;
              if (isConflict) {
                textColor = colors.accent;
              } else if (!isFixed && authorId) {
                if (partnerAId && authorId === partnerAId) textColor = colors.partnerA;
                else if (partnerBId && authorId === partnerBId) textColor = colors.partnerB;
              }

              const bg = isConflict
                ? colors.accentSoft
                : isSelected
                  ? colors.accentSoft
                  : isFixed
                    ? colors.surfaceMuted
                    : colors.surface;

              return (
                <Pressable
                  key={c}
                  onPress={() => setSelected([r, c])}
                  style={[
                    styles.cell,
                    {
                      backgroundColor: bg,
                      borderRightWidth: c === 8 ? 0 : c === 2 || c === 5 ? 2 : 1,
                      borderBottomWidth: r === 8 ? 0 : r === 2 || r === 5 ? 2 : 1,
                      borderRightColor: c === 2 || c === 5 ? colors.textPrimary : colors.border,
                      borderBottomColor: r === 2 || r === 5 ? colors.textPrimary : colors.border,
                    },
                  ]}
                >
                  {isSelected ? (
                    <View
                      pointerEvents="none"
                      style={[styles.selectedOutline, { borderColor: colors.accent }]}
                    />
                  ) : null}

                  {val !== 0 ? (
                    <Text
                      style={[
                        styles.cellText,
                        {
                          color: textColor,
                          fontFamily: isFixed ? FONTS.monoSemiBold : FONTS.monoRegular,
                        },
                      ]}
                    >
                      {String(val)}
                    </Text>
                  ) : cellNotes.length > 0 ? (
                    <View style={styles.notesGrid}>
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                        <Text
                          key={n}
                          style={[
                            styles.noteDigit,
                            {
                              color: cellNotes.includes(n) ? colors.textSecondary : 'transparent',
                            },
                          ]}
                        >
                          {n}
                        </Text>
                      ))}
                    </View>
                  ) : null}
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
              onPress={() => setPencilMode((prev) => !prev)}
              style={[
                styles.toolBtn,
                {
                  borderColor: pencilMode ? colors.accent : colors.borderStrong,
                  backgroundColor: pencilMode ? colors.accentSoft : colors.surface,
                },
              ]}
            >
              <Pencil
                size={14}
                color={pencilMode ? colors.accent : colors.textSecondary}
                strokeWidth={ICON_STROKE_WIDTH}
              />
              <Text
                style={[
                  TYPOGRAPHY.monoSmall,
                  { color: pencilMode ? colors.accent : colors.textSecondary },
                ]}
              >
                LÁPIS
              </Text>
            </Pressable>

            <Pressable
              onPress={onUndo}
              disabled={!canUndo}
              style={[
                styles.toolBtn,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surface,
                  opacity: canUndo ? 1 : 0.45,
                },
              ]}
            >
              <Undo2 size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>DESFAZER</Text>
            </Pressable>

            <Pressable
              onPress={handleHintPress}
              disabled={hintsRemaining <= 0}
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
                DICA {hintsRemaining}/{maxHints}
              </Text>
            </Pressable>
          </View>

          <View style={styles.keypad}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <Pressable
                key={n}
                onPress={() => handleNumberPress(n)}
                style={({ pressed }) => [
                  styles.keyBtn,
                  {
                    borderColor: pencilMode ? colors.accent : colors.borderStrong,
                    backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.mono,
                    { color: pencilMode ? colors.accent : colors.textPrimary },
                  ]}
                >
                  {n}
                </Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => handleNumberPress(0)}
              accessibilityLabel="Apagar"
              style={({ pressed }) => [
                styles.keyBtn,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                },
              ]}
            >
              <Delete size={16} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    maxWidth: 396,
    alignSelf: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  gridFrame: {
    width: '100%',
    aspectRatio: 1,
    borderWidth: 2,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  selectedOutline: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 2,
  },
  cellText: {
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  notesGrid: {
    width: '92%',
    height: '92%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteDigit: {
    width: '33.33%',
    textAlign: 'center',
    fontSize: 8,
    lineHeight: 10,
    fontFamily: FONTS.monoRegular,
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
    paddingHorizontal: 6,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: SPACING.sm,
  },
  keyBtn: {
    width: '18.2%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
