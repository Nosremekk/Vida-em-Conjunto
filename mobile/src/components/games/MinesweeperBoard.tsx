import { Bomb, Flag, Pickaxe } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { TagBadge } from '../EditorialPrimitives';

interface MinesweeperBoardProps {
  difficulty: string;
  rows: number;
  cols: number;
  minesRemaining: number;
  revealed: Record<string, number>;
  revealedCount: number;
  safeTotal: number;
  flagged: number[][];
  mines?: number[][];
  explodedCell: number[] | null;
  canMove: boolean;
  onReveal: (row: number, col: number) => void;
  onFlag: (row: number, col: number) => void;
}

const NUMBER_COLORS: Record<number, string> = {
  1: '#4A6B82',
  2: '#3D6B4F',
  3: '#B85D43',
  4: '#484D7A',
  5: '#8C3F2F',
  6: '#3B6E6C',
  7: '#1F1E1C',
  8: '#6B665E',
};

const DIFF_LABELS: Record<string, string> = {
  facil: 'Fácil · 9×9',
  medio: 'Médio · 12×12',
  dificil: 'Difícil · 14×14',
};

export function MinesweeperBoard({
  difficulty,
  rows,
  cols,
  minesRemaining,
  revealed,
  revealedCount,
  safeTotal,
  flagged,
  mines,
  explodedCell,
  canMove,
  onReveal,
  onFlag,
}: MinesweeperBoardProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [tool, setTool] = useState<'reveal' | 'flag'>('reveal');

  const boardMaxWidth = Math.min(width - 68, 430);
  const cellSize = Math.max(22, Math.floor(boardMaxWidth / Math.max(1, cols)));
  const fontSize = cols >= 14 ? 11 : cols >= 12 ? 12 : 14;

  const flaggedSet = useMemo(() => {
    const s = new Set<string>();
    for (const [r, c] of flagged) s.add(`${r},${c}`);
    return s;
  }, [flagged]);

  const mineSet = useMemo(() => {
    const s = new Set<string>();
    if (mines) {
      for (const [r, c] of mines) s.add(`${r},${c}`);
    }
    return s;
  }, [mines]);

  const handlePress = (r: number, c: number) => {
    if (!canMove) return;
    const key = `${r},${c}`;
    if (tool === 'flag' && !(key in revealed)) {
      onFlag(r, c);
      return;
    }
    onReveal(r, c);
  };

  return (
    <View style={{ gap: SPACING.md }}>
      <View style={styles.rowBetween}>
        <TagBadge label={DIFF_LABELS[difficulty] ?? `${rows}×${cols}`} tone="neutral" />
        <View style={[styles.row, { gap: SPACING.md }]}>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent }]}>
            MINAS {minesRemaining}
          </Text>
          <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
            {revealedCount}/{safeTotal}
          </Text>
        </View>
      </View>

      {canMove ? (
        <View style={[styles.row, { justifyContent: 'center', gap: SPACING.xs }]}>
          <Pressable
            onPress={() => setTool('reveal')}
            style={[
              styles.toolPill,
              {
                borderColor: tool === 'reveal' ? colors.accent : colors.border,
                backgroundColor: tool === 'reveal' ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Pickaxe
              size={14}
              color={tool === 'reveal' ? colors.accent : colors.textSecondary}
              strokeWidth={ICON_STROKE_WIDTH}
            />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>ABRIR</Text>
          </Pressable>
          <Pressable
            onPress={() => setTool('flag')}
            style={[
              styles.toolPill,
              {
                borderColor: tool === 'flag' ? colors.accent : colors.border,
                backgroundColor: tool === 'flag' ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Flag
              size={14}
              color={tool === 'flag' ? colors.accent : colors.textSecondary}
              strokeWidth={ICON_STROKE_WIDTH}
            />
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>BANDEIRA</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ width: '100%' }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
      >
        <View
          style={[
            styles.boardFrame,
            {
              width: cellSize * cols + 2,
              borderColor: colors.borderStrong,
              backgroundColor: colors.surfaceMuted,
            },
          ]}
        >
        {Array.from({ length: rows }).map((_, r) => (
          <View key={r} style={styles.boardRow}>
            {Array.from({ length: cols }).map((__, c) => {
              const key = `${r},${c}`;
              const isOpen = key in revealed;
              const num = isOpen ? revealed[key] : 0;
              const isFlag = flaggedSet.has(key);
              const isMine = mineSet.has(key);
              const isExploded =
                explodedCell !== null && explodedCell[0] === r && explodedCell[1] === c;

              let bg = colors.surfaceMuted;
              if (isExploded) {
                bg = colors.accent;
              } else if (isOpen) {
                bg = colors.surface;
              } else if (isMine) {
                bg = colors.accentSoft;
              }

              return (
                <Pressable
                  key={c}
                  onPress={() => handlePress(r, c)}
                  onLongPress={() => {
                    if (canMove && !isOpen) onFlag(r, c);
                  }}
                  // @ts-expect-error onContextMenu disponível no React Native Web
                  onContextMenu={
                    Platform.OS === 'web'
                      ? (e: { preventDefault: () => void }) => {
                          e.preventDefault();
                          if (canMove && !isOpen) onFlag(r, c);
                        }
                      : undefined
                  }
                  style={[
                    styles.cell,
                    {
                      width: cellSize,
                      height: cellSize,
                      borderColor: isOpen ? colors.border : colors.borderStrong,
                      backgroundColor: bg,
                    },
                  ]}
                >
                  {isExploded || (isMine && !isFlag) ? (
                    <Bomb
                      size={Math.max(12, cellSize - 10)}
                      color={isExploded ? colors.onAccent : colors.textPrimary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  ) : isFlag ? (
                    <Flag
                      size={Math.max(11, cellSize - 11)}
                      color={colors.accent}
                      fill={colors.accent}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  ) : isOpen && num > 0 ? (
                    <Text
                      style={[
                        TYPOGRAPHY.mono,
                        {
                          fontSize,
                          lineHeight: fontSize + 2,
                          fontWeight: '600',
                          color: NUMBER_COLORS[num] ?? colors.textPrimary,
                        },
                      ]}
                    >
                      {num}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
        </View>
      </ScrollView>

      {canMove ? (
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, textAlign: 'center' }]}>
          {Platform.OS === 'web'
            ? 'CLIQUE DIREITO PARA BANDEIRA · CLIQUE EM NÚMERO ABERTO PARA ABRIR VIZINHOS'
            : 'SEGURE PARA BANDEIRA · TOQUE EM NÚMERO ABERTO PARA ABRIR VIZINHOS'}
        </Text>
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
  toolPill: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 12,
  },
  boardFrame: {
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    overflow: 'hidden',
  },
  boardRow: {
    flexDirection: 'row',
  },
  cell: {
    borderWidth: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
