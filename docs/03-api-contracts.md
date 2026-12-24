# 03 — Contratos de API (REST + WebSocket)

Todos os endpoints REST usam o prefixo `/api/v1`. O WebSocket usa `/ws/v1`. Este documento reflete exatamente as rotas registradas em `backend/app/routers/`.

---

## 1. Convenções Gerais

- **Autenticação:** `Authorization: Bearer <access_token>` em todas as rotas, exceto `/api/v1/health`, `/api/v1/auth/login` e `/api/v1/auth/refresh`.
- **Formato:** `application/json` (exceto uploads multipart em `/api/v1/uploads` e `/api/v1/audio`, arquivos de mídia em `GET`, HTML em `/api/v1/retrospectives/year-book/{year}` e ZIP em `/api/v1/export/archive.zip`).
- **Datas:** timestamps em ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.fffZ`); datas civis em `YYYY-MM-DD`.
- **Formato de erro padrão:**
  ```json
  {
    "error": {
      "code": "CAPSULE_LOCKED",
      "message": "Esta cápsula ainda está lacrada.",
      "details": {}
    }
  }
  ```

### Códigos HTTP principais
| Código | Uso |
|---|---|
| `200` | Leitura ou atualização bem-sucedida |
| `201` | Recurso criado |
| `204` | Exclusão ou logout sem corpo |
| `400` | Payload inválido, lance ilegal, exclusão da última lista (`LAST_LIST`) ou áudio/imagem malformado |
| `401` | Token ausente, inválido ou expirado |
| `403` | Acesso negado (mídia/áudio de cápsula lacrada `CAPSULE_LOCKED`, turno errado, tentativa de editar nota do outro parceiro) |
| `404` | Recurso não encontrado (incluindo desejo secreto pertencente ao outro parceiro) |
| `409` | Conflito (slug duplicado, upload em uso, partida encerrada) |
| `413` | Upload acima do limite permitido (`MAX_UPLOAD_MB` para imagem; 6 MB para áudio) |
| `415` | Formato de áudio não suportado (`UNSUPPORTED_AUDIO_TYPE`) |
| `422` | Erro de validação (`VALIDATION_ERROR`, `AUDIO_TOO_LONG`, `INVALID_TAG`, `TOO_MANY_TAGS`, `INVALID_REFERENCE`) |

---

## 2. Saúde, Autenticação e Perfil

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/health` | Status da API e do SQLite (`{"status":"ok","db":"ok"}` ou `503`) |
| `POST` | `/api/v1/auth/login` | Autentica `partner_a` ou `partner_b` e emite par JWT/refresh |
| `POST` | `/api/v1/auth/refresh` | Rotaciona o refresh token e emite novo par |
| `POST` | `/api/v1/auth/logout` | Revoga o refresh token atual (`204`) |
| `GET` | `/api/v1/auth/me` | Alias de `/api/v1/me` |
| `GET` | `/api/v1/me` | Perfil logado e resumo do parceiro (inclui `status_note` e `status_updated_at`) |
| `PATCH` | `/api/v1/me` | Atualiza `display_name`, `accent_color`, `avatar_upload_id` ou `status_note` (máx. 24 chars); emite `profile.updated` |
| `PATCH` | `/api/v1/users/me` | Alias de `PATCH /api/v1/me` |
| `GET` | `/api/v1/couple` | Retorna os 2 perfis públicos (`partner_a` e `partner_b`) |

---

## 3. Uploads de Imagem (`/uploads`) e Notas de Voz (`/audio`)

### Imagens
| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/v1/uploads` | Multipart `file` e `kind` (`avatar`, `cover`, `post`, `capsule`). Processa via `Pillow` (WebP + thumb + extração de `exif_date` + strip de metadados). |
| `POST` | `/api/v1/uploads/base64` | Alternativa JSON `{kind, data_base64}` (fallback útil no Android). |
| `GET` | `/api/v1/uploads/{upload_id}` | Serve o arquivo `.webp` (`?thumb=true` opcional). **Retorna `403 CAPSULE_LOCKED` se vinculado a cápsula ainda lacrada.** |
| `DELETE` | `/api/v1/uploads/{upload_id}` | Remove upload não referenciado pelo próprio autor (`409` se em uso). |

### Áudio (Notas de voz até 60s)
Formatos aceitos: `webm`, `mp4`, `m4a`, `mp3`, `ogg`, `wav`, `aac` (máx. 6 MB; `duration_sec <= 65.0`).

| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/v1/audio` | Multipart `file` e `duration_sec` opcional. |
| `POST` | `/api/v1/audio/base64` | JSON `{data_base64, mime_type?, duration_sec?}`. |
| `GET` | `/api/v1/audio/{audio_id}` | Serve o arquivo de áudio com `FileResponse`. **Retorna `403 CAPSULE_LOCKED` se vinculado a cápsula ainda lacrada.** |

