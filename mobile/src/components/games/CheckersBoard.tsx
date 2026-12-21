import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { RADII, TYPOGRAPHY } from '../../theme/tokens';

export function CheckersBoard({
  board,
  mySide,
  canMove,
  onMove,
}: {
  board: (string | null)[][];
  mySide: 'red' | 'black';
  canMove: boolean;
  onMove: (from: [number, number], to: [number, number]) => void;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState<[number, number] | null>(null);

  const isMyPiece = (piece: string | null): boolean => {
    if (!piece) return false;
    return mySide === 'red' ? piece.toLowerCase() === 'r' : piece.toLowerCase() === 'b';
  };

  const handlePress = (r: number, c: number, piece: string | null) => {
    if (!canMove) return;
    if (selected && selected[0] === r && selected[1] === c) {
      setSelected(null);
      return;
    }
    if (isMyPiece(piece)) {
      setSelected([r, c]);
      return;
    }
    if (selected && piece === null) {
      onMove(selected, [r, c]);
      setSelected(null);
    }
  };

  return (
    <View style={[styles.frame, { borderColor: colors.borderStrong }]}>
      {board.map((row, r) => (
        <View key={r} style={styles.row}>
          {row.map((piece, c) => {
            const isDark = (r + c) % 2 === 1;
            const isSelected = selected !== null && selected[0] === r && selected[1] === c;
            const isRed = piece !== null && piece.toLowerCase() === 'r';
            const isKing = piece === 'R' || piece === 'B';

            return (
              <Pressable
                key={c}
                onPress={() => handlePress(r, c, piece)}
                style={[
                  styles.square,
                  {
                    backgroundColor: isDark ? colors.boardDark : colors.boardLight,
                    borderColor: isSelected ? colors.accent : 'transparent',
                    borderWidth: isSelected ? 2 : 0,
                  },
                ]}
              >
                {piece ? (
                  <View
                    style={[
                      styles.piece,
                      {
                        backgroundColor: isRed ? colors.accent : colors.textPrimary,
                        borderColor: colors.surface,
                      },
                    ]}
                  >
                    {isKing ? (
                      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.surface, fontSize: 10 }]}>
                        D
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    maxWidth: 384,
    aspectRatio: 1,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  square: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  piece: {
    width: '74%',
    height: '74%',
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
