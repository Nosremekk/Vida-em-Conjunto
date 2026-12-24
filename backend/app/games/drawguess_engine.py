from __future__ import annotations

import copy
import random
import re
import unicodedata
from datetime import UTC, datetime
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

DEFAULT_ROUNDS_TOTAL = 4
ALLOWED_ROUNDS = (2, 4, 6)
DEFAULT_ROUND_SECONDS = 90
MIN_ROUND_SECONDS = 30
MAX_ROUND_SECONDS = 180

BASE_POINTS_DRAWER = 10
BASE_POINTS_GUESSER = 10
MAX_TIME_BONUS = 5

MAX_STROKES = 120
MAX_POINTS_PER_STROKE = 250
MAX_TOTAL_POINTS = 6000
MAX_GUESSES_STORED = 50
MAX_GUESS_LENGTH = 60

_HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")

# Lista curada de 84 palavras desenháveis em português (objetos, animais, comida, natureza, lugares)
DRAWGUESS_WORDS: tuple[str, ...] = (
    # Objetos (20)
    "Óculos",
    "Relógio",
    "Guarda-chuva",
    "Bicicleta",
    "Chave",
    "Tesoura",
    "Lâmpada",
    "Cadeira",
    "Escada",
    "Martelo",
    "Violão",
    "Câmera",
    "Chapéu",
    "Sapato",
    "Livro",
    "Coroa",
    "Âncora",
    "Avião",
    "Foguete",
    "Barco",
    # Animais (18)
    "Gato",
    "Cachorro",
    "Peixe",
    "Borboleta",
    "Coruja",
    "Elefante",
    "Girafa",
    "Tartaruga",
    "Pinguim",
    "Coelho",
    "Leão",
    "Cobra",
    "Aranha",
    "Caracol",
    "Baleia",
    "Cavalo",
    "Sapo",
    "Polvo",
    # Comida (16)
    "Maçã",
    "Banana",
    "Pizza",
    "Sorvete",
    "Bolo",
    "Hambúrguer",
    "Melancia",
    "Abacaxi",
    "Cenoura",
    "Morango",
    "Uva",
    "Pão",
    "Queijo",
    "Ovo",
    "Café",
    "Pipoca",
    # Natureza (16)
    "Árvore",
    "Sol",
    "Lua",
    "Estrela",
    "Nuvem",
    "Arco-íris",
    "Flor",
    "Montanha",
    "Vulcão",
    "Cacto",
    "Cogumelo",
    "Folha",
    "Fogo",
    "Onda",
    "Relâmpago",
    "Coração",
    # Lugares e construções (14)
    "Casa",
    "Castelo",
    "Farol",
    "Ponte",
    "Igreja",
    "Pirâmide",
    "Iglu",
    "Tenda",
    "Prédio",
    "Moinho",
    "Ilha",
    "Praia",
    "Estádio",
    "Escola",
)


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _normalize_word(raw: str) -> str:
    cleaned = raw.strip().lower().replace("-", " ")
    decomposed = unicodedata.normalize("NFD", cleaned)
    no_accents = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    alnum_spaces = "".join(ch if ch.isalnum() or ch.isspace() else " " for ch in no_accents)
    return " ".join(alnum_spaces.split())


def _pick_word_choices(used_words: list[str], count: int = 3) -> list[str]:
    used_norm = {_normalize_word(w) for w in used_words}
    pool = [w for w in DRAWGUESS_WORDS if _normalize_word(w) not in used_norm]
    if len(pool) < count:
        pool = list(DRAWGUESS_WORDS)
    return random.sample(pool, k=min(count, len(pool)))


def _sanitize_strokes(raw_strokes: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_strokes, list):
        raise AppError(
            status_code=422,
            code="INVALID_STROKES",
            message="O campo 'strokes' deve ser uma lista de traços.",
        )
    if len(raw_strokes) > MAX_STROKES:
        raise AppError(
            status_code=422,
            code="TOO_MANY_STROKES",
            message=f"Limite máximo de {MAX_STROKES} traços excedido.",
        )

    cleaned: list[dict[str, Any]] = []
    total_points = 0
    for item in raw_strokes:
        if not isinstance(item, dict):
            continue
        raw_color = item.get("color")
        color = (
            raw_color.upper()
            if isinstance(raw_color, str) and _HEX_COLOR_RE.match(raw_color.strip())
            else "#1F1E1C"
        )
        raw_points = item.get("points")
        if not isinstance(raw_points, list) or not raw_points:
            continue
        pts: list[list[float]] = []
        for pt in raw_points[:MAX_POINTS_PER_STROKE]:
            if not isinstance(pt, (list, tuple)) or len(pt) != 2:
                continue
            try:
                x = float(pt[0])
                y = float(pt[1])
            except (TypeError, ValueError):
                continue
            if not (x == x and y == y):  # NaN check
                continue
            x = max(0.0, min(1000.0, round(x, 1)))
            y = max(0.0, min(1000.0, round(y, 1)))
            pts.append([x, y])
        if not pts:
            continue
        total_points += len(pts)
        if total_points > MAX_TOTAL_POINTS:
            raise AppError(
                status_code=422,
                code="CANVAS_TOO_LARGE",
                message="O desenho ultrapassou o limite de pontos permitido.",
            )
        cleaned.append({"color": color, "points": pts})
    return cleaned


