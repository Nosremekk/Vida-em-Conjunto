"""Motor de jogo Adivinhe o Lugar (Google Maps) — rodadas revezadas com perguntas e 3 chutes."""

from __future__ import annotations

import random
import unicodedata
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

# Sugestões aleatórias caso quem escolhe queira inspiração rápida.
RANDOM_PLACES: list[dict[str, Any]] = [
    {"name": "Jardim Botânico de Singapura", "lat": 1.3138, "lng": 103.8159},
    {"name": "Cristo Redentor, Rio de Janeiro", "lat": -22.9519, "lng": -43.2105},
    {"name": "Cataratas do Iguaçu, Paraná", "lat": -25.6953, "lng": -54.4367},
    {"name": "Lençóis Maranhenses, Maranhão", "lat": -2.4859, "lng": -43.1284},
    {"name": "Pelourinho, Salvador", "lat": -12.9718, "lng": -38.5085},
    {"name": "Baía do Sancho, Fernando de Noronha", "lat": -3.8547, "lng": -32.4437},
    {"name": "Machu Picchu, Peru", "lat": -13.1631, "lng": -72.5450},
    {"name": "Valle de la Luna, Atacama", "lat": -22.9228, "lng": -68.2932},
    {"name": "Torre Eiffel, Paris", "lat": 48.8584, "lng": 2.2945},
    {"name": "Coliseu, Roma", "lat": 41.8902, "lng": 12.4922},
    {"name": "Praça de São Marcos, Veneza", "lat": 45.4342, "lng": 12.3388},
    {"name": "Torre de Belém, Lisboa", "lat": 38.6916, "lng": -9.2160},
    {"name": "Sagrada Família, Barcelona", "lat": 41.4036, "lng": 2.1744},
    {"name": "Big Ben, Londres", "lat": 51.5007, "lng": -0.1246},
    {"name": "Oia, Santorini", "lat": 36.4618, "lng": 25.3753},
    {"name": "Acrópole de Atenas, Grécia", "lat": 37.9715, "lng": 23.7257},
    {"name": "Ponte Carlos, Praga", "lat": 50.0865, "lng": 14.4114},
    {"name": "Hallgrímskirkja, Reykjavík", "lat": 64.1417, "lng": -21.9266},
    {"name": "Hagia Sophia, Istambul", "lat": 41.0086, "lng": 28.9802},
    {"name": "Central Park, Nova York", "lat": 40.7829, "lng": -73.9654},
    {"name": "Ponte Golden Gate, São Francisco", "lat": 37.8199, "lng": -122.4783},
    {"name": "Grand Canyon, Arizona", "lat": 36.1069, "lng": -112.1129},
    {"name": "Chichén Itzá, México", "lat": 20.6843, "lng": -88.5678},
    {"name": "Lago Louise, Canadá", "lat": 51.4167, "lng": -116.2167},
    {"name": "Cruzamento de Shibuya, Tóquio", "lat": 35.6595, "lng": 139.7004},
    {"name": "Templo Kiyomizu-dera, Quioto", "lat": 34.9949, "lng": 135.7850},
    {"name": "Taj Mahal, Índia", "lat": 27.1751, "lng": 78.0421},
    {"name": "Burj Khalifa, Dubai", "lat": 25.1972, "lng": 55.2744},
    {"name": "Pirâmides de Gizé, Egito", "lat": 29.9792, "lng": 31.1342},
    {"name": "Table Mountain, Cidade do Cabo", "lat": -33.9628, "lng": 18.4098},
    {"name": "Opera House, Sydney", "lat": -33.8568, "lng": 151.2153},
    {"name": "Monte Fitz Roy, Patagônia", "lat": -49.2712, "lng": -73.0432},
]

MAX_GUESSES_PER_ROUND = 3


def _normalize_text(text: str) -> str:
    nfkd = unicodedata.normalize("NFD", text.strip().lower())
    cleaned = "".join(ch for ch in nfkd if unicodedata.category(ch) != "Mn")
    return " ".join(cleaned.split())


