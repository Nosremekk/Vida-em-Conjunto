import { Delete } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

export function SudokuBoard({
  initialBoard,
  currentBoard,
  cellAuthors,
  conflicts,
  partnerAId,
  partnerBId,
  filledCount,
  mistakes,
  canMove,
  onSetCell,
}: {
  initialBoard: number[][];
  currentBoard: number[][];
  cellAuthors: Record<string, string>;
  conflicts: number[][];
  partnerAId?: string;
  partnerBId?: string;
  filledCount: number;
  mistakes: number;
  canMove: boolean;
  onSetCell: (row: number, col: number, value: number) => void;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<[number, number] | null>(null);

  const conflictSet = useMemo(
    () => new Set(conflicts.map(([r, c]) => `${r},${c}`)),
    [conflicts],
  );

  const handleNumberPress = (digit: number) => {
    if (!canMove || !selected) return;
    const [r, c] = selected;
    if ((initialBoard[r]?.[c] ?? 0) !== 0) return;
    onSetCell(r, c, digit);
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.metaRow}>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
          PREENCHIDAS {filledCount}/81
        </Text>
        <Text style={[TYPOGRAPHY.monoSmall, { color: mistakes > 0 ? colors.accent : colors.textMuted }]}>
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
                  <Text
                    style={[
                      styles.cellText,
                      {
                        color: textColor,
                        fontFamily: isFixed ? FONTS.monoSemiBold : FONTS.monoRegular,
                      },
                    ]}
                  >
                    {val !== 0 ? String(val) : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {canMove ? (
        <View style={styles.keypad}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
            <Pressable
              key={n}
              onPress={() => handleNumberPress(n)}
              style={({ pressed }) => [
                styles.keyBtn,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                },
              ]}
            >
              <Text style={[TYPOGRAPHY.mono, { color: colors.textPrimary }]}>{n}</Text>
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
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: SPACING.md,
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