---

## 4. Coleções, Estante, Favoritos e Planejador

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/collections` | Lista coleções (`?include_archived=&kind=`) |
| `POST` | `/api/v1/collections` | Cria nova coleção |
| `GET` | `/api/v1/collections/{collection_id}` | Detalhe da coleção e contadores |
| `PATCH` | `/api/v1/collections/{collection_id}` | Atualiza nome, descrição, ícone, schema ou arquivamento |
| `DELETE` | `/api/v1/collections/{collection_id}` | Remove coleção e itens (`204`) |
| `GET` | `/api/v1/collections/{collection_id}/items` | Lista itens (`?status=&favorite=&q=&sort=&limit=&offset=`) |
| `POST` | `/api/v1/collections/{collection_id}/items` | Cria ficha na coleção (`403` se tentar definir nota/resenha do outro parceiro) |
| `GET` | `/api/v1/items/favorites` | Lista itens marcados como favoritos em todas as coleções (`?limit=50&offset=0`) |
| `GET` | `/api/v1/items/{item_id}` | Detalhe do item (via `v_collection_item_stats`, inclui `is_favorite`, `rating_avg`, `rating_diff`) |
| `PATCH` | `/api/v1/items/{item_id}` | Atualiza metadados, status, `is_favorite` ou própria nota/resenha; registra `collection_item_history` |
| `DELETE` | `/api/v1/items/{item_id}` | Remove item (`204`) |
| `GET` | `/api/v1/items/{item_id}/history` | Histórico de alterações do item |
| `GET` | `/api/v1/planner` | Lista itens `planejado` ou `em_andamento` de todas as coleções |

---

## 5. Diário, Recados, Reações, "Neste Dia" e Widgets

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/feed/on-this-day` | Registros do mesmo dia/mês de anos anteriores (inclui `reactions`) |
| `GET` | `/api/v1/posts` | Feed paginado (`?kind=diary\|note&author_role=&favorite=&limit=20&offset=0`; inclui `reactions`) |
| `POST` | `/api/v1/posts` | Cria registro ou recado (`body`, `photo_upload_id`, `audio_upload_id`, `send_to_widget`, `taken_at`). Se só houver áudio, preenche `body` com `"Nota de voz"`. Sincroniza foto/rabisco em `photos` e atualiza `widget_state` quando `send_to_widget=true`. |
| `GET` | `/api/v1/posts/{post_id}` | Detalhe do post com comentários e `reactions` |
| `PATCH` | `/api/v1/posts/{post_id}` | Edita texto, foto, `taken_at`, `send_to_widget` ou `is_favorite` |
| `DELETE` | `/api/v1/posts/{post_id}` | Remove post (apenas autor) |
| `POST` | `/api/v1/posts/{post_id}/reactions` | Toggle de reação discreta (`{ "kind": "heart" \| "bookmark" \| "quote" }`). Retorna `PostReactionSummary[]` (`kind`, `count`, `reacted_by_me`, `user_ids`) e emite `post.updated`. |
| `POST` | `/api/v1/posts/{post_id}/pin-widget` | Fixa o post diretamente no widget (`widget_state`), emite `widget.updated` e aciona push opcional (`WidgetLatestResponse`). |
| `POST` | `/api/v1/posts/{post_id}/comments` | Adiciona comentário |
| `DELETE` | `/api/v1/posts/{post_id}/comments/{comment_id}` | Remove comentário (apenas autor) |
| `GET` | `/api/v1/widget/latest` | Payload leve para o `CoupleNoteWidget` (`?slot=latest_any\|latest_partner_a\|latest_partner_b`) |
| `POST` | `/api/v1/devices/push-token` | Registra/atualiza token push (`android`, `ios`, `web`) |
| `DELETE` | `/api/v1/devices/push-token/{token_id}` | Remove token push |

---