def get_random_place() -> dict[str, Any]:
    return dict(random.choice(RANDOM_PLACES))


class GeoGuessEngine(GameEngine):
    """Jogo de adivinhar lugares no mapa: um escolhe, outro pergunta e tem 3 chutes, revezando."""

    game_type = "geoguess"
    display_name = "Adivinhe o Lugar"
    description = "Um escolhe um lugar no mapa; o outro faz perguntas e tem 3 chutes."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        cfg = config or {}
        raw_rounds = cfg.get("rounds", 4)
        try:
            rounds_total = max(2, min(10, int(raw_rounds)))
        except (TypeError, ValueError):
            rounds_total = 4

        players = {"player_a": creator_id, "player_b": opponent_id}
        state = {
            "mode": "alternating",
            "rounds_total": rounds_total,
            "current_round": 1,
            "phase": "picking",  # picking | playing | round_result | finished
            "partner_a_id": creator_id,
            "partner_b_id": opponent_id,
            "setter_id": creator_id,
            "guesser_id": opponent_id,
            "max_guesses": MAX_GUESSES_PER_ROUND,
            "scores": {creator_id: 0, opponent_id: 0},
            "current": {
                "round_number": 1,
                "setter_id": creator_id,
                "guesser_id": opponent_id,
                "place": None,
                "questions": [],
                "guesses": [],
                "won": None,  # bool | None
            },
            "history": [],
        }
        return InitialGameData(
            players=players,
            state=state,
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
        if not isinstance(state.get("current"), dict):
            raise AppError(
                status_code=409,
                code="GAME_ALREADY_FINISHED",
                message="Esta partida antiga não aceita mais lances. Inicie uma nova partida.",
            )

        partner_a_id = str(state["partner_a_id"])
        partner_b_id = str(state["partner_b_id"])
        if player_id not in (partner_a_id, partner_b_id):
            raise AppError(
                status_code=403,
                code="NOT_A_PLAYER",
                message="Jogador não pertence a esta partida.",
            )

        phase = str(state.get("phase", "picking"))
        if phase == "finished":
            raise AppError(
                status_code=409,
                code="GAME_ALREADY_FINISHED",
                message="A partida já foi encerrada.",
            )

        action = str(move_payload.get("action") or "").strip().lower()
        setter_id = str(state["setter_id"])
        guesser_id = str(state["guesser_id"])
        new_state = self._clone(state)
        cur = new_state["current"]
        new_history = list(history)

        if action == "pick_place":
            if phase != "picking":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="O lugar desta rodada já foi escolhido.",
                )
            if player_id != setter_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas quem escolhe o lugar pode definir o destino desta rodada.",
                )
            name = str(move_payload.get("name") or "").strip()
            if len(name) < 2 or len(name) > 160:
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Informe o nome do lugar (entre 2 e 160 caracteres).",
                )
            lat = move_payload.get("lat")
            lng = move_payload.get("lng")
            parsed_lat: float | None = None
            parsed_lng: float | None = None
            if lat is not None and lng is not None:
                try:
                    parsed_lat = round(float(lat), 5)
                    parsed_lng = round(float(lng), 5)
                except (TypeError, ValueError) as exc:
                    raise AppError(
                        status_code=422,
                        code="INVALID_MOVE",
                        message="Coordenadas inválidas.",
                    ) from exc
                if not (-90.0 <= parsed_lat <= 90.0) or not (-180.0 <= parsed_lng <= 180.0):
                    raise AppError(
                        status_code=422,
                        code="INVALID_MOVE",
                        message="Coordenadas fora dos limites do mapa.",
                    )
            note = str(move_payload.get("note") or "").strip()[:160] or None

            cur["place"] = {
                "name": name,
                "lat": parsed_lat,
                "lng": parsed_lng,
                "note": note,
            }
            new_state["phase"] = "playing"
            record = {"action": "pick_place", "round": cur["round_number"], "by": player_id}
            new_history.append(record)
            return self._finish_move(new_state, new_history, players, record)

        if action == "ask":
            if phase != "playing":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Só é possível perguntar durante a rodada.",
                )
            if player_id != guesser_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas quem está adivinhando pode fazer perguntas.",
                )
            question = str(move_payload.get("question") or "").strip()
            if len(question) < 2 or len(question) > 240:
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Escreva uma pergunta entre 2 e 240 caracteres.",
                )
            cur["questions"].append({"q": question, "answer": None, "note": None})
            record = {
                "action": "ask",
                "round": cur["round_number"],
                "by": player_id,
                "question": question,
            }
            new_history.append(record)
            return self._finish_move(new_state, new_history, players, record)

        if action == "answer":
            if phase != "playing":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="A rodada não está aberta para respostas.",
                )
            if player_id != setter_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas quem escolheu o lugar pode responder às perguntas.",
                )
            try:
                q_idx = int(move_payload["question_index"])
            except (KeyError, TypeError, ValueError) as exc:
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Informe question_index válido.",
                ) from exc
            if q_idx < 0 or q_idx >= len(cur["questions"]):
                raise AppError(
                    status_code=404,
                    code="NOT_FOUND",
                    message="Pergunta não encontrada.",
                )
            answer = str(move_payload.get("answer") or "").strip().lower()
            if answer not in ("sim", "nao"):
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Responda apenas com 'sim' ou 'nao'.",
                )
            cur["questions"][q_idx]["answer"] = answer
            cur["questions"][q_idx]["note"] = None
            record = {
                "action": "answer",
                "round": cur["round_number"],
                "by": player_id,
                "question_index": q_idx,
                "answer": answer,
            }
            new_history.append(record)
            return self._finish_move(new_state, new_history, players, record)

        if action == "guess":
            if phase != "playing":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="A rodada não está aberta para chutes.",
                )
            if player_id != guesser_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas quem está adivinhando pode chutar.",
                )
            max_guesses = int(new_state.get("max_guesses", MAX_GUESSES_PER_ROUND))
            if len(cur["guesses"]) >= max_guesses:
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Todos os chutes desta rodada já foram usados.",
                )
            if any(g["status"] == "pending" for g in cur["guesses"]):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Aguarde a confirmação do chute anterior antes de chutar novamente.",
                )
            guess_text = str(move_payload.get("guess") or "").strip()
            if len(guess_text) < 2 or len(guess_text) > 160:
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Informe um chute entre 2 e 160 caracteres.",
                )

            secret_name = str(cur["place"]["name"]) if cur.get("place") else ""
            exact_match = _normalize_text(guess_text) == _normalize_text(secret_name)
            if exact_match:
                cur["guesses"].append({"text": guess_text, "status": "correct"})
                cur["won"] = True
                new_state["scores"][guesser_id] = int(new_state["scores"].get(guesser_id, 0)) + 1
                new_state["phase"] = "round_result"
            else:
                cur["guesses"].append({"text": guess_text, "status": "pending"})

            record = {
                "action": "guess",
                "round": cur["round_number"],
                "by": player_id,
                "guess": guess_text,
            }
            new_history.append(record)
            return self._finish_move(new_state, new_history, players, record)

        if action == "judge_guess":
            if phase != "playing":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Não há chute pendente para avaliar.",
                )
            if player_id != setter_id:
                raise AppError(
                    status_code=403,
                    code="NOT_YOUR_TURN",
                    message="Apenas quem escolheu o lugar pode confirmar ou recusar o chute.",
                )
            try:
                g_idx = int(move_payload["guess_index"])
            except (KeyError, TypeError, ValueError) as exc:
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Informe guess_index válido.",
                ) from exc
            if g_idx < 0 or g_idx >= len(cur["guesses"]):
                raise AppError(
                    status_code=404,
                    code="NOT_FOUND",
                    message="Chute não encontrado.",
                )
            if cur["guesses"][g_idx]["status"] != "pending":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Este chute já foi avaliado.",
                )
            correct = bool(move_payload.get("correct"))
            if correct:
                cur["guesses"][g_idx]["status"] = "correct"
                cur["won"] = True
                new_state["scores"][guesser_id] = int(new_state["scores"].get(guesser_id, 0)) + 1
                new_state["phase"] = "round_result"
            else:
                cur["guesses"][g_idx]["status"] = "wrong"
                max_guesses = int(new_state.get("max_guesses", MAX_GUESSES_PER_ROUND))
                if len(cur["guesses"]) >= max_guesses:
                    cur["won"] = False
                    new_state["phase"] = "round_result"

            record = {
                "action": "judge_guess",
                "round": cur["round_number"],
                "by": player_id,
                "guess_index": g_idx,
                "correct": correct,
            }
            new_history.append(record)
            return self._finish_move(new_state, new_history, players, record)

        if action == "next_round":
            if phase != "round_result":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="A rodada atual ainda não terminou.",
                )
            new_state["history"].append(
                {
                    "round_number": cur["round_number"],
                    "setter_id": cur["setter_id"],
                    "guesser_id": cur["guesser_id"],
                    "place": dict(cur["place"]) if cur.get("place") else None,
                    "won": cur["won"],
                    "guesses_used": len(cur["guesses"]),
                    "questions_count": len(cur["questions"]),
                }
            )
            if int(new_state["current_round"]) < int(new_state["rounds_total"]):
                next_round_num = int(new_state["current_round"]) + 1
                # Revezamento: quem adivinhou agora escolhe!
                new_setter = guesser_id
                new_guesser = setter_id
                new_state["current_round"] = next_round_num
                new_state["setter_id"] = new_setter
                new_state["guesser_id"] = new_guesser
                new_state["phase"] = "picking"
                new_state["current"] = {
                    "round_number": next_round_num,
                    "setter_id": new_setter,
                    "guesser_id": new_guesser,
                    "place": None,
                    "questions": [],
                    "guesses": [],
                    "won": None,
                }
            else:
                new_state["phase"] = "finished"

            record = {
                "action": "next_round",
                "round": int(new_state["current_round"]),
                "by": player_id,
            }
            new_history.append(record)
            return self._finish_move(new_state, new_history, players, record)

        raise AppError(
            status_code=422,
            code="INVALID_MOVE",
            message="Ação inválida. Use pick_place, ask, answer, guess, judge_guess ou next_round.",
        )

    def _finish_move(
        self,
        new_state: dict[str, Any],
        new_history: list[Any],
        players: dict[str, Any],
        record: dict[str, Any],
    ) -> MoveResult:
        game_status, winner, reason = self.check_status(state=new_state, players=players)
        turn_user_id = self._compute_turn_user_id(new_state)
        return MoveResult(
            move_record=record,
            state=new_state,
            history=new_history,
            status=game_status,
            turn_user_id=turn_user_id,
            winner_user_id=winner,
            termination_reason=reason,
        )

    @staticmethod
    def _compute_turn_user_id(state: dict[str, Any]) -> str | None:
        phase = state.get("phase")
        if phase == "finished":
            return None
        if phase == "picking":
            return str(state["setter_id"])
        if phase == "round_result":
            return None
        cur = state["current"]
        # Se há chute pendente ou pergunta sem resposta, é a vez de quem escolheu o lugar
        if any(g["status"] == "pending" for g in cur.get("guesses", [])):
            return str(state["setter_id"])
        if any(q.get("answer") is None for q in cur.get("questions", [])):
            return str(state["setter_id"])
        return str(state["guesser_id"])

    def get_public_state(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        del history
        partner_a_id = str(state.get("partner_a_id") or players.get("player_a") or "")
        partner_b_id = str(state.get("partner_b_id") or players.get("player_b") or "")
        setter_id = str(state.get("setter_id") or partner_a_id)
        guesser_id = str(state.get("guesser_id") or partner_b_id)

        raw_cur = state.get("current")
        if not isinstance(raw_cur, dict):
            # Compatibilidade com partidas antigas criadas antes do modo perguntas/revezamento
            return {
                "mode": "alternating",
                "rounds_total": int(state.get("rounds_total", 4)),
                "current_round": int(state.get("current_round", 1)),
                "phase": "finished",
                "partner_a_id": partner_a_id,
                "partner_b_id": partner_b_id,
                "setter_id": setter_id,
                "guesser_id": guesser_id,
                "max_guesses": MAX_GUESSES_PER_ROUND,
                "guesses_remaining": 0,
                "scores": dict(state.get("scores", {})),
                "current": {
                    "round_number": int(state.get("current_round", 1)),
                    "setter_id": setter_id,
                    "guesser_id": guesser_id,
                    "place": None,
                    "place_set": False,
                    "questions": [],
                    "guesses": [],
                    "won": None,
                },
                "history": [],
            }

        phase = str(state.get("phase", "picking"))
        cur = raw_cur
        reveal_place = phase in ("round_result", "finished") or (
            viewer_user_id is not None and viewer_user_id == setter_id
        )

        place_public = dict(cur["place"]) if (reveal_place and cur.get("place")) else None
        max_guesses = int(state.get("max_guesses", MAX_GUESSES_PER_ROUND))
        guesses_list = [dict(g) for g in cur.get("guesses", [])]

        return {
            "mode": "alternating",
            "rounds_total": int(state.get("rounds_total", 4)),
            "current_round": int(state.get("current_round", 1)),
            "phase": phase,
            "partner_a_id": partner_a_id,
            "partner_b_id": partner_b_id,
            "setter_id": setter_id,
            "guesser_id": guesser_id,
            "max_guesses": max_guesses,
            "guesses_remaining": max(0, max_guesses - len(guesses_list)),
            "scores": dict(state.get("scores", {})),
            "current": {
                "round_number": int(cur.get("round_number", 1)),
                "setter_id": setter_id,
                "guesser_id": guesser_id,
                "place": place_public,
                "place_set": bool(cur.get("place")),
                "questions": [dict(q) for q in cur.get("questions", [])],
                "guesses": guesses_list,
                "won": cur.get("won"),
            },
            "history": [dict(h) for h in state.get("history", [])],
        }

    def check_status(
        self,
        *,
        state: dict[str, Any],
        players: dict[str, Any],
    ) -> tuple[str, str | None, str | None]:
        del players
        if state.get("phase") != "finished":
            return ("active", None, None)
        if not isinstance(state.get("current"), dict):
            return ("finished", None, "geoguess_completed")

        partner_a_id = str(state["partner_a_id"])
        partner_b_id = str(state["partner_b_id"])
        score_a = int(state["scores"].get(partner_a_id, 0))
        score_b = int(state["scores"].get(partner_b_id, 0))
        if score_a > score_b:
            return ("finished", partner_a_id, "geoguess_completed")
        if score_b > score_a:
            return ("finished", partner_b_id, "geoguess_completed")
        return ("draw", None, "geoguess_draw")

    @staticmethod
    def _clone(state: dict[str, Any]) -> dict[str, Any]:
        cur = state["current"]
        return {
            "mode": state.get("mode", "alternating"),
            "rounds_total": int(state["rounds_total"]),
            "current_round": int(state["current_round"]),
            "phase": state["phase"],
            "partner_a_id": state["partner_a_id"],
            "partner_b_id": state["partner_b_id"],
            "setter_id": state["setter_id"],
            "guesser_id": state["guesser_id"],
            "max_guesses": int(state.get("max_guesses", MAX_GUESSES_PER_ROUND)),
            "scores": dict(state["scores"]),
            "current": {
                "round_number": int(cur["round_number"]),
                "setter_id": cur["setter_id"],
                "guesser_id": cur["guesser_id"],
                "place": dict(cur["place"]) if cur.get("place") else None,
                "questions": [dict(q) for q in cur.get("questions", [])],
                "guesses": [dict(g) for g in cur.get("guesses", [])],
                "won": cur.get("won"),
            },
            "history": [dict(h) for h in state.get("history", [])],
        }
