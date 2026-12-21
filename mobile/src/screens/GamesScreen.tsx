import { Flag, Gamepad2, Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, ApiError } from '../api/client';
import { Game, GameDetail, GameTypeInfo, UserPublic } from '../api/types';
import { realtime } from '../api/ws';
import { ChessBoard } from '../components/ChessBoard';
import {
  EditorialButton,
  EditorialCard,
  EmptyState,
  ErrorBanner,
  HairlineDivider,
  TagBadge,
} from '../components/EditorialPrimitives';
import { CheckersBoard } from '../components/games/CheckersBoard';
import { Connect4Board } from '../components/games/Connect4Board';
import { QuizGameView } from '../components/games/QuizGameView';
import { TicTacToeBoard } from '../components/games/TicTacToeBoard';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';

const GAME_LABELS: Record<string, string> = {
  chess: 'Xadrez',
  tictactoe: 'Jogo da Velha',
  connect4: 'Ligar 4',
  checkers: 'Dama',
  quiz: 'Quiz do Casal',
};

export function GamesScreen({ currentUser }: { currentUser: UserPublic }) {
  const { colors } = useTheme();
  const [gameTypes, setGameTypes] = useState<GameTypeInfo[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [activeGame, setActiveGame] = useState<GameDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const [typesRes, gamesRes] = await Promise.all([api.listGameTypes(), api.listGames()]);
      setGameTypes(typesRes);
      setGames(gamesRes.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar jogos.');
    }
  }, []);

  const loadDetail = useCallback(async (gameId: string) => {
    try {
      const detail = await api.getGameDetail(gameId);
      setActiveGame(detail);
      realtime.send('game.subscribe', { game_id: gameId });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao abrir partida.');
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    return realtime.subscribe((ev) => {
      if (ev.event === 'game.moved' || ev.event === 'game.finished') {
        void loadList();
        const evGameId = ev.payload.game_id;
        if (activeGame && typeof evGameId === 'string' && evGameId === activeGame.id) {
          void loadDetail(activeGame.id);
        }
      }
    });
  }, [activeGame, loadDetail, loadList]);

  const handleCreateGame = async (gameType: string) => {
    setError(null);
    try {
      const created = await api.createGame({
        game_type: gameType,
        mode: 'live',
        config: gameType === 'chess' ? { color_preference: 'white' } : {},
      });
      await loadList();
      await loadDetail(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar partida.');
    }
  };

  const handleSubmitMove = async (move: Record<string, unknown>) => {
    if (!activeGame) return;
    setError(null);
    try {
      await api.submitGameMove(activeGame.id, move);
      await loadDetail(activeGame.id);
      await loadList();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Lance inválido.');
    }
  };

  const handleResign = async () => {
    if (!activeGame) return;
    setError(null);
    try {
      await api.resignGame(activeGame.id);
      await loadDetail(activeGame.id);
      await loadList();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao desistir da partida.');
    }
  };

  const renderGameBoard = () => {
    if (!activeGame) return null;
    const isMyTurn = activeGame.status === 'active' && activeGame.turn_user_id === currentUser.id;

    if (activeGame.game_type === 'chess') {
      const fen = typeof activeGame.state.fen === 'string' ? activeGame.state.fen : '';
      const lastMoveUci =
        typeof activeGame.state.last_move_uci === 'string' ? activeGame.state.last_move_uci : null;
      const orientation: 'white' | 'black' =
        activeGame.players.black === currentUser.id ? 'black' : 'white';
      return (
        <>
          <ChessBoard
            fen={fen}
            orientation={orientation}
            lastMoveUci={lastMoveUci}
            canMove={isMyTurn}
            onMoveUci={(uci) => void handleSubmitMove({ uci })}
          />
          <View style={{ marginTop: SPACING.lg }}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: 6 }]}>
              HISTÓRICO DE LANCES
            </Text>
            <View
              style={[
                styles.pgnBox,
                { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
              ]}
            >
              <Text style={[TYPOGRAPHY.mono, { color: colors.textPrimary }]}>
                {typeof activeGame.state.pgn === 'string' && activeGame.state.pgn
                  ? activeGame.state.pgn
                  : 'Nenhum lance registrado ainda.'}
              </Text>
            </View>
          </View>
        </>
      );
    }

    if (activeGame.game_type === 'tictactoe') {
      const board = (activeGame.state.board as (string | null)[] | undefined) ?? Array(9).fill(null);
      const winningLine = (activeGame.state.winning_line as number[] | null | undefined) ?? null;
      return (
        <TicTacToeBoard
          board={board}
          winningLine={winningLine}
          canMove={isMyTurn}
          onSelectIndex={(index) => void handleSubmitMove({ index })}
        />
      );
    }

    if (activeGame.game_type === 'connect4') {
      const board = (activeGame.state.board as (string | null)[][] | undefined) ?? [];
      const winningCells =
        (activeGame.state.winning_cells as number[][] | null | undefined) ?? null;
      return (
        <Connect4Board
          board={board}
          winningCells={winningCells}
          canMove={isMyTurn}
          onSelectColumn={(column) => void handleSubmitMove({ column })}
        />
      );
    }

    if (activeGame.game_type === 'checkers') {
      const board = (activeGame.state.board as (string | null)[][] | undefined) ?? [];
      const mySide: 'red' | 'black' = activeGame.players.black === currentUser.id ? 'black' : 'red';
      return (
        <CheckersBoard
          board={board}
          mySide={mySide}
          canMove={isMyTurn}
          onMove={(from, to) => void handleSubmitMove({ from, to })}
        />
      );
    }

    if (activeGame.game_type === 'quiz') {
      return (
        <QuizGameView
          state={activeGame.state}
          myUserId={currentUser.id}
          isMyTurn={isMyTurn}
          isActive={activeGame.status === 'active'}
          onSubmitMove={(move) => void handleSubmitMove(move)}
        />
      );
    }

    return (
      <Text style={[TYPOGRAPHY.mono, { color: colors.textSecondary }]}>
        {JSON.stringify(activeGame.state, null, 2)}
      </Text>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary }]}>Joguinhos</Text>
      <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textSecondary, marginBottom: SPACING.lg }]}>
        Partidas ao vivo ou por turno sincronizadas em tempo real.
      </Text>

      <ErrorBanner message={error} />

      {activeGame ? (
        <EditorialCard style={{ marginBottom: SPACING.xl }}>
          <View style={styles.rowBetween}>
            <View style={[styles.row, { gap: SPACING.sm }]}>
              <TagBadge
                label={GAME_LABELS[activeGame.game_type] ?? activeGame.game_type}
                tone="accent"
              />
              <TagBadge
                label={
                  activeGame.status === 'active'
                    ? activeGame.turn_user_id === currentUser.id
                      ? 'Sua vez'
                      : 'Aguardando parceiro'
                    : activeGame.termination_reason ?? activeGame.status
                }
                tone={activeGame.status === 'active' ? 'neutral' : 'success'}
              />
            </View>
            <EditorialButton
              label="Fechar"
              variant="ghost"
              onPress={() => setActiveGame(null)}
            />
          </View>

          <HairlineDivider style={{ marginVertical: SPACING.md }} />
          {renderGameBoard()}

          {activeGame.status === 'active' ? (
            <View style={{ marginTop: SPACING.md }}>
              <EditorialButton
                label="Desistir da partida"
                variant="danger"
                icon={<Flag size={16} color={colors.onAccent} strokeWidth={ICON_STROKE_WIDTH} />}
                onPress={() => void handleResign()}
              />
            </View>
          ) : null}
        </EditorialCard>
      ) : null}

      <EditorialCard style={{ marginBottom: SPACING.lg }}>
        <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: SPACING.sm }]}>
          INICIAR NOVA PARTIDA
        </Text>
        <View style={[styles.row, { gap: SPACING.sm }]}>
          {gameTypes.map((gt) => (
            <EditorialButton
              key={gt.game_type}
              label={gt.display_name}
              variant="secondary"
              icon={<Plus size={16} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
              onPress={() => void handleCreateGame(gt.game_type)}
            />
          ))}
        </View>
      </EditorialCard>

      {games.length === 0 ? (
        <EmptyState
          icon={<Gamepad2 size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhuma partida iniciada."
          subtitle="Escolha um jogo acima para convidar seu parceiro."
        />
      ) : (
        games.map((g) => {
          const isMyTurn = g.status === 'active' && g.turn_user_id === currentUser.id;
          return (
            <Pressable
              key={g.id}
              onPress={() => void loadDetail(g.id)}
              style={{ marginBottom: SPACING.sm }}
            >
              <EditorialCard accentBorder={activeGame?.id === g.id}>
                <View style={styles.rowBetween}>
                  <View style={[styles.row, { gap: SPACING.sm }]}>
                    <TagBadge label={GAME_LABELS[g.game_type] ?? g.game_type} />
                    <TagBadge
                      label={
                        g.status === 'active'
                          ? isMyTurn
                            ? 'Sua vez'
                            : 'Vez do parceiro'
                          : g.status
                      }
                      tone={isMyTurn ? 'accent' : 'neutral'}
                    />
                  </View>
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                    {g.mode.toUpperCase()}
                  </Text>
                </View>
              </EditorialCard>
            </Pressable>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: SPACING.xxxl,
  },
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
  pgnBox: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
  },
});
