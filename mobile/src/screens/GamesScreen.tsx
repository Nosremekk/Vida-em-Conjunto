import { ChevronDown, ChevronUp, Flag, Gamepad2, Plus, RotateCcw, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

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
  OfflineBanner,
  StatusBanner,
  TagBadge,
} from '../components/EditorialPrimitives';
import { BattleshipBoard } from '../components/games/BattleshipBoard';
import { CheckersBoard } from '../components/games/CheckersBoard';
import { CrosswordBoard, CrosswordClue } from '../components/games/CrosswordBoard';
import { DrawGuessBoard } from '../components/games/DrawGuessBoard';
import { GeoGuessBoard } from '../components/games/GeoGuessBoard';
import { HangmanBoard } from '../components/games/HangmanBoard';
import { MinesweeperBoard } from '../components/games/MinesweeperBoard';
import { QuizGameView } from '../components/games/QuizGameView';
import { StopBoard } from '../components/games/StopBoard';
import { SudokuBoard } from '../components/games/SudokuBoard';
import { TermoBoard } from '../components/games/TermoBoard';
import { TicTacToeBoard } from '../components/games/TicTacToeBoard';
import { WordSearchBoard } from '../components/games/WordSearchBoard';
import { useTheme } from '../theme/ThemeContext';
import { ICON_STROKE_WIDTH, MAX_CONTENT_WIDTH, RADII, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { getCached, isNetworkFailure, setCached } from '../utils/cache';
import { formatDateBr } from '../utils/format';

const GAME_LABELS: Record<string, string> = {
  chess: 'Xadrez',
  tictactoe: 'Jogo da Velha',
  checkers: 'Dama',
  quiz: 'Quiz',
  sudoku: 'Sudoku',
  termo: 'Termo',
  battleship: 'Batalha Naval',
  hangman: 'Forca',
  crossword: 'Palavras Cruzadas',
  stop: 'Stop',
  drawguess: 'Desenho e Adivinha',
  wordsearch: 'Caça-Palavras',
  minesweeper: 'Campo Minado',
  geoguess: 'Adivinhe o Lugar',
};

type GameCatalogTab = 'words' | 'board' | 'party';

const GAME_CATALOG_TABS: { key: GameCatalogTab; label: string; types: string[] }[] = [
  { key: 'words', label: 'Palavras', types: ['wordsearch', 'crossword', 'termo', 'hangman', 'stop'] },
  {
    key: 'board',
    label: 'Tabuleiro',
    types: ['chess', 'checkers', 'tictactoe', 'battleship', 'sudoku', 'minesweeper'],
  },
  { key: 'party', label: 'Mapa e Quiz', types: ['geoguess', 'drawguess', 'quiz'] },
];

const DEFAULT_STOP_CATEGORIES = [
  'Nome',
  'Cidade / País',
  'Animal',
  'Objeto',
  'Comida',
  'Filme / Série',
];

const ALLOWED_GAME_TYPES = new Set([
  'chess',
  'tictactoe',
  'checkers',
  'quiz',
  'sudoku',
  'termo',
  'battleship',
  'hangman',
  'crossword',
  'stop',
  'drawguess',
  'wordsearch',
  'minesweeper',
  'geoguess',
]);

const COOP_GAME_TYPES = new Set(['sudoku', 'termo', 'crossword', 'wordsearch', 'minesweeper']);

const STATUS_LABELS: Record<Game['status'], string> = {
  active: 'Em andamento',
  finished: 'Encerrada',
  draw: 'Empate',
  resigned: 'Desistência',
  aborted: 'Cancelada',
};

const REASON_LABELS: Record<string, string> = {
  checkmate: 'Xeque-mate',
  resignation: 'Desistência',
  stalemate: 'Afogamento',
  insufficient_material: 'Material insuficiente',
  repetition: 'Repetição',
  fifty_moves: 'Regra dos 50 lances',
  three_in_a_row: 'Encerrada',
  no_legal_moves: 'Sem lances',
  target_score_reached: 'Encerrada',
  sudoku_solved: 'Resolvido',
  termo_solved: 'Descoberta',
  termo_failed: 'Sem tentativas',
  fleet_sunk: 'Frota afundada',
  hangman_solved: 'Descoberta',
  hangman_failed: 'Sem tentativas',
  crossword_solved: 'Resolvido',
  stop_completed: 'Encerrada',
  stop_draw: 'Empate',
  drawguess_completed: 'Encerrada',
  drawguess_draw: 'Empate',
  wordsearch_solved: 'Resolvido',
  minesweeper_cleared: 'Campo limpo',
  minesweeper_exploded: 'Mina acionada',
  geoguess_completed: 'Encerrada',
  geoguess_draw: 'Empate',
  draw: 'Empate',
};

export function GamesScreen({ currentUser }: { currentUser: UserPublic }) {
  const { colors } = useTheme();
  const [gameTypes, setGameTypes] = useState<GameTypeInfo[]>([]);
  const [games, setGames] = useState<Game[]>([]);
  const [partner, setPartner] = useState<UserPublic | null>(null);
  const [activeGame, setActiveGame] = useState<GameDetail | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmResetScoreboard, setConfirmResetScoreboard] = useState(false);
  const [showCwConfig, setShowCwConfig] = useState(false);
  const [cwSize, setCwSize] = useState<5 | 7 | 9>(5);
  const [cwDifficulty, setCwDifficulty] = useState<'facil' | 'medio' | 'dificil'>('medio');
  const [showWsConfig, setShowWsConfig] = useState(false);
  const [wsSize, setWsSize] = useState<8 | 10 | 12>(10);
  const [showMsConfig, setShowMsConfig] = useState(false);
  const [msDifficulty, setMsDifficulty] = useState<'facil' | 'medio' | 'dificil'>('facil');
  const [catalogTab, setCatalogTab] = useState<GameCatalogTab>('words');
  const [showStopConfig, setShowStopConfig] = useState(false);
  const [stopCategories, setStopCategories] = useState<string[]>(DEFAULT_STOP_CATEGORIES);
  const [newStopCat, setNewStopCat] = useState('');
  const [stopRounds, setStopRounds] = useState<1 | 3 | 5>(3);
  const [stopSeconds, setStopSeconds] = useState<60 | 90 | 120>(90);
  const [sharedTermoIds, setSharedTermoIds] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [submittingMove, setSubmittingMove] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const [typesRes, gamesRes, meRes] = await Promise.all([
        api.listGameTypes(),
        api.listGames({ limit: 100 }),
        api.getMe(),
      ]);
      const filteredTypes = typesRes.filter((t) => ALLOWED_GAME_TYPES.has(t.game_type));
      const filteredGames = gamesRes.items.filter((g) => ALLOWED_GAME_TYPES.has(g.game_type));
      setGameTypes(filteredTypes);
      setGames(filteredGames);
      setPartner(meRes.partner);
      setOfflineMode(false);
      setError(null);
      await setCached('games_list', {
        gameTypes: filteredTypes,
        games: filteredGames.slice(0, 20),
        partner: meRes.partner,
      });
    } catch (err) {
      if (isNetworkFailure(err)) {
        const cached = await getCached<{
          gameTypes: GameTypeInfo[];
          games: Game[];
          partner: UserPublic | null;
        }>('games_list');
        if (cached) {
          setGameTypes(cached.gameTypes);
          setGames(cached.games);
          setPartner(cached.partner);
          setOfflineMode(true);
          setError(null);
          return;
        }
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar jogos.');
    }
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadList();
    if (activeGame) {
      await loadDetail(activeGame.id);
    }
    setRefreshing(false);
  };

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
      if (ev.event === 'game.reset') {
        setActiveGame(null);
        void loadList();
        return;
      }
      if (ev.event === 'game.moved' || ev.event === 'game.finished') {
        const evGameId = ev.payload.game_id;
        const evGameType = ev.payload.game_type;
        const evMove = ev.payload.move as { action?: string } | undefined;
        const evState = ev.payload.state as Record<string, unknown> | undefined;
        if (
          ev.event === 'game.moved' &&
          evGameType === 'drawguess' &&
          (evMove?.action === 'update_canvas' || evMove?.action === 'clear_canvas')
        ) {
          if (
            activeGame &&
            typeof evGameId === 'string' &&
            evGameId === activeGame.id &&
            Array.isArray(evState?.strokes)
          ) {
            setActiveGame((prev) =>
              prev && prev.id === evGameId
                ? { ...prev, state: { ...prev.state, strokes: evState.strokes } }
                : prev,
            );
          }
          return;
        }
        void loadList();
        if (activeGame && typeof evGameId === 'string' && evGameId === activeGame.id) {
          void loadDetail(activeGame.id);
        }
      }
    });
  }, [activeGame, loadDetail, loadList]);

  const partnerA = currentUser.role === 'partner_a' ? currentUser : partner;
  const partnerB = currentUser.role === 'partner_b' ? currentUser : partner;

  const stats = useMemo(() => {
    let activeCount = 0;
    let finishedCount = 0;
    let winsA = 0;
    let winsB = 0;
    let draws = 0;

    const byType: Record<string, { total: number; winsA: number; winsB: number; draws: number }> = {
      chess: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      checkers: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      tictactoe: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      quiz: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      sudoku: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      termo: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      battleship: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      hangman: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      crossword: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      stop: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      drawguess: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      wordsearch: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      minesweeper: { total: 0, winsA: 0, winsB: 0, draws: 0 },
      geoguess: { total: 0, winsA: 0, winsB: 0, draws: 0 },
    };

    for (const g of games) {
      const bucket = byType[g.game_type];
      if (g.status === 'active') {
        activeCount += 1;
        continue;
      }
      finishedCount += 1;
      if (bucket) bucket.total += 1;

      if (g.status === 'draw') {
        draws += 1;
        if (bucket) bucket.draws += 1;
      } else if (partnerA && g.winner_user_id === partnerA.id) {
        winsA += 1;
        if (bucket) bucket.winsA += 1;
      } else if (partnerB && g.winner_user_id === partnerB.id) {
        winsB += 1;
        if (bucket) bucket.winsB += 1;
      }
    }

    return { activeCount, finishedCount, winsA, winsB, draws, byType };
  }, [games, partnerA, partnerB]);

  const termoStreak = useMemo(() => {
    const sample = games.find(
      (g) => g.game_type === 'termo' && typeof g.state.streak === 'number',
    );
    return sample ? Number(sample.state.streak) : 0;
  }, [games]);

  const crosswordStreak = useMemo(() => {
    const sample = games.find(
      (g) => g.game_type === 'crossword' && typeof g.state.streak === 'number',
    );
    return sample ? Number(sample.state.streak) : 0;
  }, [games]);

  const wordsearchStreak = useMemo(() => {
    const sample = games.find(
      (g) => g.game_type === 'wordsearch' && typeof g.state.streak === 'number',
    );
    return sample ? Number(sample.state.streak) : 0;
  }, [games]);

  const activeGames = useMemo(() => games.filter((g) => g.status === 'active'), [games]);
  const finishedGames = useMemo(() => games.filter((g) => g.status !== 'active'), [games]);

  const handleCreateGame = async (
    gameType: string,
    extraConfig?: Record<string, unknown>,
  ) => {
    setError(null);
    setStatusMsg(null);
    try {
      const config =
        extraConfig ?? (gameType === 'chess' ? { color_preference: 'white' } : {});
      const created = await api.createGame({
        game_type: gameType,
        mode: 'live',
        config,
      });
      await loadList();
      await loadDetail(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar partida.');
    }
  };

  const handleShareTermoResult = async (game: GameDetail) => {
    const mode = game.state.mode === 'free' ? 'free' : 'daily';
    const dailyDate = typeof game.state.daily_date === 'string' ? game.state.daily_date : null;
    const guesses = (game.state.guesses as unknown[] | undefined) ?? [];
    const maxAttempts = Number(game.state.max_attempts ?? 6);
    const solved = game.termination_reason === 'termo_solved';
    const score = solved ? `${guesses.length}/${maxAttempts}` : `X/${maxAttempts}`;
    const shortDate = dailyDate ? formatDateBr(dailyDate).slice(0, 5) : '';
    const body =
      mode === 'daily' && shortDate
        ? `Termo do Dia (${shortDate}) — ${score}`
        : `Termo Livre — ${score}`;

    setError(null);
    try {
      await api.createPost({
        kind: 'note',
        body,
        send_to_widget: false,
      });
      setSharedTermoIds((prev) => ({ ...prev, [game.id]: true }));
      setStatusMsg('Resultado publicado no Diário.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao publicar resultado.');
    }
  };

  const handleSubmitMove = async (move: Record<string, unknown>) => {
    if (!activeGame) return;
    setError(null);
    setSubmittingMove(true);
    try {
      await api.submitGameMove(activeGame.id, move);
      await loadDetail(activeGame.id);
      await loadList();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Lance inválido.');
    } finally {
      setSubmittingMove(false);
    }
  };

  const handleRematch = async (game: GameDetail) => {
    let config: Record<string, unknown> = {};
    if (game.game_type === 'chess') {
      config = { color_preference: 'white' };
    } else if (game.game_type === 'termo') {
      config = { mode: 'free' };
    } else if (game.game_type === 'crossword') {
      config = {
        mode: 'free',
        size: Number(game.state.size ?? 5),
        difficulty: String(game.state.difficulty ?? 'medio'),
      };
    } else if (game.game_type === 'wordsearch') {
      config = {
        mode: 'free',
        size: Number(game.state.size ?? 10),
      };
    } else if (game.game_type === 'minesweeper') {
      config = {
        difficulty: String(game.state.difficulty ?? 'facil'),
      };
    } else if (game.game_type === 'geoguess') {
      config = { rounds: 4 };
    }
    await handleCreateGame(game.game_type, config);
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

  const handleResetScoreboard = async (includeActive: boolean) => {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await api.resetGamesScoreboard(includeActive);
      setConfirmResetScoreboard(false);
      if (includeActive) {
        setActiveGame(null);
      }
      await loadList();
      setStatusMsg(
        res.deleted > 0
          ? `Placar zerado (${res.deleted} partida${res.deleted === 1 ? '' : 's'} removida${res.deleted === 1 ? '' : 's'}).`
          : 'Nenhuma partida para remover.',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao zerar placar.');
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

    if (activeGame.game_type === 'sudoku') {
      const initialBoard = (activeGame.state.initial_board as number[][] | undefined) ?? [];
      const currentBoard = (activeGame.state.current_board as number[][] | undefined) ?? [];
      const cellAuthors =
        (activeGame.state.cell_authors as Record<string, string> | undefined) ?? {};
      const notes = (activeGame.state.notes as Record<string, number[]> | undefined) ?? {};
      const conflicts = (activeGame.state.conflicts as number[][] | undefined) ?? [];
      const filledCount = Number(activeGame.state.filled_count ?? 0);
      const mistakes = Number(activeGame.state.mistakes ?? 0);
      const canUndo = Boolean(activeGame.state.can_undo);
      const hintsUsed = Number(activeGame.state.hints_used ?? 0);
      const maxHints = Number(activeGame.state.max_hints ?? 3);

      return (
        <SudokuBoard
          initialBoard={initialBoard}
          currentBoard={currentBoard}
          cellAuthors={cellAuthors}
          notes={notes}
          conflicts={conflicts}
          partnerAId={partnerA?.id}
          partnerBId={partnerB?.id}
          filledCount={filledCount}
          mistakes={mistakes}
          canUndo={canUndo}
          hintsUsed={hintsUsed}
          maxHints={maxHints}
          canMove={activeGame.status === 'active'}
          onSetCell={(row, col, value) =>
            void handleSubmitMove({ action: 'set', row, col, value })
          }
          onToggleNote={(row, col, value) =>
            void handleSubmitMove({ action: 'note', row, col, value })
          }
          onUndo={() => void handleSubmitMove({ action: 'undo' })}
          onHint={(row, col) =>
            void handleSubmitMove(
              row !== undefined && col !== undefined
                ? { action: 'hint', row, col }
                : { action: 'hint' },
            )
          }
        />
      );
    }

    if (activeGame.game_type === 'termo') {
      const termoMode = activeGame.state.mode === 'free' ? 'free' : 'daily';
      const dailyDate =
        typeof activeGame.state.daily_date === 'string' ? activeGame.state.daily_date : null;
      const guesses =
        (activeGame.state.guesses as
          | { word: string; feedback: ('correct' | 'present' | 'absent')[]; by?: string }[]
          | undefined) ?? [];
      const maxAttempts = Number(activeGame.state.max_attempts ?? 6);
      const revealedWord =
        typeof activeGame.state.revealed_word === 'string'
          ? activeGame.state.revealed_word
          : null;

      return (
        <TermoBoard
          mode={termoMode}
          dailyDate={dailyDate}
          guesses={guesses}
          maxAttempts={maxAttempts}
          revealedWord={revealedWord}
          canMove={activeGame.status === 'active'}
          isFinished={activeGame.status !== 'active'}
          sharedToFeed={Boolean(sharedTermoIds[activeGame.id])}
          onSubmitWord={(word) => void handleSubmitMove({ word })}
          onShareToFeed={() => void handleShareTermoResult(activeGame)}
        />
      );
    }

    if (activeGame.game_type === 'battleship') {
      const phase = activeGame.state.phase === 'playing' ? 'playing' : 'setup';
      const myShips =
        (activeGame.state.my_ships as { id?: string; size?: number; cells: number[][] }[] | undefined) ??
        [];
      const myReady = Boolean(activeGame.state.my_ready);
      const opponentReady = Boolean(activeGame.state.opponent_ready);
      const myShots =
        (activeGame.state.my_shots as
          | { row: number; col: number; result: 'hit' | 'miss' | 'sunk' }[]
          | undefined) ?? [];
      const opponentShots =
        (activeGame.state.opponent_shots as
          | { row: number; col: number; result: 'hit' | 'miss' | 'sunk' }[]
          | undefined) ?? [];
      const opponentSunkShips =
        (activeGame.state.opponent_sunk_ships as
          | { id?: string; size?: number; cells: number[][] }[]
          | undefined) ?? [];

      return (
        <BattleshipBoard
          phase={phase}
          myShips={myShips}
          myReady={myReady}
          opponentReady={opponentReady}
          myShots={myShots}
          opponentShots={opponentShots}
          opponentSunkShips={opponentSunkShips}
          isMyTurn={isMyTurn}
          isActive={activeGame.status === 'active'}
          onPlaceFleet={(ships) => void handleSubmitMove({ action: 'place_fleet', ships })}
          onFire={(row, col) => void handleSubmitMove({ action: 'fire', row, col })}
        />
      );
    }

    if (activeGame.game_type === 'hangman') {
      const phase = activeGame.state.phase === 'playing' ? 'playing' : 'setup';
      const isSetter = activeGame.players.setter === currentUser.id;
      const maskedWord = (activeGame.state.masked_word as (string | null)[] | undefined) ?? [];
      const hint = typeof activeGame.state.hint === 'string' ? activeGame.state.hint : null;
      const guessedLetters = (activeGame.state.guessed_letters as string[] | undefined) ?? [];
      const wrongLetters = (activeGame.state.wrong_letters as string[] | undefined) ?? [];
      const wrongCount = Number(activeGame.state.wrong_count ?? 0);
      const maxWrong = Number(activeGame.state.max_wrong ?? 6);
      const revealedWord =
        typeof activeGame.state.revealed_word === 'string'
          ? activeGame.state.revealed_word
          : null;

      return (
        <HangmanBoard
          phase={phase}
          isSetter={isSetter}
          maskedWord={maskedWord}
          hint={hint}
          guessedLetters={guessedLetters}
          wrongLetters={wrongLetters}
          wrongCount={wrongCount}
          maxWrong={maxWrong}
          revealedWord={revealedWord}
          isActive={activeGame.status === 'active'}
          onSetWord={(word, h) =>
            void handleSubmitMove({ action: 'set_word', word, hint: h || null })
          }
          onGuessLetter={(letter) => void handleSubmitMove({ action: 'guess_letter', letter })}
          onGuessWord={(word) => void handleSubmitMove({ action: 'guess_word', word })}
        />
      );
    }

    if (activeGame.game_type === 'stop') {
      return (
        <StopBoard
          state={activeGame.state}
          players={activeGame.players}
          myUserId={currentUser.id}
          partnerAId={partnerA?.id}
          partnerBId={partnerB?.id}
          partnerAName={partnerA?.display_name ?? ''}
          partnerBName={partnerB?.display_name ?? ''}
          isActive={activeGame.status === 'active'}
          onSubmitMove={(move) => void handleSubmitMove(move)}
        />
      );
    }

    if (activeGame.game_type === 'drawguess') {
      return (
        <DrawGuessBoard
          state={activeGame.state}
          players={activeGame.players}
          myUserId={currentUser.id}
          partnerAId={partnerA?.id}
          partnerBId={partnerB?.id}
          partnerAName={partnerA?.display_name ?? ''}
          partnerBName={partnerB?.display_name ?? ''}
          isActive={activeGame.status === 'active'}
          onSubmitMove={(move) => void handleSubmitMove(move)}
        />
      );
    }

    if (activeGame.game_type === 'wordsearch') {
      const wsMode = activeGame.state.mode === 'free' ? 'free' : 'daily';
      const dailyDate =
        typeof activeGame.state.daily_date === 'string' ? activeGame.state.daily_date : null;
      const size = Number(activeGame.state.size ?? 10);
      const theme = typeof activeGame.state.theme === 'string' ? activeGame.state.theme : '';
      const grid = (activeGame.state.grid as string[][] | undefined) ?? [];
      const words = (activeGame.state.words as string[] | undefined) ?? [];
      const found =
        (activeGame.state.found as Record<string, { by: string; cells: number[][] }> | undefined) ??
        {};
      const hintCells = (activeGame.state.hint_cells as number[][] | undefined) ?? [];
      const hintsUsed = Number(activeGame.state.hints_used ?? 0);
      const maxHints = Number(activeGame.state.max_hints ?? 3);

      return (
        <WordSearchBoard
          key={activeGame.id}
          mode={wsMode}
          dailyDate={dailyDate}
          size={size}
          theme={theme}
          grid={grid}
          words={words}
          found={found}
          hintCells={hintCells}
          hintsUsed={hintsUsed}
          maxHints={maxHints}
          partnerAId={partnerA?.id}
          partnerBId={partnerB?.id}
          canMove={activeGame.status === 'active'}
          onSelectWord={(start, end) => void handleSubmitMove({ action: 'select', start, end })}
          onHint={() => void handleSubmitMove({ action: 'hint' })}
        />
      );
    }

    if (activeGame.game_type === 'crossword') {
      const cwMode = activeGame.state.mode === 'free' ? 'free' : 'daily';
      const dailyDate =
        typeof activeGame.state.daily_date === 'string' ? activeGame.state.daily_date : null;
      const size = Number(activeGame.state.size ?? 5);
      const difficulty = String(activeGame.state.difficulty ?? 'medio');
      const blocks = (activeGame.state.blocks as boolean[][] | undefined) ?? [];
      const numbers = (activeGame.state.numbers as (number | null)[][] | undefined) ?? [];
      const currentGrid = (activeGame.state.current_grid as (string | null)[][] | undefined) ?? [];
      const acrossClues = (activeGame.state.across_clues as CrosswordClue[] | undefined) ?? [];
      const downClues = (activeGame.state.down_clues as CrosswordClue[] | undefined) ?? [];
      const checkedCells =
        (activeGame.state.checked_cells as Record<string, 'correct' | 'wrong'> | undefined) ?? {};
      const filledCount = Number(activeGame.state.filled_count ?? 0);
      const totalCells = Number(activeGame.state.total_cells ?? 0);
      const hintsUsed = Number(activeGame.state.hints_used ?? 0);
      const maxHints = Number(activeGame.state.max_hints ?? 5);

      return (
        <CrosswordBoard
          mode={cwMode}
          dailyDate={dailyDate}
          size={size}
          difficulty={difficulty}
          blocks={blocks}
          numbers={numbers}
          currentGrid={currentGrid}
          acrossClues={acrossClues}
          downClues={downClues}
          checkedCells={checkedCells}
          filledCount={filledCount}
          totalCells={totalCells}
          hintsUsed={hintsUsed}
          maxHints={maxHints}
          canMove={activeGame.status === 'active'}
          onSetLetter={(row, col, letter) =>
            void handleSubmitMove({ action: 'set', row, col, letter })
          }
          onCheckWord={(direction, number) =>
            void handleSubmitMove({ action: 'check_word', direction, number })
          }
          onRevealCell={(row, col) =>
            void handleSubmitMove({ action: 'reveal_cell', row, col })
          }
        />
      );
    }

    if (activeGame.game_type === 'minesweeper') {
      const difficulty = String(activeGame.state.difficulty ?? 'facil');
      const rows = Number(activeGame.state.rows ?? 9);
      const cols = Number(activeGame.state.cols ?? 9);
      const minesRemaining = Number(activeGame.state.mines_remaining ?? 10);
      const revealed = (activeGame.state.revealed as Record<string, number> | undefined) ?? {};
      const revealedCount = Number(activeGame.state.revealed_count ?? 0);
      const safeTotal = Number(activeGame.state.safe_total ?? rows * cols - 10);
      const flagged = (activeGame.state.flagged as number[][] | undefined) ?? [];
      const mines = activeGame.state.mines as number[][] | undefined;
      const explodedCell = (activeGame.state.exploded_cell as number[] | null | undefined) ?? null;

      return (
        <MinesweeperBoard
          key={activeGame.id}
          difficulty={difficulty}
          rows={rows}
          cols={cols}
          minesRemaining={minesRemaining}
          revealed={revealed}
          revealedCount={revealedCount}
          safeTotal={safeTotal}
          flagged={flagged}
          mines={mines}
          explodedCell={explodedCell}
          canMove={activeGame.status === 'active'}
          onReveal={(row, col) => void handleSubmitMove({ action: 'reveal', row, col })}
          onFlag={(row, col) => void handleSubmitMove({ action: 'flag', row, col })}
        />
      );
    }

    if (activeGame.game_type === 'geoguess') {
      const partnerNames: Record<string, string> = {};
      if (partnerA) partnerNames[partnerA.id] = partnerA.display_name;
      if (partnerB) partnerNames[partnerB.id] = partnerB.display_name;

      return (
        <GeoGuessBoard
          key={activeGame.id}
          state={activeGame.state as never}
          currentUserId={currentUser.id}
          partnerNames={partnerNames}
          status={activeGame.status}
          onMove={handleSubmitMove}
          onResign={handleResign}
          busy={submittingMove}
        />
      );
    }

    return null;
  };

  const formatGameVariantBadge = (g: Game): string | null => {
    if (g.game_type === 'crossword') {
      if (g.state.mode === 'daily' && typeof g.state.daily_date === 'string') {
        return `Diária · ${formatDateBr(g.state.daily_date).slice(0, 5)}`;
      }
      const sz = Number(g.state.size ?? 5);
      const diffRaw = String(g.state.difficulty ?? 'medio');
      const diff = diffRaw === 'facil' ? 'Fácil' : diffRaw === 'dificil' ? 'Difícil' : 'Médio';
      return `Livre · ${sz}×${sz} · ${diff}`;
    }
    if (g.game_type === 'termo') {
      if (g.state.mode === 'daily' && typeof g.state.daily_date === 'string') {
        return `Diário · ${formatDateBr(g.state.daily_date).slice(0, 5)}`;
      }
      return 'Livre';
    }
    if (g.game_type === 'wordsearch') {
      if (g.state.mode === 'daily' && typeof g.state.daily_date === 'string') {
        return `Diário · ${formatDateBr(g.state.daily_date).slice(0, 5)}`;
      }
      const sz = Number(g.state.size ?? 10);
      return `Livre · ${sz}×${sz}`;
    }
    if (g.game_type === 'minesweeper') {
      const diffRaw = String(g.state.difficulty ?? 'facil');
      const diff = diffRaw === 'facil' ? 'Fácil' : diffRaw === 'dificil' ? 'Difícil' : 'Médio';
      return diff;
    }
    if (g.game_type === 'geoguess') {
      const curR = Number(g.state.current_round ?? 1);
      const totR = Number(g.state.rounds_total ?? 5);
      return `Rodada ${curR}/${totR}`;
    }
    return null;
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          tintColor={colors.accent}
          colors={[colors.accent]}
        />
      }
    >
      <Text style={[TYPOGRAPHY.display, { color: colors.textPrimary, marginBottom: SPACING.lg }]}>
        Jogos
      </Text>

      <OfflineBanner visible={offlineMode} />
      <ErrorBanner message={error} />
      <StatusBanner message={statusMsg} />

      {activeGame ? (
        <EditorialCard style={{ marginBottom: SPACING.xl }}>
          <View style={styles.rowBetween}>
            <View style={[styles.row, { gap: SPACING.sm }]}>
              <TagBadge
                label={GAME_LABELS[activeGame.game_type] ?? activeGame.game_type}
                tone="accent"
              />
              {activeGame.status !== 'active' ? (
                <TagBadge
                  label={
                    (activeGame.termination_reason &&
                      REASON_LABELS[activeGame.termination_reason]) ||
                    STATUS_LABELS[activeGame.status]
                  }
                  tone="success"
                />
              ) : activeGame.game_type === 'crossword' || activeGame.game_type === 'termo' ? null : (
                <TagBadge
                  label={
                    COOP_GAME_TYPES.has(activeGame.game_type)
                      ? 'Cooperativo'
                      : activeGame.game_type === 'battleship' &&
                          activeGame.state.phase === 'setup'
                        ? 'Preparação'
                        : activeGame.game_type === 'drawguess' && activeGame.turn_user_id === null
                          ? 'Ao vivo'
                          : activeGame.turn_user_id === currentUser.id
                            ? 'Sua vez'
                            : 'Aguardando parceiro'
                  }
                  tone="neutral"
                />
              )}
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
            activeGame.game_type === 'geoguess' ? null : (
              <View style={{ marginTop: SPACING.md, alignItems: 'flex-start' }}>
                <EditorialButton
                  label="Desistir da partida"
                  variant="secondary"
                  icon={<Flag size={15} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />}
                  onPress={() => void handleResign()}
                />
              </View>
            )
          ) : (
            <View style={{ marginTop: SPACING.md, alignItems: 'flex-start' }}>
              <EditorialButton
                label={
                  (activeGame.game_type === 'termo' ||
                    activeGame.game_type === 'crossword' ||
                    activeGame.game_type === 'wordsearch') &&
                  activeGame.state.mode === 'daily'
                    ? 'Jogar modo livre'
                    : 'Revanche'
                }
                variant="secondary"
                icon={
                  <RotateCcw
                    size={15}
                    color={colors.textPrimary}
                    strokeWidth={ICON_STROKE_WIDTH}
                  />
                }
                onPress={() => void handleRematch(activeGame)}
              />
            </View>
          )}
        </EditorialCard>
      ) : null}

      {/* 1. Jogos do Dia */}
      <EditorialCard style={{ marginBottom: SPACING.lg }}>
        <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: SPACING.sm }]}>
          JOGOS DO DIA
        </Text>
        <View style={styles.dailyRow}>
          <Pressable
            onPress={() => void handleCreateGame('wordsearch', { mode: 'daily' })}
            style={({ pressed }) => [
              styles.dailyCard,
              {
                borderColor: colors.accent,
                backgroundColor: pressed ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
              Caça-Palavras
            </Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent, marginTop: 4 }]}>
              SEQUÊNCIA {wordsearchStreak}D
            </Text>
          </Pressable>

          <Pressable
            onPress={() => void handleCreateGame('crossword', { mode: 'daily' })}
            style={({ pressed }) => [
              styles.dailyCard,
              {
                borderColor: colors.accent,
                backgroundColor: pressed ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>
              Cruzadas
            </Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent, marginTop: 4 }]}>
              SEQUÊNCIA {crosswordStreak}D
            </Text>
          </Pressable>

          <Pressable
            onPress={() => void handleCreateGame('termo', { mode: 'daily' })}
            style={({ pressed }) => [
              styles.dailyCard,
              {
                borderColor: colors.accent,
                backgroundColor: pressed ? colors.accentSoft : colors.surface,
              },
            ]}
          >
            <Text style={[TYPOGRAPHY.heading, { color: colors.textPrimary }]}>Termo</Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.accent, marginTop: 4 }]}>
              SEQUÊNCIA {termoStreak}D
            </Text>
          </Pressable>
        </View>
      </EditorialCard>

      {/* 2. Em andamento */}
      {activeGames.length > 0 ? (
        <View style={{ marginBottom: SPACING.lg }}>
          <Text
            style={[TYPOGRAPHY.label, { color: colors.textSecondary, marginBottom: SPACING.sm }]}
          >
            EM ANDAMENTO ({activeGames.length})
          </Text>
          {activeGames.map((g) => {
            const isMyTurn = g.turn_user_id === currentUser.id;
            const variantBadge = formatGameVariantBadge(g);
            const turnBadge = COOP_GAME_TYPES.has(g.game_type)
              ? variantBadge
              : g.game_type === 'battleship' && g.state.phase === 'setup'
                ? 'Preparação'
                : g.game_type === 'drawguess' && g.turn_user_id === null
                  ? 'Ao vivo'
                  : isMyTurn
                    ? 'Sua vez'
                    : 'Vez do parceiro';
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
                      {turnBadge ? (
                        <TagBadge
                          label={turnBadge}
                          tone={
                            isMyTurn ||
                            (g.state.mode === 'daily' &&
                              (g.game_type === 'termo' ||
                                g.game_type === 'crossword' ||
                                g.game_type === 'wordsearch'))
                              ? 'accent'
                              : 'neutral'
                          }
                        />
                      ) : null}
                    </View>
                    <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
                      {g.mode === 'live' ? 'AO VIVO' : 'POR TURNO'}
                    </Text>
                  </View>
                </EditorialCard>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* 3. Iniciar nova partida (organizado por categoria) */}
      <EditorialCard style={{ marginBottom: SPACING.lg }}>
        <View style={[styles.rowBetween, { marginBottom: SPACING.md }]}>
          <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
            INICIAR NOVA PARTIDA
          </Text>
          <View style={[styles.row, { gap: 6 }]}>
            {GAME_CATALOG_TABS.map((t) => {
              const active = catalogTab === t.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => {
                    setCatalogTab(t.key);
                    setShowCwConfig(false);
                    setShowStopConfig(false);
                    setShowWsConfig(false);
                    setShowMsConfig(false);
                  }}
                  style={[
                    styles.catalogTab,
                    {
                      borderColor: active ? colors.accent : colors.border,
                      backgroundColor: active ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                    {t.label.toUpperCase()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.newGameGrid}>
          {gameTypes
            .filter((gt) =>
              (GAME_CATALOG_TABS.find((t) => t.key === catalogTab)?.types ?? []).includes(
                gt.game_type,
              ),
            )
            .map((gt) =>
              gt.game_type === 'termo' ? (
                <EditorialButton
                  key="termo-free"
                  label="Termo Livre"
                  variant="secondary"
                  style={styles.newGameBtn}
                  icon={<Plus size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
                  onPress={() => void handleCreateGame('termo', { mode: 'free' })}
                />
              ) : gt.game_type === 'wordsearch' ? (
                <EditorialButton
                  key="wordsearch-free"
                  label="Caça-Palavras Livre"
                  variant={showWsConfig ? 'primary' : 'secondary'}
                  style={styles.newGameBtn}
                  icon={
                    <Plus
                      size={15}
                      color={showWsConfig ? colors.onAccent : colors.textPrimary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  }
                  onPress={() => {
                    setShowCwConfig(false);
                    setShowStopConfig(false);
                    setShowWsConfig((v) => !v);
                  }}
                />
              ) : gt.game_type === 'crossword' ? (
                <EditorialButton
                  key="crossword-free"
                  label="Cruzadas Livre"
                  variant={showCwConfig ? 'primary' : 'secondary'}
                  style={styles.newGameBtn}
                  icon={
                    <Plus
                      size={15}
                      color={showCwConfig ? colors.onAccent : colors.textPrimary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  }
                  onPress={() => {
                    setShowWsConfig(false);
                    setShowStopConfig(false);
                    setShowCwConfig((v) => !v);
                  }}
                />
              ) : gt.game_type === 'stop' ? (
                <EditorialButton
                  key="stop"
                  label="Stop"
                  variant={showStopConfig ? 'primary' : 'secondary'}
                  style={styles.newGameBtn}
                  icon={
                    <Plus
                      size={15}
                      color={showStopConfig ? colors.onAccent : colors.textPrimary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  }
                  onPress={() => {
                    setShowWsConfig(false);
                    setShowCwConfig(false);
                    setShowStopConfig((v) => !v);
                  }}
                />
              ) : gt.game_type === 'minesweeper' ? (
                <EditorialButton
                  key="minesweeper"
                  label="Campo Minado"
                  variant={showMsConfig ? 'primary' : 'secondary'}
                  style={styles.newGameBtn}
                  icon={
                    <Plus
                      size={15}
                      color={showMsConfig ? colors.onAccent : colors.textPrimary}
                      strokeWidth={ICON_STROKE_WIDTH}
                    />
                  }
                  onPress={() => {
                    setShowWsConfig(false);
                    setShowCwConfig(false);
                    setShowStopConfig(false);
                    setShowMsConfig((v) => !v);
                  }}
                />
              ) : (
                <EditorialButton
                  key={gt.game_type}
                  label={gt.display_name}
                  variant="secondary"
                  style={styles.newGameBtn}
                  icon={<Plus size={15} color={colors.textPrimary} strokeWidth={ICON_STROKE_WIDTH} />}
                  onPress={() => void handleCreateGame(gt.game_type)}
                />
              ),
            )}
        </View>

        {showMsConfig ? (
          <View style={[styles.cwConfigRow, { borderTopColor: colors.border }]}>
            {(
              [
                { key: 'facil', label: 'Fácil · 9×9' },
                { key: 'medio', label: 'Médio · 12×12' },
                { key: 'dificil', label: 'Difícil · 14×14' },
              ] as const
            ).map((opt) => (
              <Pressable
                key={opt.key}
                onPress={() => setMsDifficulty(opt.key)}
                style={[
                  styles.miniPill,
                  {
                    borderColor: msDifficulty === opt.key ? colors.accent : colors.border,
                    backgroundColor: msDifficulty === opt.key ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {opt.label.toUpperCase()}
                </Text>
              </Pressable>
            ))}
            <EditorialButton
              label="Iniciar"
              onPress={() => {
                setShowMsConfig(false);
                void handleCreateGame('minesweeper', { difficulty: msDifficulty });
              }}
            />
          </View>
        ) : null}

        {showWsConfig ? (
          <View style={[styles.cwConfigRow, { borderTopColor: colors.border }]}>
            {([8, 10, 12] as const).map((sz) => (
              <Pressable
                key={sz}
                onPress={() => setWsSize(sz)}
                style={[
                  styles.miniPill,
                  {
                    borderColor: wsSize === sz ? colors.accent : colors.border,
                    backgroundColor: wsSize === sz ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {sz}×{sz}
                </Text>
              </Pressable>
            ))}
            <EditorialButton
              label="Iniciar"
              onPress={() => {
                setShowWsConfig(false);
                void handleCreateGame('wordsearch', { mode: 'free', size: wsSize });
              }}
            />
          </View>
        ) : null}

        {showCwConfig ? (
          <View style={[styles.cwConfigRow, { borderTopColor: colors.border }]}>
            {([5, 7, 9] as const).map((sz) => (
              <Pressable
                key={sz}
                onPress={() => setCwSize(sz)}
                style={[
                  styles.miniPill,
                  {
                    borderColor: cwSize === sz ? colors.accent : colors.border,
                    backgroundColor: cwSize === sz ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {sz}×{sz}
                </Text>
              </Pressable>
            ))}
            {(['facil', 'medio', 'dificil'] as const).map((diff) => (
              <Pressable
                key={diff}
                onPress={() => setCwDifficulty(diff)}
                style={[
                  styles.miniPill,
                  {
                    borderColor: cwDifficulty === diff ? colors.accent : colors.border,
                    backgroundColor: cwDifficulty === diff ? colors.accentSoft : colors.surface,
                  },
                ]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                  {diff === 'facil' ? 'FÁCIL' : diff === 'medio' ? 'MÉDIO' : 'DIFÍCIL'}
                </Text>
              </Pressable>
            ))}
            <EditorialButton
              label="Iniciar"
              onPress={() => {
                setShowCwConfig(false);
                void handleCreateGame('crossword', {
                  mode: 'free',
                  size: cwSize,
                  difficulty: cwDifficulty,
                });
              }}
            />
          </View>
        ) : null}
        {showStopConfig ? (
          <View style={[styles.stopConfigBox, { borderTopColor: colors.border }]}>
            <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
              CATEGORIAS DO STOP ({stopCategories.length}/12)
            </Text>
            <View style={[styles.row, { gap: 6 }]}>
              {stopCategories.map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => {
                    if (stopCategories.length > 2) {
                      setStopCategories((prev) => prev.filter((c) => c !== cat));
                    }
                  }}
                  style={[
                    styles.miniPill,
                    {
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      borderColor: colors.borderStrong,
                      backgroundColor: colors.surfaceMuted,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                    {cat.toUpperCase()}
                  </Text>
                  {stopCategories.length > 2 ? (
                    <X size={11} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />
                  ) : null}
                </Pressable>
              ))}
            </View>

            <View style={[styles.row, { gap: SPACING.xs }]}>
              <TextInput
                value={newStopCat}
                onChangeText={setNewStopCat}
                placeholder="Nova categoria"
                placeholderTextColor={colors.textMuted}
                onSubmitEditing={() => {
                  const clean = newStopCat.trim();
                  if (
                    clean &&
                    stopCategories.length < 12 &&
                    !stopCategories.some((c) => c.toLowerCase() === clean.toLowerCase())
                  ) {
                    setStopCategories((prev) => [...prev, clean]);
                    setNewStopCat('');
                  }
                }}
                style={[
                  TYPOGRAPHY.bodyUi,
                  styles.stopCatInput,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceMuted,
                    color: colors.textPrimary,
                  },
                ]}
              />
              <EditorialButton
                label="Adicionar"
                variant="secondary"
                disabled={stopCategories.length >= 12 || !newStopCat.trim()}
                onPress={() => {
                  const clean = newStopCat.trim();
                  if (
                    clean &&
                    stopCategories.length < 12 &&
                    !stopCategories.some((c) => c.toLowerCase() === clean.toLowerCase())
                  ) {
                    setStopCategories((prev) => [...prev, clean]);
                    setNewStopCat('');
                  }
                }}
              />
            </View>

            <View style={[styles.row, { gap: 6 }]}>
              {([1, 3, 5] as const).map((r) => (
                <Pressable
                  key={r}
                  onPress={() => setStopRounds(r)}
                  style={[
                    styles.miniPill,
                    {
                      borderColor: stopRounds === r ? colors.accent : colors.border,
                      backgroundColor: stopRounds === r ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                    {r} {r === 1 ? 'RODADA' : 'RODADAS'}
                  </Text>
                </Pressable>
              ))}
              {([60, 90, 120] as const).map((sec) => (
                <Pressable
                  key={sec}
                  onPress={() => setStopSeconds(sec)}
                  style={[
                    styles.miniPill,
                    {
                      borderColor: stopSeconds === sec ? colors.accent : colors.border,
                      backgroundColor: stopSeconds === sec ? colors.accentSoft : colors.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textPrimary }]}>
                    {sec}S
                  </Text>
                </Pressable>
              ))}
              <EditorialButton
                label="Iniciar Stop"
                disabled={stopCategories.length < 2}
                onPress={() => {
                  setShowStopConfig(false);
                  void handleCreateGame('stop', {
                    categories: stopCategories,
                    rounds_total: stopRounds,
                    round_seconds: stopSeconds,
                  });
                }}
              />
            </View>
          </View>
        ) : null}
      </EditorialCard>

      {/* 4. Placar e Estatísticas */}
      <EditorialCard style={{ marginBottom: SPACING.lg }}>
        <View style={styles.rowBetween}>
          <Text style={[TYPOGRAPHY.label, { color: colors.textSecondary }]}>
            PLACAR E ESTATÍSTICAS
          </Text>
          <View style={[styles.row, { gap: SPACING.sm }]}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>
              {stats.finishedCount} ENCERRADAS · {stats.activeCount} EM ANDAMENTO
            </Text>
            {games.length > 0 ? (
              <Pressable
                onPress={() => setConfirmResetScoreboard((v) => !v)}
                style={[styles.miniPill, { borderColor: colors.border, backgroundColor: colors.surface }]}
              >
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                  ZERAR PLACAR
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {confirmResetScoreboard ? (
          <View style={[styles.cwConfigRow, { borderTopColor: colors.border, marginBottom: SPACING.sm }]}>
            <Text style={[TYPOGRAPHY.bodyUi, { fontSize: 13, color: colors.textSecondary, width: '100%' }]}>
              Apagar histórico e zerar o placar?
            </Text>
            <EditorialButton
              label="Zerar encerradas"
              variant="secondary"
              onPress={() => void handleResetScoreboard(false)}
            />
            <EditorialButton
              label="Zerar tudo"
              variant="danger"
              onPress={() => void handleResetScoreboard(true)}
            />
            <EditorialButton
              label="Cancelar"
              variant="ghost"
              onPress={() => setConfirmResetScoreboard(false)}
            />
          </View>
        ) : null}

        <View style={[styles.scoreboardRow, { borderColor: colors.border }]}>
          <View style={styles.scoreBlock}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerA }]}>
              {(partnerA?.display_name ?? '—').toUpperCase()}
            </Text>
            <Text style={[TYPOGRAPHY.title, { color: colors.partnerA, marginTop: 2 }]}>
              {stats.winsA}
            </Text>
          </View>
          <View style={styles.scoreBlock}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>EMPATES</Text>
            <Text style={[TYPOGRAPHY.title, { color: colors.textSecondary, marginTop: 2 }]}>
              {stats.draws}
            </Text>
          </View>
          <View style={styles.scoreBlock}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.partnerB }]}>
              {(partnerB?.display_name ?? '—').toUpperCase()}
            </Text>
            <Text style={[TYPOGRAPHY.title, { color: colors.partnerB, marginTop: 2 }]}>
              {stats.winsB}
            </Text>
          </View>
        </View>

        <View style={{ marginTop: SPACING.md }}>
          <View style={[styles.breakdownHeader, { borderTopColor: colors.border }]}>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>JOGO</Text>
            <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textMuted }]}>V – E – D</Text>
          </View>
          {(
            [
              'chess',
              'checkers',
              'tictactoe',
              'quiz',
              'sudoku',
              'termo',
              'battleship',
              'hangman',
              'crossword',
              'wordsearch',
              'minesweeper',
              'geoguess',
              'stop',
              'drawguess',
            ] as const
          ).map((typeKey) => {
            const b = stats.byType[typeKey];
            return (
              <View
                key={typeKey}
                style={[styles.breakdownRow, { borderTopColor: colors.border }]}
              >
                <Text style={[TYPOGRAPHY.bodyUi, { color: colors.textPrimary }]}>
                  {GAME_LABELS[typeKey]}
                </Text>
                <Text style={[TYPOGRAPHY.monoSmall, { color: colors.textSecondary }]}>
                  {typeKey === 'termo'
                    ? `${b.total} encerrada${b.total === 1 ? '' : 's'} · sequência ${termoStreak}d`
                    : typeKey === 'crossword'
                      ? `${b.total} encerrada${b.total === 1 ? '' : 's'} · sequência ${crosswordStreak}d`
                      : typeKey === 'wordsearch'
                        ? `${b.total} encerrada${b.total === 1 ? '' : 's'} · sequência ${wordsearchStreak}d`
                        : COOP_GAME_TYPES.has(typeKey)
                          ? `${b.total} encerrada${b.total === 1 ? '' : 's'}`
                          : `${b.winsA} – ${b.draws} – ${b.winsB}`}
                </Text>
              </View>
            );
          })}
        </View>
      </EditorialCard>

      {games.length === 0 ? (
        <EmptyState
          icon={<Gamepad2 size={28} color={colors.textMuted} strokeWidth={ICON_STROKE_WIDTH} />}
          title="Nenhuma partida iniciada."
        />
      ) : finishedGames.length > 0 ? (
        <View>
          <EditorialButton
            label={
              showHistory
                ? `Ocultar histórico (${finishedGames.length})`
                : `Ver histórico (${finishedGames.length})`
            }
            variant="secondary"
            icon={
              showHistory ? (
                <ChevronUp size={16} color={colors.textSecondary} strokeWidth={ICON_STROKE_WIDTH} />
              ) : (
                <ChevronDown
                  size={16}
                  color={colors.textSecondary}
                  strokeWidth={ICON_STROKE_WIDTH}
                />
              )
            }
            onPress={() => setShowHistory((v) => !v)}
          />

          {showHistory ? (
            <View style={{ marginTop: SPACING.sm }}>
              {finishedGames.map((g) => {
                const variantBadge = formatGameVariantBadge(g);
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
                          {variantBadge ? <TagBadge label={variantBadge} tone="neutral" /> : null}
                          <TagBadge label={STATUS_LABELS[g.status]} tone="neutral" />
                        </View>
                      </View>
                    </EditorialCard>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: MAX_CONTENT_WIDTH + SPACING.screen * 2,
    alignSelf: 'center',
    paddingHorizontal: SPACING.screen,
    paddingTop: SPACING.lg,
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
    flexWrap: 'wrap',
  },
  scoreboardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
  },
  scoreBlock: {
    flex: 1,
    alignItems: 'center',
  },
  breakdownHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingTop: 8,
    paddingBottom: 4,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingVertical: 7,
  },
  pgnBox: {
    borderWidth: 1,
    borderRadius: RADII.control,
    padding: SPACING.md,
  },
  cwConfigRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
  },
  stopConfigBox: {
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    gap: SPACING.sm,
  },
  stopCatInput: {
    flex: 1,
    minWidth: 150,
    height: 40,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: SPACING.md,
  },
  miniPill: {
    borderWidth: 1,
    borderRadius: RADII.badge,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  catalogTab: {
    height: 30,
    borderWidth: 1,
    borderRadius: RADII.control,
    paddingHorizontal: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dailyRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    flexWrap: 'wrap',
  },
  newGameGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  newGameBtn: {
    flexGrow: 1,
    flexBasis: '31%',
    minWidth: 148,
    paddingHorizontal: SPACING.md,
  },
  dailyCard: {
    flex: 1,
    minWidth: 140,
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: SPACING.md,
  },
});