## 6. Álbum de Fotos (`/photos`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/photos` | Lista fotos (`?kind=photo\|sketch\|all&place_id=&month=&favorite=&q=&limit=100&offset=0`) |
| `GET` | `/api/v1/photos/memories` | Seleção para modo Slide / Memórias (`?kind=&place_id=&month=&favorite=&limit=20`) |
| `POST` | `/api/v1/photos` | Adiciona foto/rabisco (com `taken_date`, `place_id`, `caption`, `share_to_feed`) |
| `PATCH` | `/api/v1/photos/{photo_id}` | Atualiza legenda, data, lugar ou `is_favorite` |
| `DELETE` | `/api/v1/photos/{photo_id}` | Remove registro do álbum (`204`) |
| `GET` | `/api/v1/photos/{photo_id}/context` | Cruzamento **"Nesse mesmo dia"**: retorna `posts`, `milestones`, `places` e `capsules` da mesma data |

---

## 7. Cápsulas do Tempo (`/capsules`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/capsules` | Lista cápsulas via `v_time_capsules_public` com `is_unlocked` e `seconds_remaining` |
| `POST` | `/api/v1/capsules` | Cria e lacra cápsula (`title`, `teaser`, `kind`, `release_at`, `payload_text`, `payload_json`, `photo_upload_id`, `audio_upload_id`, `collection_id`) |
| `GET` | `/api/v1/capsules/{capsule_id}` | Retorna metadados; `payload_text`, `payload_json`, `photo_url`, `audio_upload_id` e `audio_url` vêm `null` se lacrada |
| `POST` | `/api/v1/capsules/{capsule_id}/open` | Marca `opened_at` após `release_at` e emite `capsule.unlocked` (`403` se ainda lacrada) |
| `DELETE` | `/api/v1/capsules/{capsule_id}` | Remove cápsula conforme regras de autoria/estado |

---

## 8. Agenda Unificada (`/calendar`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/calendar` | Agenda mensal unificada (`?month=AAAA-MM`) consolidando `event` (`calendar_events`), `milestone` (incluindo aniversários anuais de marcos `past` e `recurring_annual` com texto `Aniversário de 1 ano`, `2 anos`, etc.), `capsule`, `planner` e `place` |
| `POST` | `/api/v1/calendar/events` | Cria compromisso (`title`, `event_date`, `event_time?`, `category`: `viagem\|jantar\|show\|encontro\|outro`, `notes?`) |
| `PATCH` | `/api/v1/calendar/events/{event_id}` | Atualiza compromisso existente |
| `DELETE` | `/api/v1/calendar/events/{event_id}` | Remove compromisso (`204`) |

---

## 9. Retrospectivas, Caderno do Ano e Exportação Legível (`/retrospectives`, `/export`)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/retrospectives` | Relatório parametrizado (`?period=weekly\|monthly\|semiannual\|annual\|custom&start=&end=&ref_date=&collection_id=&top_n=5`) — inclui `summary`, `top_rated`, `biggest_divergences`, `by_collection`, `photos`, `milestones` e `timeline` semanal |
| `GET` | `/api/v1/retrospectives/year-book/{year}` | Exporta o **Caderno do Ano** em HTML editorial pronto para impressão/PDF |
| `GET` | `/api/v1/export/archive.zip` | Exportação legível em `.zip` (`export_archive.py`): arquivos `.md` legíveis acompanhados de fotos e áudios liberados, **excluindo cápsulas lacradas e desejos secretos do outro parceiro**. |

---

## 10. Marcos (`/milestones`) e Lugares (`/places`)

### Marcos
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/milestones` | Lista marcos com `days_delta` |
| `POST` | `/api/v1/milestones` | Cria marco (`past`, `upcoming`, `recurring_annual`) |
| `PATCH` | `/api/v1/milestones/{milestone_id}` | Atualiza marco |
| `DELETE` | `/api/v1/milestones/{milestone_id}` | Remove marco (`204`) |

### Lugares
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/places` | Lista lugares via `v_place_stats` (`?status=quero_ir\|fomos&category=&q=`) |
| `POST` | `/api/v1/places` | Cria lugar (`403` se tentar preencher avaliação do outro parceiro); sincroniza foto em `photos` |
| `PATCH` | `/api/v1/places/{place_id}` | Atualiza lugar (`403` se tentar alterar nota/nota textual do outro parceiro) |
| `DELETE` | `/api/v1/places/{place_id}` | Remove lugar (`204`) |

---

## 11. Múltiplas Listas Compartilhadas (`/checklist`)

