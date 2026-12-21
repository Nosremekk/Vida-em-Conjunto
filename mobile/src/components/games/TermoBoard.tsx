import { CornerDownLeft, Delete, Send } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { formatDateBr } from '../../utils/format';
import { EditorialButton, TagBadge } from '../EditorialPrimitives';

type LetterFeedback = 'correct' | 'present' | 'absent';

interface TermoGuess {
  word: string;
  feedback: LetterFeedback[];
  by?: string;
}

const KEY_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
];

const PRIORITY: Record<LetterFeedback, number> = {
  absent: 1,
  present: 2,
  correct: 3,
};

export function TermoBoard({
  mode = 'daily',
  dailyDate = null,
  guesses,
  maxAttempts,
  revealedWord,
  canMove,
  isFinished = false,
  sharedToFeed = false,
  onSubmitWord,
  onShareToFeed,
}: {
  mode?: 'daily' | 'free';
  dailyDate?: string | null;
  guesses: TermoGuess[];
  maxAttempts: number;
  revealedWord: string | null;
  canMove: boolean;
  isFinished?: boolean;
  sharedToFeed?: boolean;
  onSubmitWord: (word: string) => void;
  onShareToFeed?: () => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState('');

  const letterStatus = useMemo(() => {
    const map: Record<string, LetterFeedback> = {};
    for (const g of guesses) {
      for (let i = 0; i < g.word.length; i += 1) {
        const ch = g.word[i];
        const fb = g.feedback[i];
        if (!ch || !fb) continue;
        const prev = map[ch];
        if (!prev || PRIORITY[fb] > PRIORITY[prev]) {
          map[ch] = fb;
        }
      }
    }
    return map;
  }, [guesses]);

  const handleKey = useCallback(
    (key: string) => {
      if (!canMove) return;
      if (key === 'BACK') {
        setDraft((prev) => prev.slice(0, -1));
        return;
      }
      if (key === 'ENTER') {
        if (draft.length === 5) {
          onSubmitWord(draft);
          setDraft('');
        }
        return;
      }
      if (/^[A-Z]$/.test(key)) {
        setDraft((prev) => (prev.length < 5 ? prev + key : prev));
      }
    },
    [canMove, draft, onSubmitWord],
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
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleKey('ENTER');
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        handleKey(e.key.toUpperCase());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canMove, handleKey]);

  const getTileColors = (fb?: LetterFeedback) => {
    if (fb === 'correct') {
      return { bg: colors.partnerA, border: colors.partnerA, text: colors.onAccent };
    }
    if (fb === 'present') {
      return { bg: colors.partnerB, border: colors.partnerB, text: colors.onAccent };
    }
    if (fb === 'absent') {
      return { bg: colors.border, border: colors.border, text: colors.textSecondary };
    }
    return { bg: colors.surface, border: colors.border, text: colors.textPrimary };
  };

  const modeBadgeLabel =
    mode === 'daily' && dailyDate ? `Diário · ${formatDateBr(dailyDate)}` : 'Livre';

  return (
    <View style={styles.wrapper}>
      <View style={styles.metaRow}>
        <TagBadge label={modeBadgeLabel} tone={mode === 'daily' ? 'accent' : 'neutral'} />
        <Text
          style={[
            TYPOGRAPHY.monoSmall,
            { color: colors.textSecondary, textAlign: 'center', marginTop: 8 },
          ]}
        >
          TENTATIVAS {guesses.length}/{maxAttempts}
        </Text>
        {revealedWord ? (
          <Text
            style={[
              TYPOGRAPHY.monoSmall,
              { color: colors.accent, textAlign: 'center', marginTop: 4 },
            ]}
          >
            PALAVRA: {revealedWord}
          </Text>
        ) : null}
      </View>

      <View style={styles.grid}>
        {Array.from({ length: maxAttempts }).map((_, r) => {
          const guess = guesses[r];
          const isCurrentRow = canMove && r === guesses.length;
          return (
            <View key={r} style={styles.row}>
              {Array.from({ length: 5 }).map((__, c) => {
                const letter = guess
                  ? guess.word[c] ?? ''
                  : isCurrentRow
                    ? draft[c] ?? ''
                    : '';
                const fb = guess ? guess.feedback[c] : undefined;
                const tile = getTileColors(fb);
                const borderColor =
                  !fb && isCurrentRow && letter
                    ? colors.textPrimary
                    : !fb && isCurrentRow
                      ? colors.borderStrong
                      : tile.border;

                return (
                  <View
                    key={c}
                    style={[
                      styles.tile,
                      {
                        backgroundColor: tile.bg,
                        borderColor,
                      },
                    ]}
                  >
                    <Text style={[styles.tileText, { color: tile.text }]}>{letter}</Text>
                  </View>
                );
              })}
            </View>
          );
        })}
      </View>

      {canMove ? (
        <View style={styles.keyboard}>
          {KEY_ROWS.map((rowKeys, rowIdx) => (
            <View key={rowIdx} style={styles.keyRow}>
              {rowKeys.map((k) => {
                const isAction = k === 'ENTER' || k === 'BACK';
                const fb = !isAction ? letterStatus[k] : undefined;
                const keyColors = getTileColors(fb);
                const isReadyEnter = k === 'ENTER' && draft.length === 5;
                return (
                  <Pressable
                    key={k}
                    onPress={() => handleKey(k)}
                    style={({ pressed }) => [
                      styles.key,
                      isAction ? styles.actionKey : null,
                      {
                        backgroundColor: isReadyEnter
                          ? colors.accent
                          : pressed
                            ? colors.surfaceMuted
                            : keyColors.bg,
                        borderColor: isReadyEnter ? colors.accent : colors.borderStrong,
                      },
                    ]}
                  >
                    {k === 'BACK' ? (
                      <Delete
                        size={15}
                        color={colors.textPrimary}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    ) : k === 'ENTER' ? (
                      <CornerDownLeft
                        size={15}
                        color={isReadyEnter ? colors.onAccent : colors.textPrimary}
                        strokeWidth={ICON_STROKE_WIDTH}
                      />
                    ) : (
                      <Text style={[styles.keyText, { color: keyColors.text }]}>{k}</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
      {isFinished && onShareToFeed ? (
        <View style={styles.shareWrap}>
          <EditorialButton
            label={sharedToFeed ? 'Publicado no Diário' : 'Postar resultado no Diário'}
            variant="secondary"
            disabled={sharedToFeed}
            icon={<Send size={14} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />}
            onPress={onShareToFeed}
          />
        </View>
      ) : null}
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
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  grid: {
    gap: 6,
    maxWidth: 300,
    width: '100%',
    alignSelf: 'center',
  },
  row: {
    flexDirection: 'row',
    gap: 6,
  },
  tile: {
    flex: 1,
    aspectRatio: 1,
    borderWidth: 1,
    borderRadius: RADII.image,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: {
    fontFamily: FONTS.monoSemiBold,
    fontSize: 20,
  },
  keyboard: {
    marginTop: SPACING.lg,
    gap: 6,
  },
  keyRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  key: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  actionKey: {
    flex: 1.5,
  },
  keyText: {
    fontFamily: FONTS.monoMedium,
    fontSize: 13,
  },
  shareWrap: {
    marginTop: SPACING.md,
    alignItems: 'center',
  },
});
