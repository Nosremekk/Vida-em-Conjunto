import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../theme/ThemeContext';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import {
  EditorialButton,
  EditorialInput,
  HairlineDivider,
  TagBadge,
} from '../EditorialPrimitives';

interface QuizRound {
  asked_by: string;
  answered_by: string;
  question: string;
  options: string[];
  answer: string;
  correct_answer: string;
  is_correct: boolean;
}

export function QuizGameView({
  state,
  myUserId,
  isMyTurn,
  isActive,
  onSubmitMove,
}: {
  state: Record<string, unknown>;
  myUserId: string;
  isMyTurn: boolean;
  isActive: boolean;
  onSubmitMove: (move: Record<string, unknown>) => void;
}) {
  const { colors } = useTheme();
  const [question, setQuestion] = useState('');
  const [optionsText, setOptionsText] = useState('');
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [answerDraft, setAnswerDraft] = useState('');

  const phase = String(state.phase ?? 'ask');
  const scores = (state.scores as Record<string, number> | undefined) ?? {};
  const targetScore = Number(state.target_score ?? 5);
  const pending = state.pending_question as
    | { asked_by: string; question: string; options: string[] }
    | null
    | undefined;
  const rounds = (state.rounds as QuizRound[] | undefined) ?? [];

  const myScore = scores[myUserId] ?? 0;
  const partnerScore = Object.entries(scores).find(([uid]) => uid !== myUserId)?.[1] ?? 0;

  const handleAsk = () => {
    if (!question.trim() || !correctAnswer.trim()) return;
    const options = optionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    onSubmitMove({
      action: 'ask',
      question: question.trim(),
      options,
      correct_answer: correctAnswer.trim(),
    });
    setQuestion('');
    setOptionsText('');
    setCorrectAnswer('');
  };

  const handleAnswer = (value: string) => {
    if (!value.trim()) return;
    onSubmitMove({ action: 'answer', answer: value.trim() });
    setAnswerDraft('');
  };

  return (
    <View>
      <View style={[styles.scoreRow, { borderColor: colors.border }]}>
        <Text style={[TYPOGRAPHY.mono, { color: colors.partnerA }]}>VOCÊ {myScore}</Text>
        <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
          META {targetScore} PTS
        </Text>
        <Text style={[TYPOGRAPHY.mono, { color: colors.partnerB }]}>PARCEIRO {partnerScore}</Text>
      </View>

      {isActive && phase === 'ask' && isMyTurn ? (
        <View style={{ marginTop: SPACING.md }}>
          <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary, marginBottom: SPACING.sm }]}>
            Sua vez de perguntar
          </Text>
          <EditorialInput
            label="Pergunta"
            value={question}
            onChangeText={setQuestion}
            placeholder="Ex.: Qual foi o prato do nosso primeiro jantar?"
          />
          <EditorialInput
            label="Alternativas (opcional, 2 a 4 linhas)"
            value={optionsText}
            onChangeText={setOptionsText}
            multiline
            placeholder={'Lasanha\nRisoto\nPizza'}
            style={{ minHeight: 72, textAlignVertical: 'top' }}
          />
          <EditorialInput
            label="Resposta correta secreta (oculta até o parceiro responder)"
            value={correctAnswer}
            onChangeText={setCorrectAnswer}
            placeholder="Digite a resposta exata"
          />
          <EditorialButton label="Enviar pergunta" onPress={handleAsk} />
        </View>
      ) : null}

      {isActive && phase === 'answer' && pending ? (
        <View style={{ marginTop: SPACING.md }}>
          <TagBadge
            label={isMyTurn ? 'Sua vez de responder' : 'Aguardando resposta do parceiro'}
            tone={isMyTurn ? 'accent' : 'neutral'}
          />
          <Text
            style={[
              TYPOGRAPHY.title,
              { color: colors.textPrimary, marginTop: SPACING.sm, marginBottom: SPACING.md },
            ]}
          >
            {pending.question}
          </Text>

          {isMyTurn ? (
            pending.options && pending.options.length > 0 ? (
              <View style={{ gap: SPACING.sm }}>
                {pending.options.map((opt) => (
                  <Pressable
                    key={opt}
                    onPress={() => handleAnswer(opt)}
                    style={[
                      styles.optionBtn,
                      { borderColor: colors.borderStrong, backgroundColor: colors.surfaceMuted },
                    ]}
                  >
                    <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>{opt}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <View>
                <EditorialInput
                  label="Sua resposta"
                  value={answerDraft}
                  onChangeText={setAnswerDraft}
                  placeholder="Digite sua resposta..."
                />
                <EditorialButton label="Responder" onPress={() => handleAnswer(answerDraft)} />
              </View>
            )
          ) : null}
        </View>
      ) : null}

      {isActive && phase === 'ask' && !isMyTurn ? (
        <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginTop: SPACING.md }]}>
          Aguardando o parceiro enviar a próxima pergunta.
        </Text>
      ) : null}

      {rounds.length > 0 ? (
        <View style={{ marginTop: SPACING.lg }}>
          <HairlineDivider style={{ marginBottom: SPACING.md }} />
          <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: SPACING.sm }]}>
            RODADAS ANTERIORES
          </Text>
          {rounds.map((r, idx) => (
            <View
              key={idx}
              style={[styles.roundRow, { borderBottomColor: colors.border }]}
            >
              <Text style={[TYPOGRAPHY.bodyEditorial, { color: colors.textPrimary }]}>
                {idx + 1}. {r.question}
              </Text>
              <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary, marginTop: 2 }]}>
                RESPOSTA: {r.answer} · CORRETA: {r.correct_answer} ·{' '}
                {r.is_correct ? 'ACERTOU' : 'ERROU'}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scoreRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  optionBtn: {
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingVertical: 10,
    paddingHorizontal: SPACING.md,
  },
  roundRow: {
    borderBottomWidth: 1,
    paddingVertical: SPACING.sm,
  },
});
