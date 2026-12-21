import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { useTheme } from '../../theme/ThemeContext';
import { FONTS, RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { EditorialButton, EditorialInput } from '../EditorialPrimitives';

const KEY_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
];

function HangmanFigure({ wrongCount, ink, accent }: { wrongCount: number; ink: string; accent: string }) {
  return (
    <Svg width={150} height={150} viewBox="0 0 150 150">
      {/* Forca minimalista */}
      <Line x1={20} y1={140} x2={100} y2={140} stroke={ink} strokeWidth={1.5} />
      <Line x1={45} y1={140} x2={45} y2={16} stroke={ink} strokeWidth={1.5} />
      <Line x1={45} y1={16} x2={104} y2={16} stroke={ink} strokeWidth={1.5} />
      <Line x1={104} y1={16} x2={104} y2={32} stroke={ink} strokeWidth={1.5} />

      {/* 6 passos do boneco */}
      {wrongCount >= 1 ? (
        <Circle cx={104} cy={44} r={12} stroke={accent} strokeWidth={1.5} fill="none" />
      ) : null}
      {wrongCount >= 2 ? (
        <Line x1={104} y1={56} x2={104} y2={94} stroke={accent} strokeWidth={1.5} />
      ) : null}
      {wrongCount >= 3 ? (
        <Line x1={104} y1={66} x2={86} y2={82} stroke={accent} strokeWidth={1.5} />
      ) : null}
      {wrongCount >= 4 ? (
        <Line x1={104} y1={66} x2={122} y2={82} stroke={accent} strokeWidth={1.5} />
      ) : null}
      {wrongCount >= 5 ? (
        <Line x1={104} y1={94} x2={88} y2={118} stroke={accent} strokeWidth={1.5} />
      ) : null}
      {wrongCount >= 6 ? (
        <Line x1={104} y1={94} x2={120} y2={118} stroke={accent} strokeWidth={1.5} />
      ) : null}
    </Svg>
  );
}

export function HangmanBoard({
  phase,
  isSetter,
  maskedWord,
  hint,
  guessedLetters,
  wrongLetters,
  wrongCount,
  maxWrong,
  revealedWord,
  isActive,
  onSetWord,
  onGuessLetter,
  onGuessWord,
}: {
  phase: 'setup' | 'playing';
  isSetter: boolean;
  maskedWord: (string | null)[];
  hint: string | null;
  guessedLetters: string[];
  wrongLetters: string[];
  wrongCount: number;
  maxWrong: number;
  revealedWord: string | null;
  isActive: boolean;
  onSetWord: (word: string, hint: string) => void;
  onGuessLetter: (letter: string) => void;
  onGuessWord: (word: string) => void;
}) {
  const { colors } = useTheme();
  const [wordDraft, setWordDraft] = useState('');
  const [hintDraft, setHintDraft] = useState('');
  const [guessWordDraft, setGuessWordDraft] = useState('');

  if (phase === 'setup') {
    if (!isSetter) {
      return (
        <View style={styles.centerBox}>
          <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, textAlign: 'center' }]}>
            Aguardando o parceiro escolher a palavra secreta.
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.wrapper}>
        <EditorialInput
          label="Palavra secreta (3 a 20 letras)"
          value={wordDraft}
          onChangeText={setWordDraft}
          autoCapitalize="characters"
          mono
          placeholder=""
        />
        <EditorialInput
          label="Dica curta (opcional)"
          value={hintDraft}
          onChangeText={setHintDraft}
          placeholder=""
        />
        <EditorialButton
          label="Confirmar palavra"
          onPress={() => {
            if (!wordDraft.trim()) return;
            onSetWord(wordDraft.trim(), hintDraft.trim());
            setWordDraft('');
            setHintDraft('');
          }}
        />
      </View>
    );
  }

  const guessedSet = new Set(guessedLetters);
  const wrongSet = new Set(wrongLetters);
  const canGuess = isActive && !isSetter;

  return (
    <View style={styles.wrapper}>
      <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, textAlign: 'center' }]}>
        ERROS {wrongCount}/{maxWrong}
      </Text>

      <View style={styles.figureWrap}>
        <HangmanFigure wrongCount={wrongCount} ink={colors.textPrimary} accent={colors.accent} />
      </View>

      <View style={styles.wordRow}>
        {maskedWord.map((ch, idx) => (
          <View
            key={idx}
            style={[styles.letterSlot, { borderBottomColor: colors.textPrimary }]}
          >
            <Text style={[styles.letterText, { color: colors.textPrimary }]}>
              {ch ?? ' '}
            </Text>
          </View>
        ))}
      </View>

      {hint ? (
        <Text
          style={[
            TYPOGRAPHY.bodyUi,
            { color: colors.textSecondary, textAlign: 'center', marginTop: SPACING.sm },
          ]}
        >
          Dica: {hint}
        </Text>
      ) : null}

      {revealedWord && (!isActive || isSetter) ? (
        <Text
          style={[
            TYPOGRAPHY.monoSmall,
            { color: colors.accent, textAlign: 'center', marginTop: SPACING.sm },
          ]}
        >
          PALAVRA: {revealedWord}
        </Text>
      ) : null}

      {canGuess ? (
        <>
          <View style={styles.keyboard}>
            {KEY_ROWS.map((rowKeys, rIdx) => (
              <View key={rIdx} style={styles.keyRow}>
                {rowKeys.map((k) => {
                  const isHit = guessedSet.has(k);
                  const isMiss = wrongSet.has(k);
                  const used = isHit || isMiss;
                  return (
                    <Pressable
                      key={k}
                      disabled={used}
                      onPress={() => onGuessLetter(k)}
                      style={[
                        styles.key,
                        {
                          borderColor: isHit
                            ? colors.partnerA
                            : isMiss
                              ? colors.border
                              : colors.borderStrong,
                          backgroundColor: isHit
                            ? colors.partnerA
                            : isMiss
                              ? colors.surfaceMuted
                              : colors.surface,
                          opacity: isMiss ? 0.5 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.keyText,
                          { color: isHit ? colors.onAccent : colors.textPrimary },
                        ]}
                      >
                        {k}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={styles.guessWordRow}>
            <View style={{ flex: 1 }}>
              <EditorialInput
                value={guessWordDraft}
                onChangeText={setGuessWordDraft}
                autoCapitalize="characters"
                mono
                placeholder="Arriscar palavra completa"
                style={{ marginBottom: 0 }}
              />
            </View>
            <EditorialButton
              label="Arriscar"
              variant="secondary"
              onPress={() => {
                if (!guessWordDraft.trim()) return;
                onGuessWord(guessWordDraft.trim());
                setGuessWordDraft('');
              }}
            />
          </View>
        </>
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
  centerBox: {
    paddingVertical: SPACING.xl,
    alignItems: 'center',
  },
  figureWrap: {
    alignItems: 'center',
    marginVertical: SPACING.sm,
  },
  wordRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: SPACING.xs,
  },
  letterSlot: {
    minWidth: 22,
    borderBottomWidth: 1.5,
    alignItems: 'center',
    paddingBottom: 2,
  },
  letterText: {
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
    minHeight: 38,
    maxWidth: 38,
    borderWidth: 1,
    borderRadius: RADII.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontFamily: FONTS.monoMedium,
    fontSize: 13,
  },
  guessWordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
});