Paleta permitida para `color` em listas: `#B85D43`, `#4A6B82`, `#C28E36`, `#3D6B4F`, `#6B665E`.

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/checklist/lists` | Lista todas as listas com `pending_count` e `total_count` (cria `Geral` se vazio e migra itens sem `list_id`) |
| `POST` | `/api/v1/checklist/lists` | Cria lista (`name`, `color?`, `position?`) e emite `checklist.updated` |
| `PATCH` | `/api/v1/checklist/lists/{list_id}` | Atualiza nome, cor ou posição e emite `checklist.updated` |
| `DELETE` | `/api/v1/checklist/lists/{list_id}` | Remove lista e itens (`204`; retorna `400 LAST_LIST` se for a única lista restante) |
| `GET` | `/api/v1/checklist` | Lista itens (`?list_id=` opcional), ordenados por pendência e data |
| `POST` | `/api/v1/checklist` | Adiciona item (`text`, `list_id?`) e emite `checklist.updated` |
| `PATCH` | `/api/v1/checklist/{item_id}` | Atualiza `text`, `is_done` ou move entre listas via `list_id` e emite `checklist.updated` |
| `DELETE` | `/api/v1/checklist/completed` | Remove itens concluídos (`?list_id=` opcional) e emite `checklist.updated` |
| `DELETE` | `/api/v1/checklist/{item_id}` | Remove item específico e emite `checklist.updated` |

---

## 12. Lista de Desejos (`/wishlist`), Trilha Sonora (`/soundtrack`) e Viagens (`/trips`)

### Lista de Desejos e Presentes
Itens com `is_secret = true` são visíveis **apenas ao autor** (`404` para o outro parceiro em `PATCH`/`DELETE`) e **nunca** emitem `wishlist.updated` no WebSocket.

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/wishlist` | Lista desejos visíveis (`?for_role=partner_a\|partner_b\|both&status=aberto\|comprado\|entregue&secret_only=false`) |
| `POST` | `/api/v1/wishlist` | Cria desejo (`title`, `for_role`, `url?`, `price_hint?`, `notes?`, `status`, `is_secret`). Emite `wishlist.updated` apenas se público. |
| `PATCH` | `/api/v1/wishlist/{item_id}` | Atualiza desejo. Emite `wishlist.updated` apenas se não era nem se tornou secreto. |
| `DELETE` | `/api/v1/wishlist/{item_id}` | Remove desejo (`204`). Emite `wishlist.updated` apenas se público. |

### Trilha Sonora do Casal
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/soundtrack` | Lista músicas (`?favorite=true&q=`), ordenadas por favorita, data da memória e criação |
| `POST` | `/api/v1/soundtrack` | Adiciona música (`title`, `artist`, `link_url?`, `memory_date?`, `why_note?`, `is_favorite`) e emite `soundtrack.updated` |
| `PATCH` | `/api/v1/soundtrack/{track_id}` | Atualiza música ou favorita e emite `soundtrack.updated` |
| `DELETE` | `/api/v1/soundtrack/{track_id}` | Remove música (`204`) e emite `soundtrack.updated` |

### Diário de Viagens
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/trips` | Lista viagens com contadores (`photos_count`, `posts_count`, `places_count`, `checklist_pending_count`) |
| `POST` | `/api/v1/trips` | Cria viagem (`title`, `destination?`, `start_date`, `end_date`, `cover_upload_id?`, `checklist_list_id?`, `create_checklist=true`, `notes?`). Se `create_checklist=true` e sem lista informada, cria automaticamente `Viagem: <título>` em `checklist_lists`. Emite `trips.updated` (e `checklist.updated` se criou lista). |
| `GET` | `/api/v1/trips/{trip_id}` | Detalhe agregado com `photos`, `posts`, `places` no intervalo `start_date..end_date` e `checklist_items` da lista vinculada |
| `PATCH` | `/api/v1/trips/{trip_id}` | Atualiza metadados, capa ou lista vinculada e emite `trips.updated` |
| `DELETE` | `/api/v1/trips/{trip_id}` | Remove viagem (`204`) e emite `trips.updated` (a lista vinculada permanece ou é desvinculada via `ON DELETE SET NULL`) |

---

## 13. Etiquetas Transversais (`/tags`) e Busca Global (`/search`)

