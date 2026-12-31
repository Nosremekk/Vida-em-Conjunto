"""Motor de jogo Adivinhe o Lugar no Mapa (GeoGuess) — 5 rodadas pelo mundo."""

from __future__ import annotations

import math
import random
from typing import Any

from app.errors import AppError
from app.games.base import GameEngine, InitialGameData, MoveResult

# Banco curado de 40 lugares icônicos do Brasil e do mundo (coordenadas reais).
LOCATIONS: list[dict[str, Any]] = [
    {
        "id": "rio-cristo",
        "name": "Cristo Redentor",
        "city": "Rio de Janeiro",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -22.9519,
        "lng": -43.2105,
        "clue_1": "América do Sul · Litoral tropical com morros de granito e baía",
        "clue_2": "Monumento Art Déco no topo de uma montanha dentro de floresta urbana",
    },
    {
        "id": "sp-masp",
        "name": "Avenida Paulista",
        "city": "São Paulo",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -23.5614,
        "lng": -46.6559,
        "clue_1": "América do Sul · Metrópole densa em planalto subtropical",
        "clue_2": "Grande avenida financeira com museu suspenso por pilares vermelhos",
    },
    {
        "id": "foz-iguacu",
        "name": "Cataratas do Iguaçu",
        "city": "Foz do Iguaçu",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -25.6953,
        "lng": -54.4367,
        "clue_1": "América do Sul · Fronteira entre dois países em mata subtropical",
        "clue_2": "Conjunto monumental de quedas d'água em formato de ferradura",
    },
    {
        "id": "salvador-pelourinho",
        "name": "Pelourinho",
        "city": "Salvador",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -12.9718,
        "lng": -38.5085,
        "clue_1": "América do Sul · Costa atlântica tropical de clima quente",
        "clue_2": "Centro histórico colonial de ladeiras de pedra e casarões coloridos",
    },
    {
        "id": "lencois-maranhenses",
        "name": "Lençóis Maranhenses",
        "city": "Barreirinhas",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -2.4859,
        "lng": -43.1284,
        "clue_1": "América do Sul · Costa equatorial próximo à linha do Equador",
        "clue_2": "Imenso campo de dunas brancas intercalado por lagoas de água da chuva",
    },
    {
        "id": "ouro-preto",
        "name": "Praça Tiradentes",
        "city": "Ouro Preto",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -20.3855,
        "lng": -43.5035,
        "clue_1": "América do Sul · Região serrana e montanhosa no interior",
        "clue_2": "Cidade barroca do ciclo do ouro com igrejas e ruas íngremes",
    },
    {
        "id": "brasilia-congresso",
        "name": "Esplanada dos Ministérios",
        "city": "Brasília",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -15.7998,
        "lng": -47.8645,
        "clue_1": "América do Sul · Planalto central de clima seco e cerrado",
        "clue_2": "Capital modernista planejada com eixo monumental e duas cúpulas gêmeas",
    },
    {
        "id": "noronha-sancho",
        "name": "Baía do Sancho",
        "city": "Fernando de Noronha",
        "country": "Brasil",
        "continent": "América do Sul",
        "lat": -3.8547,
        "lng": -32.4437,
        "clue_1": "América do Sul · Arquipélago vulcânico isolado no Atlântico",
        "clue_2": "Praia cercada por falésias altas e águas cristalinas de preservação",
    },
    {
        "id": "machu-picchu",
        "name": "Machu Picchu",
        "city": "Cusco",
        "country": "Peru",
        "continent": "América do Sul",
        "lat": -13.1631,
        "lng": -72.5450,
        "clue_1": "América do Sul · Cordilheira dos Andes em alta altitude",
        "clue_2": "Cidadela de pedra pré-colombiana cercada por picos verdes e nuvens",
    },
    {
        "id": "buenos-aires-obelisco",
        "name": "Obelisco e Av. 9 de Julio",
        "city": "Buenos Aires",
        "country": "Argentina",
        "continent": "América do Sul",
        "lat": -34.6037,
        "lng": -58.3816,
        "clue_1": "América do Sul · Estuário do Rio da Prata em zona temperada",
        "clue_2": "Uma das avenidas mais largas do mundo com obelisco branco no centro",
    },
    {
        "id": "atacama-valle",
        "name": "Valle de la Luna",
        "city": "San Pedro de Atacama",
        "country": "Chile",
        "continent": "América do Sul",
        "lat": -22.9228,
        "lng": -68.2932,
        "clue_1": "América do Sul · Deserto árido de altitude ao lado dos Andes",
        "clue_2": "Formações de sal e argila que lembram a superfície lunar",
    },
    {
        "id": "patagonia-fitz-roy",
        "name": "Monte Fitz Roy",
        "city": "El Chaltén",
        "country": "Argentina",
        "continent": "América do Sul",
        "lat": -49.2712,
        "lng": -73.0432,
        "clue_1": "América do Sul · Extremo sul em região de geleiras e ventos fortes",
        "clue_2": "Picos afiados de granito muito procurados para trilhas na Patagônia",
    },
    {
        "id": "paris-eiffel",
        "name": "Torre Eiffel",
        "city": "Paris",
        "country": "França",
        "continent": "Europa",
        "lat": 48.8584,
        "lng": 2.2945,
        "clue_1": "Europa Ocidental · Capital cortada por um rio histórico",
        "clue_2": "Torre metálica treliçada erguida para a Exposição Universal de 1889",
    },
    {
        "id": "roma-coliseu",
        "name": "Coliseu",
        "city": "Roma",
        "country": "Itália",
        "continent": "Europa",
        "lat": 41.8902,
        "lng": 12.4922,
        "clue_1": "Europa Meridional · Península mediterrânea de clima ameno",
        "clue_2": "Anfiteatro oval de pedra construído no século I",
    },
    {
        "id": "veneza-san-marco",
        "name": "Praça de São Marcos",
        "city": "Veneza",
        "country": "Itália",
        "continent": "Europa",
        "lat": 45.4342,
        "lng": 12.3388,
        "clue_1": "Europa Meridional · Lagoa no norte do Mar Adriático",
        "clue_2": "Cidade construída sobre dezenas de ilhas ligadas por canais e pontes",
    },
    {
        "id": "lisboa-belem",
        "name": "Torre de Belém",
        "city": "Lisboa",
        "country": "Portugal",
        "continent": "Europa",
        "lat": 38.6916,
        "lng": -9.2160,
        "clue_1": "Europa Ocidental · Foz de um grande rio voltada ao Atlântico",
        "clue_2": "Fortificação manuelina à beira d'água ligada às grandes navegações",
    },
    {
        "id": "barcelona-sagrada",
        "name": "Templo da Sagrada Família",
        "city": "Barcelona",
        "country": "Espanha",
        "continent": "Europa",
        "lat": 41.4036,
        "lng": 2.1744,
        "clue_1": "Europa Meridional · Costa mediterrânea com quarteirões octogonais",
        "clue_2": "Basílica modernista em construção há mais de um século",
    },
    {
        "id": "londres-big-ben",
        "name": "Palácio de Westminster",
        "city": "Londres",
        "country": "Reino Unido",
        "continent": "Europa",
        "lat": 51.5007,
        "lng": -0.1246,
        "clue_1": "Europa Ocidental · Ilha de clima temperado chuvoso",
        "clue_2": "Parlamento neogótico à margem do rio com famosa torre do relógio",
    },
    {
        "id": "atenas-acropole",
        "name": "Acrópole e Partenon",
        "city": "Atenas",
        "country": "Grécia",
        "continent": "Europa",
        "lat": 37.9715,
        "lng": 23.7257,
        "clue_1": "Europa Sudeste · Península banhada pelo Mar Egeu",
        "clue_2": "Ruínas clássicas de mármore no topo de uma colina rochosa",
    },
    {
        "id": "santorini-oia",
        "name": "Oia",
        "city": "Santorini",
        "country": "Grécia",
        "continent": "Europa",
        "lat": 36.4618,
        "lng": 25.3753,
        "clue_1": "Europa Sudeste · Ilha vulcânica em formato de meia-lua",
        "clue_2": "Vila de casas caiadas de branco e cúpulas azuis sobre falésia",
    },
    {
        "id": "amsterda-canais",
        "name": "Anel de Canais",
        "city": "Amsterdã",
        "country": "Países Baixos",
        "continent": "Europa",
        "lat": 52.3676,
        "lng": 4.9041,
        "clue_1": "Europa Ocidental · Território plano próximo ao Mar do Norte",
        "clue_2": "Canais concêntricos ladeados por casas estreitas de tijolo e bicicletas",
    },
    {
        "id": "praga-ponte-carlos",
        "name": "Ponte Carlos",
        "city": "Praga",
        "country": "República Tcheca",
        "continent": "Europa",
        "lat": 50.0865,
        "lng": 14.4114,
        "clue_1": "Europa Central · Cidade histórica cortada por um rio sinuoso",
        "clue_2": "Ponte medieval de pedra com estátuas barrocas e telhados vermelhos",
    },
    {
        "id": "islandia-reykjavik",
        "name": "Hallgrímskirkja",
        "city": "Reykjavík",
        "country": "Islândia",
        "continent": "Europa",
        "lat": 64.1417,
        "lng": -21.9266,
        "clue_1": "Europa Setentrional · Ilha vulcânica próxima ao Círculo Polar Ártico",
        "clue_2": "Igreja moderna de concreto inspirada em colunas de basalto",
    },
    {
        "id": "istambul-hagia",
        "name": "Hagia Sophia",
        "city": "Istambul",
        "country": "Turquia",
        "continent": "Europa / Ásia",
        "lat": 41.0086,
        "lng": 28.9802,
        "clue_1": "Transcontinental · Estreito que liga dois mares e dois continentes",
        "clue_2": "Grande cúpula bizantina cercada por quatro minaretes",
    },
    {
        "id": "ny-central-park",
        "name": "Central Park e Manhattan",
        "city": "Nova York",
        "country": "Estados Unidos",
        "continent": "América do Norte",
        "lat": 40.7829,
        "lng": -73.9654,
        "clue_1": "América do Norte · Costa leste atlântica em ilha densamente verticalizada",
        "clue_2": "Grande retângulo verde cercado por arranha-céus em malha ortogonal",
    },
    {
        "id": "sf-golden-gate",
        "name": "Ponte Golden Gate",
        "city": "São Francisco",
        "country": "Estados Unidos",
        "continent": "América do Norte",
        "lat": 37.8199,
        "lng": -122.4783,
        "clue_1": "América do Norte · Costa do Pacífico frequentemente coberta por névoa",
        "clue_2": "Ponte pênsil vermelho-alaranjada cruzando a entrada de uma baía",
    },
    {
        "id": "grand-canyon",
        "name": "Grand Canyon",
        "city": "Arizona",
        "country": "Estados Unidos",
        "continent": "América do Norte",
        "lat": 36.1069,
        "lng": -112.1129,
        "clue_1": "América do Norte · Planalto árido de rochas avermelhadas",
        "clue_2": "Desfiladeiro gigantesco esculpido ao longo de milhões de anos por um rio",
    },
    {
        "id": "chichen-itza",
        "name": "Chichén Itzá",
        "city": "Yucatán",
        "country": "México",
        "continent": "América do Norte",
        "lat": 20.6843,
        "lng": -88.5678,
        "clue_1": "América do Norte · Península tropical de vegetação plana e cenotes",
        "clue_2": "Pirâmide maia escalonada cercada por floresta baixa",
    },
    {
        "id": "banff-louise",
        "name": "Lago Louise",
        "city": "Banff",
        "country": "Canadá",
        "continent": "América do Norte",
        "lat": 51.4167,
        "lng": -116.2167,
        "clue_1": "América do Norte · Montanhas Rochosas com florestas de coníferas",
        "clue_2": "Lago glacial de cor azul-turquesa aos pés de paredões nevados",
    },
    {
        "id": "toquio-shibuya",
        "name": "Cruzamento de Shibuya",
        "city": "Tóquio",
        "country": "Japão",
        "continent": "Ásia",
        "lat": 35.6595,
        "lng": 139.7004,
        "clue_1": "Ásia Oriental · Arquipélago no Pacífico com metrópole gigantesca",
        "clue_2": "Famoso cruzamento de pedestres em diagonal cercado por estações de trem",
    },
    {
        "id": "quioto-fushimi",
        "name": "Templo Kiyomizu-dera",
        "city": "Quioto",
        "country": "Japão",
        "continent": "Ásia",
        "lat": 34.9949,
        "lng": 135.7850,
        "clue_1": "Ásia Oriental · Antiga capital imperial cercada por colinas arborizadas",
        "clue_2": "Templo tradicional de madeira sustentado por pilares sobre a encosta",
    },
    {
        "id": "seul-gyeongbokgung",
        "name": "Palácio Gyeongbokgung",
        "city": "Seul",
        "country": "Coreia do Sul",
        "continent": "Ásia",
        "lat": 37.5796,
        "lng": 126.9770,
        "clue_1": "Ásia Oriental · Península montanhosa de quatro estações bem definidas",
        "clue_2": "Complexo palaciano real da dinastia Joseon no coração da capital moderna",
    },
    {
        "id": "taj-mahal",
        "name": "Taj Mahal",
        "city": "Agra",
        "country": "Índia",
        "continent": "Ásia",
        "lat": 27.1751,
        "lng": 78.0421,
        "clue_1": "Ásia Meridional · Planície fluvial quente no norte do subcontinente",
        "clue_2": "Mausoléu simétrico de mármore branco com jardins geométricos e espelho d'água",
    },
    {
        "id": "dubai-burj",
        "name": "Burj Khalifa",
        "city": "Dubai",
        "country": "Emirados Árabes",
        "continent": "Ásia",
        "lat": 25.1972,
        "lng": 55.2744,
        "clue_1": "Oriente Médio · Costa desértica no Golfo Pérsico",
        "clue_2": "Arranha-céu mais alto do mundo ao lado de fontes e lago artificial",
    },
    {
        "id": "singapura-marina",
        "name": "Marina Bay e Gardens by the Bay",
        "city": "Singapura",
        "country": "Singapura",
        "continent": "Ásia",
        "lat": 1.2834,
        "lng": 103.8607,
        "clue_1": "Sudeste Asiático · Cidade-Estado insular quase na linha do Equador",
        "clue_2": "Três torres unidas por terraço em forma de barco junto a jardins futuristas",
    },
    {
        "id": "gize-piramides",
        "name": "Pirâmides de Gizé",
        "city": "Gizé",
        "country": "Egito",
        "continent": "África",
        "lat": 29.9792,
        "lng": 31.1342,
        "clue_1": "Norte da África · Borda do deserto ao lado do vale fértil do Nilo",
        "clue_2": "Três grandes pirâmides de pedra na fronteira com uma grande metrópole",
    },
    {
        "id": "cidade-do-cabo",
        "name": "Table Mountain",
        "city": "Cidade do Cabo",
        "country": "África do Sul",
        "continent": "África",
        "lat": -33.9628,
        "lng": 18.4098,
        "clue_1": "África Austral · Península onde se aproximam dois oceanos",
        "clue_2": "Montanha de topo perfeitamente plano dominando a baía e o porto",
    },
    {
        "id": "marrakech-medina",
        "name": "Praça Jemaa el-Fna",
        "city": "Marrakech",
        "country": "Marrocos",
        "continent": "África",
        "lat": 31.6258,
        "lng": -7.9891,
        "clue_1": "Norte da África · Planície avermelhada próxima à Cordilheira do Atlas",
        "clue_2": "Medina murada com ruelas labirínticas, mercados e minarete histórico",
    },
    {
        "id": "sydney-opera",
        "name": "Opera House",
        "city": "Sydney",
        "country": "Austrália",
        "continent": "Oceania",
        "lat": -33.8568,
        "lng": 151.2153,
        "clue_1": "Oceania · Costa sudeste com grande baía recortada",
        "clue_2": "Casa de espetáculos com telhados brancos em forma de velas à beira-mar",
    },
    {
        "id": "queenstown-nz",
        "name": "Lago Wakatipu",
        "city": "Queenstown",
        "country": "Nova Zelândia",
        "continent": "Oceania",
        "lat": -45.0312,
        "lng": 168.6626,
        "clue_1": "Oceania · Ilha Sul montanhosa de clima alpino",
        "clue_2": "Cidade cercada por picos nevados às margens de um longo lago glacial",
    },
]

