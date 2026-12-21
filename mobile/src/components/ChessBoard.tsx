import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { useTheme } from '../theme/ThemeContext';
import { RADII, TYPOGRAPHY } from '../theme/tokens';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

function parseFenBoard(fen: string): (string | null)[][] {
  const placement = fen.split(' ')[0] ?? '';
  const rows = placement.split('/');
  if (rows.length !== 8) {
    return Array.from({ length: 8 }, () => Array<string | null>(8).fill(null));
  }
  return rows.map((row) => {
    const squares: (string | null)[] = [];
    for (const ch of row) {
      const digit = Number(ch);
      if (!Number.isNaN(digit) && digit >= 1 && digit <= 8) {
        for (let i = 0; i < digit; i += 1) squares.push(null);
      } else {
        squares.push(ch);
      }
    }
    while (squares.length < 8) squares.push(null);
    return squares.slice(0, 8);
  });
}

function ChessPieceSvg({ piece, size }: { piece: string; size: number }) {
  const isWhite = piece === piece.toUpperCase();
  const kind = piece.toLowerCase();
  const fill = isWhite ? '#FFFDFA' : '#1F1E1C';
  const stroke = isWhite ? '#1F1E1C' : '#EDE8DF';

  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      {kind === 'p' ? (
        <>
          <Circle cx="16" cy="10" r="4" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <Path d="M12 15 L20 15 L22 25 L10 25 Z" fill={fill} stroke={stroke} strokeWidth="1.5" />
          <Rect x="8" y="25" width="16" height="3" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'r' ? (
        <>
          <Path
            d="M8 7 H11 V10 H14 V7 H18 V10 H21 V7 H24 V13 L21 15 V24 H11 V15 L8 13 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <Rect x="8" y="24" width="16" height="4" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'n' ? (
        <>
          <Path
            d="M10 25 L12 16 L9 14 L13 8 L20 8 L23 13 L19 16 L22 25 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <Rect x="8" y="25" width="16" height="3" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'b' ? (
        <>
          <Circle cx="16" cy="7" r="2" fill={fill} stroke={stroke} strokeWidth="1.4" />
          <Path
            d="M16 10 C12 12 11 17 12 24 H20 C21 17 20 12 16 10 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <Rect x="8" y="24" width="16" height="4" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'q' ? (
        <>
          <Path
            d="M7 11 L11 22 H21 L25 11 L20 16 L16 9 L12 16 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <Rect x="9" y="22" width="14" height="5" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : null}
      {kind === 'k' ? (
        <>
          <Path d="M16 5 V11 M13 8 H19" stroke={stroke} strokeWidth="1.8" />
          <Path
            d="M10 13 H22 L20 23 H12 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="1.5"
          />
          <Rect x="8" y="23" width="16" height="5" fill={fill} stroke={stroke} strokeWidth="1.5" />
        </>
      ) : null}
    </Svg>
  );
}

export function ChessBoard({
  fen,
  orientation,
  lastMoveUci,
  canMove,
  onMoveUci,
}: {
  fen: string;
  orientation: 'white' | 'black';
  lastMoveUci: string | null;
  canMove: boolean;
  onMoveUci: (uci: string) => void;
}) {
  const { colors } = useTheme();
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const board = useMemo(() => parseFenBoard(fen), [fen]);

  const lastFrom = lastMoveUci ? lastMoveUci.slice(0, 2) : null;
  const lastTo = lastMoveUci ? lastMoveUci.slice(2, 4) : null;

  const ranks = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const files = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const handlePressSquare = (squareName: string, piece: string | null) => {
    if (!canMove) return;

    if (selectedSquare === squareName) {
      setSelectedSquare(null);
      return;
    }

    if (selectedSquare) {
      const fromRow = 8 - Number(selectedSquare[1]);
      const fromCol = FILES.indexOf(selectedSquare[0] as (typeof FILES)[number]);
      const movingPiece = board[fromRow]?.[fromCol] ?? null;

      // Se clicou em outra peça da própria cor, troca seleção
      if (
        piece &&
        ((orientation === 'white' && piece === piece.toUpperCase()) ||
          (orientation === 'black' && piece === piece.toLowerCase()))
      ) {
        setSelectedSquare(squareName);
        return;
      }

      const isPawnPromotion =
        (movingPiece === 'P' && squareName[1] === '8') ||
        (movingPiece === 'p' && squareName[1] === '1');
      const uci = `${selectedSquare}${squareName}${isPawnPromotion ? 'q' : ''}`;
      setSelectedSquare(null);
      onMoveUci(uci);
      return;
    }

    if (
      piece &&
      ((orientation === 'white' && piece === piece.toUpperCase()) ||
        (orientation === 'black' && piece === piece.toLowerCase()))
    ) {
      setSelectedSquare(squareName);
    }
  };

  return (
    <View style={[styles.boardFrame, { borderColor: colors.borderStrong }]}>
      {ranks.map((rIdx) => (
        <View key={rIdx} style={styles.rankRow}>
          {files.map((fIdx) => {
            const piece = board[rIdx]?.[fIdx] ?? null;
            const squareName = `${FILES[fIdx]}${8 - rIdx}`;
            const isLight = (rIdx + fIdx) % 2 === 0;
            const isSelected = selectedSquare === squareName;
            const isLast = squareName === lastFrom || squareName === lastTo;

            return (
              <Pressable
                key={squareName}
                onPress={() => handlePressSquare(squareName, piece)}
                style={[
                  styles.square,
                  {
                    backgroundColor: isLight ? colors.boardLight : colors.boardDark,
                    borderColor: isSelected || isLast ? colors.accent : 'transparent',
                    borderWidth: isSelected || isLast ? 2 : 0,
                  },
                ]}
              >
                {piece ? <ChessPieceSvg piece={piece} size={30} /> : null}
                {fIdx === files[0] ? (
                  <Text
                    style={[
                      TYPOGRAPHY.monoSmall,
                      styles.coordRank,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {8 - rIdx}
                  </Text>
                ) : null}
                {rIdx === ranks[ranks.length - 1] ? (
                  <Text
                    style={[
                      TYPOGRAPHY.monoSmall,
                      styles.coordFile,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {FILES[fIdx]}
                  </Text>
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
  boardFrame: {
    width: '100%',
    maxWidth: 384,
    aspectRatio: 1,
    borderWidth: 1,
    borderRadius: RADII.image,
    overflow: 'hidden',
    alignSelf: 'center',
  },
  rankRow: {
    flex: 1,
    flexDirection: 'row',
  },
  square: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  coordRank: {
    position: 'absolute',
    top: 2,
    left: 3,
    fontSize: 9,
    lineHeight: 10,
  },
  coordFile: {
    position: 'absolute',
    bottom: 2,
    right: 3,
    fontSize: 9,
    lineHeight: 10,
  },
});
