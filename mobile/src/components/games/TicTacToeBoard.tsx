import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { RADII, TYPOGRAPHY } from '../../theme/tokens';

export function TicTacToeBoard({
  board,
  winningLine,
  canMove,
  onSelectIndex,
}: {
  board: (string | null)[];
  winningLine: number[] | null;
  canMove: boolean;
  onSelectIndex: (index: number) => void;
}) {
  const { colors } = useTheme();
  const winSet = new Set(winningLine ?? []);

  return (
    <View style={[styles.grid, { borderColor: colors.borderStrong }]}>
      {board.map((cell, idx) => {
        const isWin = winSet.has(idx);
        const symbolColor = cell === 'X' ? colors.partnerA : colors.partnerB;
        return (
          <Pressable
            key={idx}
            disabled={!canMove || cell !== null}
            onPress={() => onSelectIndex(idx)}
            style={[
              styles.cell,
              {
                borderColor: colors.border,
                backgroundColor: isWin ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.display, { color: isWin ? colors.accent : symbolColor }]}>
              {cell ?? ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    width: '100%',
    maxWidth: 288,
    aspectRatio: 1,
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderRadius: RADII.control,
    overflow: 'hidden',
  },
  cell: {
    width: '33.3333%',
    height: '33.3333%',
    borderWidth: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