_LOCATION_BY_ID: dict[str, dict[str, Any]] = {loc["id"]: loc for loc in LOCATIONS}


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Distância em quilômetros entre dois pontos na Terra."""
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return round(r * c, 1)


def _score_from_distance(distance_km: float) -> int:
    """Pontuação estilo GeoGuessr: 0 km = 5000 pts, decaimento exponencial suave."""
    if distance_km <= 25.0:
        return 5000
    return int(round(5000.0 * math.exp(-distance_km / 2000.0)))


class GeoGuessEngine(GameEngine):
    """Jogo de adivinhar lugares do mundo no mapa (5 rodadas)."""

    game_type = "geoguess"
    display_name = "Adivinhe o Lugar"
    description = "Adivinhe lugares do mundo pela vista satélite do Google Maps e pistas."

    def create_initial_state(
        self,
        *,
        creator_id: str,
        opponent_id: str,
        config: dict[str, Any],
    ) -> InitialGameData:
        cfg = config or {}
        raw_rounds = cfg.get("rounds", 5)
        try:
            rounds_total = max(1, min(5, int(raw_rounds)))
        except (TypeError, ValueError):
            rounds_total = 5

        location_ids = cfg.get("location_ids")
        chosen: list[dict[str, Any]] = []
        if isinstance(location_ids, list) and location_ids:
            for lid in location_ids[:rounds_total]:
                loc = _LOCATION_BY_ID.get(str(lid))
                if loc:
                    chosen.append(dict(loc))
        if not chosen:
            chosen = [
                dict(loc) for loc in random.sample(LOCATIONS, k=min(rounds_total, len(LOCATIONS)))
            ]

        rounds_total = len(chosen)
        players = {"player_a": creator_id, "player_b": opponent_id}
        state = {
            "mode": "competitive",
            "rounds_total": rounds_total,
            "current_round": 1,
            "phase": "guessing",
            "partner_a_id": creator_id,
            "partner_b_id": opponent_id,
            "scores": {creator_id: 0, opponent_id: 0},
            "rounds": [
                {
                    "round_number": idx + 1,
                    "location": loc,
                    "clue_2_revealed": False,
                    "guesses": {},
                }
                for idx, loc in enumerate(chosen)
            ],
        }
        return InitialGameData(
            players=players,
            state=state,
            history=[],
            turn_user_id=None,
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
        partner_a_id = str(state["partner_a_id"])
        partner_b_id = str(state["partner_b_id"])
        if player_id not in (partner_a_id, partner_b_id):
            raise AppError(
                status_code=403,
                code="NOT_A_PLAYER",
                message="Jogador não pertence a esta partida.",
            )

        phase = state.get("phase", "guessing")
        if phase == "finished":
            raise AppError(
                status_code=409,
                code="GAME_ALREADY_FINISHED",
                message="A partida já foi encerrada.",
            )

        action = str(move_payload.get("action") or "").strip().lower()
        current_idx = int(state["current_round"]) - 1
        cur_round = state["rounds"][current_idx]
        new_history = list(history)

        if action == "reveal_clue":
            if phase != "guessing":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Pistas só podem ser reveladas durante a rodada.",
                )
            if cur_round.get("clue_2_revealed"):
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="A pista extra desta rodada já foi revelada.",
                )
            new_state = self._clone(state)
            new_state["rounds"][current_idx]["clue_2_revealed"] = True
            record = {"action": "reveal_clue", "round": current_idx + 1, "by": player_id}
            new_history.append(record)
            game_status, winner, reason = self.check_status(state=new_state, players=players)
            return MoveResult(
                move_record=record,
                state=new_state,
                history=new_history,
                status=game_status,
                turn_user_id=None,
                winner_user_id=winner,
                termination_reason=reason,
            )

        if action == "guess":
            if phase != "guessing":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Esta rodada já foi revelada. Avance para a próxima.",
                )
            if player_id in cur_round["guesses"]:
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Você já registrou seu palpite nesta rodada.",
                )
            try:
                lat = float(move_payload["lat"])
                lng = float(move_payload["lng"])
            except (KeyError, TypeError, ValueError) as exc:
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Informe latitude e longitude válidas.",
                ) from exc

            if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
                raise AppError(
                    status_code=422,
                    code="INVALID_MOVE",
                    message="Coordenadas fora dos limites do mapa.",
                )

            loc = cur_round["location"]
            dist_km = _haversine_km(lat, lng, float(loc["lat"]), float(loc["lng"]))
            pts = _score_from_distance(dist_km)

            new_state = self._clone(state)
            new_round = new_state["rounds"][current_idx]
            new_round["guesses"][player_id] = {
                "lat": round(lat, 4),
                "lng": round(lng, 4),
                "distance_km": dist_km,
                "points": pts,
            }

            if partner_a_id in new_round["guesses"] and partner_b_id in new_round["guesses"]:
                new_state["scores"][partner_a_id] = int(
                    new_state["scores"].get(partner_a_id, 0)
                ) + int(new_round["guesses"][partner_a_id]["points"])
                new_state["scores"][partner_b_id] = int(
                    new_state["scores"].get(partner_b_id, 0)
                ) + int(new_round["guesses"][partner_b_id]["points"])
                new_state["phase"] = "round_result"

            # Nunca vazar coordenadas/distância no move_record enquanto a rodada está aberta
            record = {"action": "guess", "round": current_idx + 1, "by": player_id}
            new_history.append(record)
            game_status, winner, reason = self.check_status(state=new_state, players=players)
            return MoveResult(
                move_record=record,
                state=new_state,
                history=new_history,
                status=game_status,
                turn_user_id=None,
                winner_user_id=winner,
                termination_reason=reason,
            )

        if action == "next_round":
            if phase != "round_result":
                raise AppError(
                    status_code=400,
                    code="INVALID_MOVE",
                    message="Aguarde ambos os palpites antes de avançar.",
                )
            new_state = self._clone(state)
            if int(new_state["current_round"]) < int(new_state["rounds_total"]):
                new_state["current_round"] = int(new_state["current_round"]) + 1
                new_state["phase"] = "guessing"
            else:
                new_state["phase"] = "finished"
            record = {
                "action": "next_round",
                "round": int(new_state["current_round"]),
                "by": player_id,
            }
            new_history.append(record)
            game_status, winner, reason = self.check_status(state=new_state, players=players)
            return MoveResult(
                move_record=record,
                state=new_state,
                history=new_history,
                status=game_status,
                turn_user_id=None,
                winner_user_id=winner,
                termination_reason=reason,
            )

        raise AppError(
            status_code=422,
            code="INVALID_MOVE",
            message="Ação inválida. Use 'guess', 'reveal_clue' ou 'next_round'.",
        )

    def get_public_state(
        self,
        *,
        state: dict[str, Any],
        history: list[Any],
        players: dict[str, Any],
        viewer_user_id: str | None = None,
    ) -> dict[str, Any]:
        del history, players
        phase = state.get("phase", "guessing")
        current_round_num = int(state["current_round"])
        current_idx = current_round_num - 1
        cur = state["rounds"][current_idx]
        loc = cur["location"]
        partner_a_id = str(state["partner_a_id"])
        partner_b_id = str(state["partner_b_id"])
        guesses: dict[str, Any] = cur.get("guesses", {})

        other_id: str | None = None
        if viewer_user_id == partner_a_id:
            other_id = partner_b_id
        elif viewer_user_id == partner_b_id:
            other_id = partner_a_id

        reveal_current = phase in ("round_result", "finished")

        my_guess = None
        if viewer_user_id and viewer_user_id in guesses:
            if reveal_current:
                my_guess = dict(guesses[viewer_user_id])
            else:
                my_guess = {
                    "lat": guesses[viewer_user_id]["lat"],
                    "lng": guesses[viewer_user_id]["lng"],
                }

        current_public: dict[str, Any] = {
            "round_number": cur["round_number"],
            "clue_1": loc["clue_1"],
            "clue_2": loc["clue_2"] if (cur.get("clue_2_revealed") or reveal_current) else None,
            "clue_2_revealed": bool(cur.get("clue_2_revealed") or reveal_current),
            "embed_lat": loc["lat"],
            "embed_lng": loc["lng"],
            "guessed_user_ids": list(guesses.keys()),
            "my_guess": my_guess,
            "partner_guessed": bool(other_id and other_id in guesses),
            "target": (
                {
                    "name": loc["name"],
                    "city": loc["city"],
                    "country": loc["country"],
                    "continent": loc["continent"],
                    "lat": loc["lat"],
                    "lng": loc["lng"],
                }
                if reveal_current
                else None
            ),
            "guesses": {uid: dict(g) for uid, g in guesses.items()} if reveal_current else {},
        }

        history_rounds: list[dict[str, Any]] = []
        for idx, rnd in enumerate(state["rounds"]):
            if idx < current_idx or (idx == current_idx and reveal_current):
                rloc = rnd["location"]
                history_rounds.append(
                    {
                        "round_number": rnd["round_number"],
                        "name": rloc["name"],
                        "city": rloc["city"],
                        "country": rloc["country"],
                        "lat": rloc["lat"],
                        "lng": rloc["lng"],
                        "guesses": {uid: dict(g) for uid, g in rnd.get("guesses", {}).items()},
                    }
                )

        return {
            "mode": "competitive",
            "rounds_total": int(state["rounds_total"]),
            "current_round": current_round_num,
            "phase": phase,
            "partner_a_id": partner_a_id,
            "partner_b_id": partner_b_id,
            "scores": dict(state["scores"]),
            "current": current_public,
            "history": history_rounds,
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
        return {
            "mode": state.get("mode", "competitive"),
            "rounds_total": int(state["rounds_total"]),
            "current_round": int(state["current_round"]),
            "phase": state["phase"],
            "partner_a_id": state["partner_a_id"],
            "partner_b_id": state["partner_b_id"],
            "scores": dict(state["scores"]),
            "rounds": [
                {
                    "round_number": rnd["round_number"],
                    "location": dict(rnd["location"]),
                    "clue_2_revealed": bool(rnd.get("clue_2_revealed")),
                    "guesses": {uid: dict(g) for uid, g in rnd.get("guesses", {}).items()},
                }
                for rnd in state["rounds"]
            ],
        }
