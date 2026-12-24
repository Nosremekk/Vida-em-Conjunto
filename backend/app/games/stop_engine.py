from __future__ import annotations

import copy
import random
import unicodedata
from datetime import UTC, datetime
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

DEFAULT_CATEGORIES: list[str] = [
    "Nome",
    "Cidade / País",
    "Animal",
    "Objeto",
    "Comida",
    "Filme / Série",
]

# Letras clássicas de Stop em português (sem K, W, X, Y, Z)
STOP_LETTERS: list[str] = [
    "A", "B", "C", "D", "E", "F", "G", "H", "I", "J",
    "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V",
]


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def _normalize_text(text: str) -> str:
    stripped = text.strip()
    if not stripped:
        return ""
    decomposed = unicodedata.normalize("NFD", stripped)
    no_accents = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return " ".join(no_accents.upper().split())


def _is_auto_valid(answer: str, letter: str) -> bool:
    norm = _normalize_text(answer)
    if not norm:
        return False
    return norm.startswith(letter.upper())


def _compute_round_points(
    categories: list[str],
    player_ids: list[str],
    answers: dict[str, dict[str, str]],
    valid_map: dict[str, dict[str, bool]],
) -> tuple[dict[str, int], dict[str, dict[str, int]]]:
    totals: dict[str, int] = {uid: 0 for uid in player_ids}
    per_cat: dict[str, dict[str, int]] = {uid: {} for uid in player_ids}

    for cat in categories:
        valid_norms: dict[str, str] = {}
        for uid in player_ids:
            raw = answers.get(uid, {}).get(cat, "")
            is_v = bool(valid_map.get(uid, {}).get(cat, False))
            norm = _normalize_text(raw)
            if is_v and norm:
                valid_norms[uid] = norm

        for uid in player_ids:
            if uid not in valid_norms:
                pts = 0
            else:
                my_norm = valid_norms[uid]
                repeated = any(
                    other_uid != uid and other_norm == my_norm
                    for other_uid, other_norm in valid_norms.items()
                )
                pts = 5 if repeated else 10
            per_cat[uid][cat] = pts
            totals[uid] += pts

    return totals, per_cat


