from __future__ import annotations

import unicodedata
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

MAX_WRONG = 6


def _normalize_letters(raw: str) -> str:
    decomposed = unicodedata.normalize("NFKD", raw.strip())
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return "".join(ch for ch in stripped.upper() if "A" <= ch <= "Z")


class HangmanEngine(GameEngine):
    game_type = "hangman"
    display_name = "Forca"
    description = "Um parceiro escolhe a palavra e a dica; o outro tenta descobrir em até 6 erros."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        return InitialGameData(
            players={"setter": creator_id, "guesser": opponent_id},
            state={
                "phase": "setup",
                "secret_word": None,
                "hint": None,
                "guessed_letters": [],
                "wrong_letters": [],
                "wrong_words": [],
                "wrong_count": 0,
                "max_wrong": MAX_WRONG,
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
        if player_id not in players.values():
            raise AppError(
                status_code=403,
                code="NOT_A_PLAYER",
                message="Você não participa desta partida.",
            )

        setter = players["setter"]
        guesser = players["guesser"]
        phase = str(state.get("phase", "setup"))
        action = str(
            move_payload.get("action", "set_word" if phase == "setup" else "guess_letter")
        ).lower()

        if phase == "setup":
            if player_id != setter:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Aguardando o criador definir a palavra.",
                )
            if action != "set_word":
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Defina a palavra primeiro ('action': 'set_word').",
                )
            raw_word = move_payload.get("word")
            if not isinstance(raw_word, str):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Informe a palavra em 'word'.",
                )
            word = _normalize_letters(raw_word)
            if not (3 <= len(word) <= 20):
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="A palavra deve ter entre 3 e 20 letras (A–Z).",
                )
            raw_hint = move_payload.get("hint")
            hint = raw_hint.strip()[:80] if isinstance(raw_hint, str) and raw_hint.strip() else None

            new_state = {
                **state,
                "phase": "playing",
                "secret_word": word,
                "hint": hint,
            }
            move_rec: dict[str, Any] = {
                "action": "set_word",
                "length": len(word),
                "has_hint": hint is not None,
                "by": player_id,
            }
            return MoveResult(
                move_record=move_rec,
                state=new_state,
                history=[*history, move_rec],
                status="active",
                turn_user_id=guesser,
                winner_user_id=None,
                termination_reason=None,
            )

        # phase == "playing"
        if player_id != guesser:
            raise AppError(
                status_code=403,
                code="NOT_YOUR_TURN",
                message="É a vez do outro parceiro adivinhar a palavra.",
            )

        secret = str(state["secret_word"])
        guessed_letters = list(state.get("guessed_letters", []))
        wrong_letters = list(state.get("wrong_letters", []))
        wrong_words = list(state.get("wrong_words", []))
        wrong_count = int(state.get("wrong_count", 0))
        max_wrong = int(state.get("max_wrong", MAX_WRONG))

        if action == "guess_word":
            raw_guess = move_payload.get("word")
            if not isinstance(raw_guess, str):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Informe a palavra em 'word'.",
                )
            guess = _normalize_letters(raw_guess)
            if not guess:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Informe apenas letras válidas.",
                )
            if guess == secret:
                for ch in secret:
                    if ch not in guessed_letters:
                        guessed_letters.append(ch)
                hit = True
            else:
                wrong_count += 1
                wrong_words.append(guess)
                hit = False
            move_rec = {"action": "guess_word", "word": guess, "hit": hit, "by": player_id}
        else:
            raw_letter = move_payload.get("letter")
            if not isinstance(raw_letter, str):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE_PAYLOAD",
                    message="Informe uma letra em 'letter'.",
                )
            letter = _normalize_letters(raw_letter)
            if len(letter) != 1:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Informe exatamente 1 letra (A–Z).",
                )
            if letter in guessed_letters or letter in wrong_letters:
                raise AppError(
                    status_code=400,
                    code="ILLEGAL_MOVE",
                    message="Esta letra já foi tentada.",
                )
            if letter in secret:
                guessed_letters.append(letter)
                hit = True
            else:
                wrong_letters.append(letter)
                wrong_count += 1
                hit = False
            move_rec = {"action": "guess_letter", "letter": letter, "hit": hit, "by": player_id}

        new_state = {
            **state,
            "guessed_letters": guessed_letters,
            "wrong_letters": wrong_letters,
            "wrong_words": wrong_words,
            "wrong_count": wrong_count,
            "max_wrong": max_wrong,
        }

        status, winner_id, reason = self.check_status(state=new_state, players=players)
        return MoveResult(
            move_record=move_rec,
            state=new_state,
            history=[*history, move_rec],
            status=status,
            turn_user_id=guesser if status == "active" else None,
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
        status, _, _ = self.check_status(state=state, players=players)
        secret = state.get("secret_word")
        guessed = set(state.get("guessed_letters", []))
        setter = players.get("setter")

        masked_word: list[str | None] = []
        if isinstance(secret, str):
            masked_word = [ch if (ch in guessed or status != "active") else None for ch in secret]

        can_see_secret = status != "active" or (
            viewer_user_id is not None and viewer_user_id == setter
        )
        return {
            "phase": state.get("phase", "setup"),
            "word_length": len(secret) if isinstance(secret, str) else 0,
            "masked_word": masked_word,
            "hint": state.get("hint"),
            "guessed_letters": list(state.get("guessed_letters", [])),
            "wrong_letters": list(state.get("wrong_letters", [])),
            "wrong_words": list(state.get("wrong_words", [])),
            "wrong_count": int(state.get("wrong_count", 0)),
            "max_wrong": int(state.get("max_wrong", MAX_WRONG)),
            "revealed_word": secret if can_see_secret else None,
            "players": players,
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        if state.get("phase") != "playing":
            return "active", None, None
        secret = str(state.get("secret_word") or "")
        guessed = set(state.get("guessed_letters", []))
        wrong_count = int(state.get("wrong_count", 0))
        max_wrong = int(state.get("max_wrong", MAX_WRONG))

        if secret and all(ch in guessed for ch in secret):
            return "finished", players["guesser"], "hangman_solved"
        if wrong_count >= max_wrong:
            return "finished", players["setter"], "hangman_failed"
        return "active", None, None