def _compute_time_bonus(round_started_at: str | None, round_seconds: int) -> int:
    if not round_started_at or round_seconds <= 0:
        return 0
    try:
        started = datetime.fromisoformat(round_started_at.replace("Z", "+00:00"))
        elapsed = (datetime.now(UTC) - started).total_seconds()
        remaining = max(0.0, float(round_seconds) - max(0.0, elapsed))
        ratio = remaining / float(round_seconds)
        return max(0, min(MAX_TIME_BONUS, round(ratio * MAX_TIME_BONUS)))
    except ValueError:
        return 0


class DrawGuessEngine(GameEngine):
    game_type = "drawguess"
    display_name = "Desenho e Adivinha"
    description = (
        "Um parceiro desenha a palavra secreta enquanto o outro tenta adivinhar em tempo real."
    )

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        raw_rounds = config.get("rounds_total", DEFAULT_ROUNDS_TOTAL)
        try:
            rounds_int = int(raw_rounds)
        except (TypeError, ValueError):
            rounds_int = DEFAULT_ROUNDS_TOTAL
        rounds_total = rounds_int if rounds_int in ALLOWED_ROUNDS else DEFAULT_ROUNDS_TOTAL

        raw_seconds = config.get("round_seconds", DEFAULT_ROUND_SECONDS)
        try:
            round_seconds = max(MIN_ROUND_SECONDS, min(MAX_ROUND_SECONDS, int(raw_seconds)))
        except (TypeError, ValueError):
            round_seconds = DEFAULT_ROUND_SECONDS

        players = {"a": creator_id, "b": opponent_id}
        state: dict[str, Any] = {
            "phase": "lobby",
            "rounds_total": rounds_total,
            "round_seconds": round_seconds,
            "current_round": 1,
            "drawer_id": creator_id,
            "guesser_id": opponent_id,
            "ready": {creator_id: False, opponent_id: False},
            "used_words": [],
            "word_choices": [],
            "secret_word": None,
            "round_started_at": None,
            "round_ended_at": None,
            "round_winner_id": None,
            "round_end_reason": None,
            "round_points": {creator_id: 0, opponent_id: 0},
            "strokes": [],
            "guesses": [],
            "scores": {creator_id: 0, opponent_id: 0},
            "rounds_history": [],
        }

        return InitialGameData(
            players=players,
            state=state,
            history=[],
            turn_user_id=None,
        )

    def _finish_round(
        self,
        st: dict[str, Any],
        player_ids: list[str],
        *,
        winner_id: str | None,
        reason: str,
        points: dict[str, int],
    ) -> None:
        st["round_winner_id"] = winner_id
        st["round_end_reason"] = reason
        st["round_ended_at"] = _utc_now_iso()
        st["round_points"] = {uid: int(points.get(uid, 0)) for uid in player_ids}
        for uid in player_ids:
            st["scores"][uid] = int(st["scores"].get(uid, 0)) + st["round_points"][uid]
        st["rounds_history"].append(
            {
                "round": int(st.get("current_round", 1)),
                "drawer_id": st.get("drawer_id"),
                "guesser_id": st.get("guesser_id"),
                "secret_word": st.get("secret_word"),
                "winner_id": winner_id,
                "reason": reason,
                "points": copy.deepcopy(st["round_points"]),
            }
        )
        st["phase"] = "round_end"

    def validate_and_apply_move(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        player_id: str,
        move_payload: dict[str, Any],
    ) -> MoveResult:
        player_ids = [players["a"], players["b"]]
        if player_id not in player_ids:
            raise AppError(
                status_code=403,
                code="NOT_A_PLAYER",
                message="Você não participa desta partida.",
            )

        st = copy.deepcopy(state)
        hist = list(history)
        phase = str(st.get("phase", "lobby"))
        drawer_id = str(st.get("drawer_id", players["a"]))
        guesser_id = str(st.get("guesser_id", players["b"]))
        action = str(move_payload.get("action", "")).strip().lower()

        if action == "ready":
            if phase != "lobby":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="A partida já começou.",
                )
            st["ready"][player_id] = True
            if all(st["ready"].get(uid) for uid in player_ids):
                choices = _pick_word_choices(st.get("used_words", []), count=3)
                st["word_choices"] = choices
                st["secret_word"] = None
                st["strokes"] = []
                st["guesses"] = []
                st["round_started_at"] = None
                st["round_ended_at"] = None
                st["round_winner_id"] = None
                st["round_end_reason"] = None
                st["round_points"] = {uid: 0 for uid in player_ids}
                st["phase"] = "choosing"
            move_record: dict[str, Any] = {
                "action": "ready",
                "by": player_id,
                "phase": st["phase"],
            }

        elif action == "choose_word":
            if phase != "choosing":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="Não é o momento de escolher a palavra.",
                )
            if player_id != drawer_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas o desenhista pode escolher a palavra.",
                )
            choices = list(st.get("word_choices", []))
            selected: str | None = None
            raw_index = move_payload.get("index", move_payload.get("word_index"))
            raw_word = move_payload.get("word")

            if isinstance(raw_index, int) and not isinstance(raw_index, bool):
                if 0 <= raw_index < len(choices):
                    selected = choices[raw_index]
            elif isinstance(raw_word, str) and raw_word.strip():
                norm_target = _normalize_word(raw_word)
                for candidate in choices:
                    if _normalize_word(candidate) == norm_target:
                        selected = candidate
                        break

            if selected is None:
                raise AppError(
                    status_code=422,
                    code="INVALID_WORD_CHOICE",
                    message="Escolha uma das palavras oferecidas para esta rodada.",
                )

            st["secret_word"] = selected
            st["used_words"] = [*list(st.get("used_words", [])), selected]
            st["word_choices"] = []
            st["round_started_at"] = _utc_now_iso()
            st["round_ended_at"] = None
            st["round_winner_id"] = None
            st["round_end_reason"] = None
            st["round_points"] = {uid: 0 for uid in player_ids}
            st["strokes"] = []
            st["guesses"] = []
            st["phase"] = "drawing"

            # Nunca registrar secret_word no histórico/broadcast público
            move_record = {
                "action": "choose_word",
                "by": player_id,
                "word_length": len(selected),
            }

        elif action == "update_canvas":
            if phase != "drawing":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="O quadro só pode ser editado durante a fase de desenho.",
                )
            if player_id != drawer_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas o desenhista pode desenhar nesta rodada.",
                )
            clean_strokes = _sanitize_strokes(move_payload.get("strokes"))
            st["strokes"] = clean_strokes
            move_record = {
                "action": "update_canvas",
                "by": player_id,
                "stroke_count": len(clean_strokes),
            }

        elif action == "clear_canvas":
            if phase != "drawing":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="O quadro só pode ser limpo durante a fase de desenho.",
                )
            if player_id != drawer_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas o desenhista pode limpar o quadro.",
                )
            st["strokes"] = []
            move_record = {"action": "clear_canvas", "by": player_id}

        elif action == "guess":
            if phase != "drawing":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="Palpites só podem ser enviados durante o desenho.",
                )
            if player_id != guesser_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas o adivinhador pode enviar palpites nesta rodada.",
                )
            raw_text = move_payload.get("text")
            if not isinstance(raw_text, str) or not raw_text.strip():
                raise AppError(
                    status_code=422,
                    code="INVALID_GUESS",
                    message="Digite um palpite válido.",
                )
            cleaned_text = raw_text.strip()[:MAX_GUESS_LENGTH]
            secret = str(st.get("secret_word") or "")
            is_correct = bool(secret) and _normalize_word(cleaned_text) == _normalize_word(secret)

            guess_entry = {
                "text": cleaned_text,
                "by": player_id,
                "correct": is_correct,
                "at": _utc_now_iso(),
            }
            guesses = [*list(st.get("guesses", [])), guess_entry][-MAX_GUESSES_STORED:]
            st["guesses"] = guesses

            if is_correct:
                bonus = _compute_time_bonus(
                    st.get("round_started_at"),
                    int(st.get("round_seconds", DEFAULT_ROUND_SECONDS)),
                )
                self._finish_round(
                    st,
                    player_ids,
                    winner_id=guesser_id,
                    reason="guessed",
                    points={
                        drawer_id: BASE_POINTS_DRAWER,
                        guesser_id: BASE_POINTS_GUESSER + bonus,
                    },
                )
            move_record = {
                "action": "guess",
                "by": player_id,
                "text": cleaned_text,
                "correct": is_correct,
            }

        elif action == "timeout":
            if phase != "drawing":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="Não há cronômetro ativo para encerrar.",
                )
            self._finish_round(
                st,
                player_ids,
                winner_id=None,
                reason="timeout",
                points={uid: 0 for uid in player_ids},
            )
            move_record = {"action": "timeout", "by": player_id, "phase": st["phase"]}

        elif action == "give_up_round":
            if phase != "drawing":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="Não há rodada em andamento para pular.",
                )
            if player_id != drawer_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas o desenhista pode encerrar esta rodada.",
                )
            self._finish_round(
                st,
                player_ids,
                winner_id=None,
                reason="gave_up",
                points={uid: 0 for uid in player_ids},
            )
            move_record = {"action": "give_up_round", "by": player_id, "phase": st["phase"]}

        elif action == "next_round":
            if phase != "round_end":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="A rodada atual ainda não terminou.",
                )
            current_round = int(st.get("current_round", 1))
            rounds_total = int(st.get("rounds_total", DEFAULT_ROUNDS_TOTAL))
            if current_round >= rounds_total:
                st["phase"] = "finished"
            else:
                st["current_round"] = current_round + 1
                st["drawer_id"] = guesser_id
                st["guesser_id"] = drawer_id
                st["word_choices"] = _pick_word_choices(st.get("used_words", []), count=3)
                st["secret_word"] = None
                st["round_started_at"] = None
                st["round_ended_at"] = None
                st["round_winner_id"] = None
                st["round_end_reason"] = None
                st["round_points"] = {uid: 0 for uid in player_ids}
                st["strokes"] = []
                st["guesses"] = []
                st["phase"] = "choosing"
            move_record = {"action": "next_round", "by": player_id, "phase": st["phase"]}

        else:
            raise AppError(
                status_code=422,
                code="INVALID_ACTION",
                message=f"Ação '{action}' inválida para Desenho e Adivinha.",
            )

        hist.append(move_record)
        status, winner_id, reason = self.check_status(state=st, players=players)
        turn_uid: str | None = None
        if status == "active" and st["phase"] == "choosing":
            turn_uid = str(st["drawer_id"])

        return MoveResult(
            move_record=move_record,
            state=st,
            history=hist,
            status=status,
            turn_user_id=turn_uid,
            winner_user_id=winner_id,
            termination_reason=reason,
        )

    def get_public_state(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        phase = str(state.get("phase", "lobby"))
        drawer_id = state.get("drawer_id")
        is_drawer = viewer_user_id is not None and viewer_user_id == drawer_id
        secret = state.get("secret_word")
        word_length = len(secret) if isinstance(secret, str) else 0

        if phase == "choosing":
            visible_choices = list(state.get("word_choices", [])) if is_drawer else []
            visible_secret: str | None = None
        elif phase == "drawing":
            visible_choices = []
            visible_secret = secret if is_drawer and isinstance(secret, str) else None
        elif phase in ("round_end", "finished"):
            visible_choices = []
            visible_secret = secret if isinstance(secret, str) else None
        else:
            visible_choices = []
            visible_secret = None

        return {
            "phase": phase,
            "rounds_total": int(state.get("rounds_total", DEFAULT_ROUNDS_TOTAL)),
            "round_seconds": int(state.get("round_seconds", DEFAULT_ROUND_SECONDS)),
            "current_round": int(state.get("current_round", 1)),
            "drawer_id": drawer_id,
            "guesser_id": state.get("guesser_id"),
            "ready": dict(state.get("ready", {})),
            "word_choices": visible_choices,
            "secret_word": visible_secret,
            "word_length": word_length,
            "round_started_at": state.get("round_started_at"),
            "round_ended_at": state.get("round_ended_at"),
            "round_winner_id": state.get("round_winner_id"),
            "round_end_reason": state.get("round_end_reason"),
            "round_points": dict(state.get("round_points", {})),
            "strokes": list(state.get("strokes", [])),
            "guesses": list(state.get("guesses", [])),
            "scores": dict(state.get("scores", {})),
            "rounds_history": list(state.get("rounds_history", [])),
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        if state.get("phase") != "finished":
            return ("active", None, None)

        a_id = players["a"]
        b_id = players["b"]
        score_a = int(state.get("scores", {}).get(a_id, 0))
        score_b = int(state.get("scores", {}).get(b_id, 0))
        if score_a > score_b:
            return ("finished", a_id, "drawguess_completed")
        if score_b > score_a:
            return ("finished", b_id, "drawguess_completed")
        return ("draw", None, "drawguess_draw")