class StopEngine(GameEngine):
    game_type = "stop"
    display_name = "Stop"
    description = "Adedonha síncrona em tempo real com categorias customizáveis e conferência."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        raw_cats = config.get("categories")
        categories: list[str] = []
        if isinstance(raw_cats, list):
            seen: set[str] = set()
            for item in raw_cats:
                if not isinstance(item, str):
                    continue
                cleaned = item.strip()[:40]
                key = cleaned.lower()
                if cleaned and key not in seen:
                    seen.add(key)
                    categories.append(cleaned)
        if not categories:
            categories = list(DEFAULT_CATEGORIES)

        if len(categories) < 2 or len(categories) > 12:
            raise AppError(
                status_code=422,
                code="INVALID_STOP_CATEGORIES",
                message="Escolha entre 2 e 12 categorias para o Stop.",
            )

        raw_rounds = config.get("rounds_total", 3)
        try:
            rounds_total = max(1, min(10, int(raw_rounds)))
        except (TypeError, ValueError):
            rounds_total = 3

        raw_seconds = config.get("round_seconds", 90)
        try:
            round_seconds = max(30, min(300, int(raw_seconds)))
        except (TypeError, ValueError):
            round_seconds = 90

        players = {"a": creator_id, "b": opponent_id}
        state: dict[str, Any] = {
            "phase": "lobby",
            "categories": categories,
            "rounds_total": rounds_total,
            "round_seconds": round_seconds,
            "current_round": 1,
            "used_letters": [],
            "current_letter": None,
            "round_started_at": None,
            "stopped_by": None,
            "stopped_at": None,
            "ready": {creator_id: False, opponent_id: False},
            "answers": {creator_id: {}, opponent_id: {}},
            "submitted": {creator_id: False, opponent_id: False},
            "valid": {creator_id: {}, opponent_id: {}},
            "round_points": {creator_id: 0, opponent_id: 0},
            "round_category_points": {creator_id: {}, opponent_id: {}},
            "confirmed_round": {creator_id: False, opponent_id: False},
            "scores": {creator_id: 0, opponent_id: 0},
            "rounds_history": [],
        }

        return InitialGameData(
            players=players,
            state=state,
            history=[],
            turn_user_id=None,
        )

    def _enter_review(self, st: dict[str, Any], player_ids: list[str]) -> None:
        categories: list[str] = st["categories"]
        letter: str = st["current_letter"] or "A"
        valid_map: dict[str, dict[str, bool]] = {}
        for uid in player_ids:
            u_ans = st["answers"].get(uid, {})
            valid_map[uid] = {
                cat: _is_auto_valid(str(u_ans.get(cat, "")), letter)
                for cat in categories
            }
        totals, per_cat = _compute_round_points(categories, player_ids, st["answers"], valid_map)
        st["valid"] = valid_map
        st["round_points"] = totals
        st["round_category_points"] = per_cat
        st["confirmed_round"] = {uid: False for uid in player_ids}
        st["phase"] = "review"

    def _clean_answers(self, raw_answers: Any, categories: list[str]) -> dict[str, str]:
        cleaned: dict[str, str] = {}
        if not isinstance(raw_answers, dict):
            return {cat: "" for cat in categories}
        for cat in categories:
            val = raw_answers.get(cat, "")
            cleaned[cat] = str(val).strip()[:60] if val is not None else ""
        return cleaned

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
        phase = st.get("phase", "lobby")
        action = str(move_payload.get("action", "")).strip().lower()
        categories: list[str] = st["categories"]

        if action == "ready":
            if phase != "lobby":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="A rodada já começou.",
                )
            st["ready"][player_id] = True
            if all(st["ready"].get(uid) for uid in player_ids):
                used = set(st.get("used_letters", []))
                pool = [ch for ch in STOP_LETTERS if ch not in used] or list(STOP_LETTERS)
                forced_letter = move_payload.get("letter")
                if (
                    isinstance(forced_letter, str)
                    and forced_letter.strip().upper() in STOP_LETTERS
                ):
                    letter = forced_letter.strip().upper()
                else:
                    letter = random.choice(pool)
                st["current_letter"] = letter
                st["used_letters"].append(letter)
                st["round_started_at"] = _utc_now_iso()
                st["stopped_by"] = None
                st["stopped_at"] = None
                st["answers"] = {uid: {} for uid in player_ids}
                st["submitted"] = {uid: False for uid in player_ids}
                st["valid"] = {uid: {} for uid in player_ids}
                st["round_points"] = {uid: 0 for uid in player_ids}
                st["round_category_points"] = {uid: {} for uid in player_ids}
                st["confirmed_round"] = {uid: False for uid in player_ids}
                st["phase"] = "playing"
            move_record = {"action": "ready", "by": player_id, "phase": st["phase"]}

        elif action in ("stop", "timeout"):
            if phase not in ("playing", "collecting"):
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="Não há rodada em andamento para encerrar.",
                )
            if not st["submitted"].get(player_id):
                st["answers"][player_id] = self._clean_answers(
                    move_payload.get("answers"), categories
                )
                st["submitted"][player_id] = True
            if st["stopped_by"] is None:
                st["stopped_by"] = player_id if action == "stop" else "timeout"
                st["stopped_at"] = _utc_now_iso()

            if all(st["submitted"].get(uid) for uid in player_ids):
                self._enter_review(st, player_ids)
            else:
                st["phase"] = "collecting"
            move_record = {"action": action, "by": player_id, "phase": st["phase"]}

        elif action == "submit":
            if phase not in ("playing", "collecting"):
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="Respostas não podem ser enviadas nesta etapa.",
                )
            st["answers"][player_id] = self._clean_answers(
                move_payload.get("answers"), categories
            )
            st["submitted"][player_id] = True
            if phase == "collecting" and all(st["submitted"].get(uid) for uid in player_ids):
                self._enter_review(st, player_ids)
            move_record = {"action": "submit", "by": player_id, "phase": st["phase"]}

        elif action == "force_review":
            if phase != "collecting":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="A partida não está aguardando respostas.",
                )
            for uid in player_ids:
                if not st["submitted"].get(uid):
                    st["answers"][uid] = {cat: "" for cat in categories}
                    st["submitted"][uid] = True
            self._enter_review(st, player_ids)
            move_record = {"action": "force_review", "by": player_id, "phase": st["phase"]}

        elif action == "toggle_valid":
            if phase != "review":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="A conferência só pode ser alterada durante a revisão.",
                )
            target_uid = str(move_payload.get("target_user_id", ""))
            category = str(move_payload.get("category", ""))
            if target_uid not in player_ids or category not in categories:
                raise AppError(
                    status_code=422,
                    code="INVALID_REVIEW_TARGET",
                    message="Jogador ou categoria inválidos para conferência.",
                )
            curr = bool(st["valid"].get(target_uid, {}).get(category, False))
            st["valid"][target_uid][category] = not curr
            totals, per_cat = _compute_round_points(
                categories, player_ids, st["answers"], st["valid"]
            )
            st["round_points"] = totals
            st["round_category_points"] = per_cat
            # Resetar confirmação se alguém alterou uma validação
            st["confirmed_round"] = {uid: False for uid in player_ids}
            move_record = {
                "action": "toggle_valid",
                "by": player_id,
                "target_user_id": target_uid,
                "category": category,
                "valid": not curr,
            }

        elif action == "confirm_round":
            if phase != "review":
                raise AppError(
                    status_code=400,
                    code="INVALID_PHASE",
                    message="A rodada não está em fase de conferência.",
                )
            st["confirmed_round"][player_id] = True
            if all(st["confirmed_round"].get(uid) for uid in player_ids):
                for uid in player_ids:
                    st["scores"][uid] = int(st["scores"].get(uid, 0)) + int(
                        st["round_points"].get(uid, 0)
                    )
                st["rounds_history"].append(
                    {
                        "round": st["current_round"],
                        "letter": st["current_letter"],
                        "points": copy.deepcopy(st["round_points"]),
                        "answers": copy.deepcopy(st["answers"]),
                    }
                )
                if st["current_round"] >= st["rounds_total"]:
                    st["phase"] = "finished"
                else:
                    st["current_round"] += 1
                    st["phase"] = "lobby"
                    st["ready"] = {uid: False for uid in player_ids}
                    st["current_letter"] = None
                    st["round_started_at"] = None
                    st["stopped_by"] = None
                    st["stopped_at"] = None
            move_record = {
                "action": "confirm_round",
                "by": player_id,
                "phase": st["phase"],
            }

        else:
            raise AppError(
                status_code=422,
                code="INVALID_ACTION",
                message=f"Ação '{action}' inválida para o jogo Stop.",
            )

        hist.append(move_record)
        status, winner_id, reason = self.check_status(state=st, players=players)
        return MoveResult(
            move_record=move_record,
            state=st,
            history=hist,
            status=status,
            turn_user_id=None,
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
        phase = state.get("phase", "lobby")
        player_ids = [players["a"], players["b"]]
        opponent_id = next((uid for uid in player_ids if uid != viewer_user_id), None)

        public: dict[str, Any] = {
            "phase": phase,
            "categories": state.get("categories", []),
            "rounds_total": state.get("rounds_total", 3),
            "round_seconds": state.get("round_seconds", 90),
            "current_round": state.get("current_round", 1),
            "current_letter": state.get("current_letter"),
            "round_started_at": state.get("round_started_at"),
            "stopped_by": state.get("stopped_by"),
            "stopped_at": state.get("stopped_at"),
            "ready": state.get("ready", {}),
            "submitted": state.get("submitted", {}),
            "scores": state.get("scores", {}),
            "rounds_history": state.get("rounds_history", []),
        }

        if phase in ("review", "finished"):
            public["answers"] = state.get("answers", {})
            public["valid"] = state.get("valid", {})
            public["round_points"] = state.get("round_points", {})
            public["round_category_points"] = state.get("round_category_points", {})
            public["confirmed_round"] = state.get("confirmed_round", {})
        else:
            # Durante playing/collecting, nunca vazar respostas do adversário
            public["my_answers"] = (
                state.get("answers", {}).get(viewer_user_id, {})
                if viewer_user_id
                else {}
            )
            public["opponent_submitted"] = bool(
                state.get("submitted", {}).get(opponent_id, False)
                if opponent_id
                else False
            )

        return public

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
            return ("finished", a_id, "stop_completed")
        if score_b > score_a:
            return ("finished", b_id, "stop_completed")
        return ("draw", None, "stop_draw")
