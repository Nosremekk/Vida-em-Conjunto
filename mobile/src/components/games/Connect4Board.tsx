import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';

export function Connect4Board({
  board,
  winningCells,
  canMove,
  onSelectColumn,
}: {
  board: (string | null)[][];
  winningCells: number[][] | null;
  canMove: boolean;
  onSelectColumn: (col: number) => void;
}) {
  const { colors } = useTheme();
  const winKeys = new Set((winningCells ?? []).map(([r, c]) => `${r}-${c}`));

  return (
    <View style={styles.wrapper}>
      <View style={styles.colHeaderRow}>
        {[0, 1, 2, 3, 4, 5, 6].map((col) => (
          <Pressable
            key={col}
            disabled={!canMove}
            onPress={() => onSelectColumn(col)}
            style={[
              styles.colBtn,
              {
                borderColor: canMove ? colors.borderStrong : colors.border,
                backgroundColor: colors.surfaceMuted,
                opacity: canMove ? 1 : 0.5,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>{col + 1}</Text>
          </Pressable>
        ))}
      </View>

      <View
        style={[
          styles.boardFrame,
          { backgroundColor: colors.surfaceMuted, borderColor: colors.borderStrong },
        ]}
      >
        {board.map((row, rIdx) => (
          <View key={rIdx} style={styles.row}>
            {row.map((cell, cIdx) => {
              const isWin = winKeys.has(`${rIdx}-${cIdx}`);
              const fill =
                cell === 'A'
                  ? colors.partnerA
                  : cell === 'B'
                    ? colors.partnerB
                    : colors.surface;
              return (
                <Pressable
                  key={cIdx}
                  disabled={!canMove}
                  onPress={() => onSelectColumn(cIdx)}
                  style={styles.cellSlot}
                >
                  <View
                    style={[
                      styles.disc,
                      {
                        backgroundColor: fill,
                        borderColor: isWin ? colors.accent : colors.borderStrong,
                        borderWidth: isWin ? 2.5 : 1,
                      },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    maxWidth: 384,
    alignSelf: 'center',
  },
  colHeaderRow: {
    flexDirection: 'row',
    gap: 4,
    marginBottom: SPACING.xs,
  },
  colBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingVertical: 5,
    alignItems: 'center',
  },
  boardFrame: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: 6,
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    gap: 4,
  },
  cellSlot: {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disc: {
    width: '86%',
    height: '86%',
    borderRadius: 999,
  },
});