### Etiquetas (`#tag`)
Formatos válidos: 1 a 32 caracteres (`[a-z0-9à-ú_-]`), normalizados em minúsculas sem `#`. Máximo de 12 etiquetas por entidade (`entity_type`: `post`, `photo` ou `item`).

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/tags` | Lista todas as etiquetas em uso com contagem (`[{ "tag", "count" }]`) |
| `GET` | `/api/v1/tags/by-entities` | Busca etiquetas em lote (`?entity_type=post\|photo\|item&ids=id1,id2,...`, máx. 200 IDs) |
| `GET` | `/api/v1/tags/{entity_type}/{entity_id}` | Lista etiquetas de uma entidade |
| `PUT` | `/api/v1/tags/{entity_type}/{entity_id}` | Substitui o conjunto completo de etiquetas (`{ "tags": [...] }`) |

### Busca Global
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/search` | Busca unificada (`?q=&tag=&limit=8`) retornando os grupos `posts`, `photos`, `items`, `places` e `milestones`. Quando `tag` é informada (com ou sem `q`), filtra `posts`, `photos` e `items` pela etiqueta normalizada (`places` e `milestones` entram quando há termo textual `q`). |

---

## 14. Joguinhos (`/games`)

Todos os endpoints delegam regras e estado para `GAME_ENGINES` (`backend/app/games/registry.py`), que mantém os **11 jogos oficiais**: `chess`, `checkers`, `tictactoe`, `battleship`, `quiz`, `sudoku`, `termo`, `hangman`, `crossword`, `stop` e `drawguess` *(nenhum jogo novo na Fase 15)*.

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/v1/games/types` | Lista os 11 motores registrados com `game_type`, `display_name` e `description` |
| `GET` | `/api/v1/games` | Lista partidas (`?game_type=&status=&limit=&offset=`) |
| `POST` | `/api/v1/games` | Cria partida (`game_type`, `mode`: `live\|async`, `config`) |
| `GET` | `/api/v1/games/{game_id}` | Detalhe e estado público filtrado para o usuário logado |
| `GET` | `/api/v1/games/{game_id}/moves` | Histórico completo (`game_moves`) |
| `POST` | `/api/v1/games/{game_id}/moves` | Aplica lance, mascara estado secreto em `battleship`, `hangman` e `drawguess` e emite `game.moved` (e `game.finished` se encerrada) |
| `POST` | `/api/v1/games/{game_id}/resign` | Desiste da partida ativa e emite `game.finished` |

---

## 15. WebSocket (`/ws/v1`)

### Autenticação
- Via query string `/ws/v1?token=<access_token>` ou primeiro frame JSON `{"type":"auth","token":"<access_token>"}` em até 5s (caso contrário, encerramento com código `4401`).

### Cliente para Servidor
| Evento | Payload | Descrição |
|---|---|---|
| `ping` | `{}` | Keep-alive |
| `game.subscribe` | `{"game_id": "uuid"}` | Inscreve conexão nos updates da partida |
| `game.move` | `{"game_id": "uuid", "move": {...}}` | Submete lance em tempo real |

### Servidor para Cliente
| Evento | Origem | Descrição |
|---|---|---|
| `pong` | `ws` | Resposta ao `ping` |
| `game.subscribed` | `ws` | Confirma inscrição na partida |
| `profile.updated` | `auth` | Alteração de perfil ou nota de status do dia |
| `post.created` | `posts` / `photos` | Novo registro/recado ou foto compartilhada no feed |
| `post.updated` | `posts` | Atualização de reação discreta em um registro do Diário |
| `widget.updated` | `posts` | Atualização de slot em `widget_state` (incluindo `pin-widget`) |
| `photos.updated` | `photos` / `posts` / `places` | Criação, edição ou remoção no álbum de fotos |
| `capsule.unlocked` | `capsules` | Abertura de cápsula após `release_at` |
| `checklist.updated` | `checklist` / `trips` | Alterações em listas personalizadas ou itens da Lista |
| `wishlist.updated` | `wishlist` | Alterações apenas em itens públicos (`is_secret = 0`) |
| `soundtrack.updated` | `soundtrack` | Criação, edição ou remoção de música da trilha sonora |
| `trips.updated` | `trips` | Criação, edição ou remoção de viagem |
| `calendar.updated` | `calendar` | Criação, edição ou remoção de evento na Agenda |
| `game.moved` | `games` / `ws` | Lance validado e persistido (com mascaramento para jogos com segredo) |
| `game.finished` | `games` / `ws` | Fim de partida ou desistência |
| `error` | `ws` | Erro de autenticação, formato ou validação de evento |
