import { Eye } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { formatDateBr } from '../../utils/format';
import { EditorialButton, TagBadge } from '../EditorialPrimitives';

interface FoundEntry {
  by: string;
  cells: number[][];
}

interface WordSearchBoardProps {
  mode: 'daily' | 'free';
  dailyDate: string | null;
  size: number;
  theme: string;
  grid: string[][];
  words: string[];
  found: Record<string, FoundEntry>;
  hintCells: number[][];
  hintsUsed: number;
  maxHints: number;
  partnerAId?: string;
  partnerBId?: string;
  canMove: boolean;
  onSelectWord: (start: [number, number], end: [number, number]) => void;
  onHint: () => void;
}

export function WordSearchBoard({
  mode,
  dailyDate,
  size,
  theme,
  grid,
  words,
  found,
  hintCells,
  hintsUsed,
  maxHints,
  partnerAId,
  partnerBId,
  canMove,
  onSelectWord,
  onHint,
}: WordSearchBoardProps) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [anchor, setAnchor] = useState<[number, number] | null>(null);

  const boardPixelWidth = Math.min(width - 72, 420);
  const cellSize = Math.max(24, Math.floor(boardPixelWidth / Math.max(1, size)));
  const fontSize = size >= 12 ? 12 : size >= 10 ? 14 : 16;

  // Mapa rápido de células encontradas -> cor do parceiro
  const foundCellOwners = useMemo(() => {
    const map = new Map<string, string>();
    Object.values(found).forEach((entry) => {
      for (const [r, c] of entry.cells) {
        map.set(`${r},${c}`, entry.by);
      }
    });
    return map;
  }, [found]);

  const hintSet = useMemo(() => {
    const s = new Set<string>();
    for (const [r, c] of hintCells) {
      s.add(`${r},${c}`);
    }
    return s;
  }, [hintCells]);

  const handleCellPress = (r: number, c: number) => {
    if (!canMove) return;
    if (!anchor) {
      setAnchor([r, c]);
      return;
    }
    if (anchor[0] === r && anchor[1] === c) {
      setAnchor(null);
      return;
    }
    const start = anchor;
    setAnchor(null);
    onSelectWord(start, [r, c]);
  };

  const foundCount = Object.keys(found).length;
  const totalWords = words.length;
  const hintsLeft = Math.max(0, maxHints - hintsUsed);

  const badgeLabel =
    mode === 'daily' && dailyDate
      ? `Diário · ${formatDateBr(dailyDate).slice(0, 5)}`
      : `Livre · ${size}×${size}`;

  return (
    <View style={{ gap: SPACING.md }}>
      <View style={styles.rowBetween}>
        <View style={[styles.row, { gap: SPACING.xs }]}>
          <TagBadge label={badgeLabel} tone={mode === 'daily' ? 'accent' : 'neutral'} />
          {theme ? <TagBadge label={theme} tone="neutral" /> : null}
        </View>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
          {foundCount}/{totalWords}
        </Text>
      </View>

      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted, textAlign: 'center' }]}>
        {anchor
          ? 'TOQUE NA ÚLTIMA LETRA DA PALAVRA'
          : 'TOQUE NA PRIMEIRA E NA ÚLTIMA LETRA'}
      </Text>

      {/* Grade */}
      <View
        style={[
          styles.gridFrame,
          {
            width: cellSize * size + 2,
            borderColor: colors.borderStrong,
            backgroundColor: colors.surface,
          },
        ]}
      >
        {grid.map((row, rIdx) => (
          <View key={rIdx} style={styles.gridRow}>
            {row.map((letter, cIdx) => {
              const key = `${rIdx},${cIdx}`;
              const isAnchor = anchor !== null && anchor[0] === rIdx && anchor[1] === cIdx;
              const finderId = foundCellOwners.get(key);
              const isHint = hintSet.has(key) && !finderId;

              let bg = colors.surface;
              let fg = colors.textPrimary;
              if (isAnchor) {
                bg = colors.accent;
                fg = colors.onAccent;
              } else if (finderId) {
                if (partnerAId && finderId === partnerAId) {
                  bg = 'rgba(74, 107, 130, 0.18)';
                  fg = colors.partnerA;
                } else if (partnerBId && finderId === partnerBId) {
                  bg = 'rgba(194, 142, 54, 0.22)';
                  fg = colors.partnerB;
                } else {
                  bg = colors.accentSoft;
                  fg = colors.accent;
                }
              } else if (isHint) {
                bg = colors.accentSoft;
                fg = colors.accent;
              }

              return (
                <Pressable
                  key={cIdx}
                  onPress={() => handleCellPress(rIdx, cIdx)}
                  style={[
                    styles.cell,
                    {
                      width: cellSize,
                      height: cellSize,
                      borderColor: colors.border,
                      backgroundColor: bg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPOGRAPHY.mono,
                      {
                        color: fg,
                        fontSize,
                        lineHeight: fontSize + 2,
                        fontWeight: isAnchor || finderId || isHint ? '600' : '400',
                      },
                    ]}
                  >
                    {letter}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {/* Lista de palavras */}
      <View style={styles.wordList}>
        {words.map((w) => {
          const isFound = Boolean(found[w]);
          const finderId = found[w]?.by;
          const borderColor = isFound
            ? partnerAId && finderId === partnerAId
              ? colors.partnerA
              : partnerBId && finderId === partnerBId
                ? colors.partnerB
                : colors.border
            : colors.border;

          return (
            <View
              key={w}
              style={[
                styles.wordChip,
                {
                  borderColor,
                  backgroundColor: isFound ? colors.surfaceMuted : colors.surface,
                },
              ]}
            >
              <Text
                style={[
                  TYPOGRAPHY.monoSmall,
                  {
                    color: isFound ? colors.textMuted : colors.textPrimary,
                    textDecorationLine: isFound ? 'line-through' : 'none',
                  },
                ]}
              >
                {w}
              </Text>
            </View>
          );
        })}
      </View>

      {canMove ? (
        <View style={[styles.row, { justifyContent: 'center', gap: SPACING.sm }]}>
          <EditorialButton
            label={`Dica (${hintsLeft}/${maxHints})`}
            variant="secondary"
            disabled={hintsLeft <= 0}
            icon={<Eye size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={onHint}
          />
          {anchor ? (
            <EditorialButton
              label="Cancelar seleção"
              variant="ghost"
              onPress={() => setAnchor(null)}
            />
          ) : null}
        </View>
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
  gridFrame: {
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    overflow: 'hidden',
  },
  gridRow: {
    flexDirection: 'row',
  },
  cell: {
    borderWidth: 0.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  wordChip: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
});
