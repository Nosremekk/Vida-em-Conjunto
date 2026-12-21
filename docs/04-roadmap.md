# 04 — Roadmap de Implementação

A implementação segue fases **pequenas, independentes e testáveis**. Cada fase só é considerada concluída quando seus critérios de aceitação e verificações automatizadas passarem.

---

## Fase 1 — Infraestrutura, Setup e Autenticação

**Escopo:**
- Estrutura inicial de `backend/`, `mobile/`, `scripts/`.
- `compose.yaml`, `Caddyfile`, `.env.example`, `.gitignore`.
- Conexão SQLite em modo WAL com execução automática de `migrations/001_initial.sql`.
- Seed idempotente dos 2 usuários (`partner_a` e `partner_b`) a partir de variáveis de ambiente.
- Endpoints: `/health`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/me`, `/couple`.
- Setup do tema base no `mobile/src/theme/` conforme `docs/05-design-system.md`.

**Verificação de saída:**
- `docker compose up -d` (ou `podman compose up -d`) sobe `api` e `caddy` saudáveis.
- `pytest` cobre login válido/inválido, rotação de refresh token, bloqueio de terceiro usuário no banco (`trg_users_max_two`).
- Consumo de RAM medido `< 300 MB` em idle.

---

## Fase 2 — Uploads Locais (`Pillow`) + Coleções Dinâmicas e Planejador

**Escopo:**
- Pipeline de upload seguro em `POST /api/v1/uploads` (validação real com `Pillow`, remoção de EXIF, WebP principal + miniatura).
- CRUD completo de `collections` e `collection_items` com validação de `metadata_json`.
- View `v_collection_item_stats` (`rating_avg`, `rating_diff`) e histórico em `collection_item_history`.
- Endpoint `/planner` (fichinhas planejadas e em andamento).
- Telas Web/Android: estante de coleções, ficha catalográfica do item (estilo editorial, notas lado a lado dos parceiros, resenhas) e planejador.

**Verificação de saída:**
- Testes `pytest` validam rejeição de arquivo malicioso/não-imagem, criação de coleções livres (ex.: "Melhores piadas do mês"), cálculo correto de média/divergência e log de histórico.
- Telas revisadas contra `docs/05-design-system.md` (zero emojis, zero gradientes, tipografia correta).

---

## Fase 3 — Feed, Diário, Recados e WebSocket Base

**Escopo:**
- Endpoints de `posts` (`diary` e `note`), `post_comments` e atualização de `widget_state` quando `send_to_widget = true`.
- Gerenciador WebSocket (`/ws/v1`) com autenticação JWT e eventos `post.created` e `widget.updated`.
- Telas Web/Android: feed fotográfico editorial (estilo diário/revista), compositor rápido de recado com toggle "Enviar para widget" e comentários.

**Verificação de saída:**
- Criar recado com `send_to_widget = true` atualiza `GET /api/v1/widget/latest` e entrega evento `widget.updated` em tempo real para o segundo cliente conectado.

---

## Fase 4 — Cápsula do Tempo

**Escopo:**
- Endpoints `/api/v1/capsules` usando exclusivamente `v_time_capsules_public`.
- Trava explícita em `GET /api/v1/uploads/{id}` retornando `403` para fotos de cápsulas lacradas.
- Telas Web/Android: formulário de lacre de cápsula, grade de cápsulas com contagem regressiva monoespaçada e ritual de abertura após `release_at`.

**Verificação de saída:**
- Testes de segurança dedicados comprovam que:
  1. Antes de `release_at`, nenhum endpoint retorna `payload_text`, `payload_json` ou `photo_url`.
  2. Acesso direto ao `upload_id` da foto lacrada retorna `403 Forbidden`.
  3. Após `release_at`, conteúdo é liberado corretamente e `opened_at` é registrado.

---

## Fase 5 — Retrospectivas e Rankings Configuráveis

**Escopo:**
- Endpoint `GET /api/v1/retrospectives` com períodos `weekly`, `monthly`, `semiannual`, `annual` e `custom`.
- Agregações de itens concluídos, rankings por categoria/coleção (ex.: top piadas do mês/ano), notas mais altas e maiores divergências entre `partner_a` e `partner_b`.
- Tela editorial estilo "edição/revista do período" com tipografia serifada e indicadores monoespaçados.

**Verificação de saída:**
- Testes `pytest` com dataset sintético validam cálculos de cada tipo de período, filtros por coleção e ordenação de divergências.

---

## Fase 6 — Joguinhos (Arquitetura Plugável + Xadrez como 1º motor)

**Escopo:**
- Migração `002_pluggable_games.sql` evoluindo `games` e `game_moves` para armazenamento genérico (`game_type`, `players_json`, `state_json`, `history_json`).
- Interface base `GameEngine` (`create_initial_state`, `validate_and_apply_move`, `get_public_state`, `check_status`) e registro `GAME_ENGINES` mapeando `game_type` -> motor.
- Primeiro motor registrado: `"chess"` com `python-chess` encapsulando `FEN`/`PGN`, validação de lances, xeque-mate, empate e desistência.
- Endpoints genéricos `/api/v1/games/types`, `/api/v1/games`, `/api/v1/games/{game_id}/moves`, `/api/v1/games/{game_id}/resign` + eventos WebSocket `game.subscribe`, `game.move`, `game.moved`, `game.finished`.
- Tela do tabuleiro minimalista (paleta papel/madeira fosca/tinta conforme design system), lista de lances em monoespaçada (SAN) e alternância entre partidas ao vivo e por turno.

**Verificação de saída:**
- Testes `pytest` validam registro de motores (`GAME_ENGINES`), rejeição de `game_type` desconhecido, rejeição de lances ilegais e turno incorreto no xadrez, persistência de `state_json` (`FEN`/`PGN`) e encerramento correto em xeque-mate e desistência.

---

## Fase 7 — Widgets Nativos Android, Backup e Polimento de Deploy

**Escopo:**
- Implementação de `mobile/src/widgets/` com `react-native-android-widget` (widget de recado e widget de foto recente, estética editorial de papel & tinta).
- Registro opcional de push token (`EXPO_PUSH_ENABLED`) + fallback de polling e refresh manual.
- Build de APK Android (EAS ou local) e validação em rede Tailscale/VPN.
- `scripts/backup.sh` (backup atômico do SQLite + tar dos uploads) e teste de restauração limpa.
- Revisão final para futura publicação open-source (garantir ausência de segredos/IPs pessoais e atualizar `README.md`).

**Verificação de saída:**
- Widget exibe recado/foto enviados pelo parceiro na tela inicial do Android e sobrevive a perda temporária de VPN (cache local).
- Restauração de backup recupera 100% do banco e das imagens sem erros em `PRAGMA integrity_check`.
