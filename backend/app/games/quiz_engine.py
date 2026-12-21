from __future__ import annotations

from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult


def _normalize(text: str) -> str:
    return " ".join(text.strip().lower().split())


class QuizEngine(GameEngine):
    game_type = "quiz"
    display_name = "Quiz"
    description = (
        "Perguntas personalizadas com resposta secreta revelada apenas após o parceiro responder."
    )

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        raw_target = config.get("target_score", 5)
        target_score = int(raw_target) if isinstance(raw_target, int) and raw_target >= 1 else 5

        return InitialGameData(
            players={"p1": creator_id, "p2": opponent_id},
            state={
                "phase": "ask",
                "turn_user_id": creator_id,
                "scores": {creator_id: 0, opponent_id: 0},
                "target_score": target_score,
                "pending_question": None,
                "rounds": [],
            },
            history=[],
            turn_user_id=creator_id,
        )

    def validate_and_apply_move(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        player_id: str,
        move_payload: dict[str, Any],
    ) -> MoveResult:
        if player_id != state["turn_user_id"]:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="Não é a sua vez neste quiz.",
            )

        opponent_id = players["p2"] if player_id == players["p1"] else players["p1"]
        phase = str(state["phase"])
        action = str(move_payload.get("action", phase))

        if phase == "ask":
            if action != "ask":
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Esta rodada aguarda uma nova pergunta ('action': 'ask').",
                )
            question = str(move_payload.get("question", "")).strip()
            correct_answer = str(move_payload.get("correct_answer", "")).strip()
            raw_options = move_payload.get("options") or []
            if not question or not correct_answer:
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Informe 'question' e 'correct_answer'.",
                )
            options = [str(o).strip() for o in raw_options if str(o).strip()]
            if options and not (2 <= len(options) <= 4):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Quando usar alternativas, informe entre 2 e 4 opções.",
                )

            pending = {
                "asked_by": player_id,
                "question": question,
                "options": options,
                "correct_answer": correct_answer,
            }
            new_state = {
                **state,
                "phase": "answer",
                "turn_user_id": opponent_id,
                "pending_question": pending,
            }
            move_rec = {"action": "ask", "question": question, "options": options}
            return MoveResult(
                move_record=move_rec,
                state=new_state,
                history=[*history, move_rec],
                status="active",
                turn_user_id=opponent_id,
                winner_user_id=None,
                termination_reason=None,
            )

        # phase == "answer"
        if action != "answer":
            raise AppError(
                status_code=400,
                code="ILLEGAL_MOVE",
                message="Esta rodada aguarda uma resposta ('action': 'answer').",
            )
        answer = str(move_payload.get("answer", "")).strip()
        if not answer:
            raise AppError(
                status_code=400,
                code="INVALID_MOVE_PAYLOAD",
                message="Informe sua resposta em 'answer'.",
            )

        pending = state["pending_question"]
        assert isinstance(pending, dict)
        is_correct = _normalize(answer) == _normalize(str(pending["correct_answer"]))
        scores = dict(state["scores"])
        if is_correct:
            scores[player_id] = int(scores.get(player_id, 0)) + 1

        round_entry = {
            "asked_by": pending["asked_by"],
            "answered_by": player_id,
            "question": pending["question"],
            "options": pending["options"],
            "answer": answer,
            "correct_answer": pending["correct_answer"],
            "is_correct": is_correct,
        }
        rounds = [*state["rounds"], round_entry]
        new_state = {
            **state,
            "phase": "ask",
            "turn_user_id": player_id,  # Quem respondeu agora faz a próxima pergunta
            "scores": scores,
            "pending_question": None,
            "rounds": rounds,
        }
        status, winner_id, reason = self.check_status(state=new_state, players=players)
        next_turn = player_id if status == "active" else None
        if status != "active":
            new_state["turn_user_id"] = None

        move_rec = {
            "action": "answer",
            "answer": answer,
            "is_correct": is_correct,
            "correct_answer": pending["correct_answer"],
        }
        return MoveResult(
            move_record=move_rec,
            state=new_state,
            history=[*history, move_rec],
            status=status,
            turn_user_id=next_turn,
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
        # Nunca expõe correct_answer enquanto a pergunta estiver pendente!
        pending = state.get("pending_question")
        safe_pending = None
        if isinstance(pending, dict):
            safe_pending = {
                "asked_by": pending["asked_by"],
                "question": pending["question"],
                "options": pending.get("options", []),
            }
        return {
            "phase": state["phase"],
            "scores": state["scores"],
            "target_score": state["target_score"],
            "pending_question": safe_pending,
            "rounds": state.get("rounds", []),
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        target = int(state.get("target_score", 5))
        for uid, score in state["scores"].items():
            if int(score) >= target:
                return "finished", uid, "target_score_reached"
        return "active", None, None
