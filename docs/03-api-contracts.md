# 03 — Contratos de API (REST + WebSocket)

Todos os endpoints REST usam o prefixo `/api/v1`. O WebSocket usa `/ws/v1`.
Nenhuma rota ou evento fora deste documento deve ser criado sem atualização prévia aqui.

---

## 1. Convenções Gerais

- **Autenticação:** `Authorization: Bearer <access_token>` em todas as rotas, exceto `/api/v1/health`, `/api/v1/auth/login` e `/api/v1/auth/refresh`.
- **Formato:** `application/json` (exceto upload multipart em `/api/v1/uploads`).
- **Datas:** ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SS.fffZ`).
- **Paginação padrão:** `?limit=20&offset=0` (`limit` máx. `100`).
  Resposta paginada:
  ```json
  {
    "items": [],
    "total": 42,
    "limit": 20,
    "offset": 0
  }
  ```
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
| `200` | Leitura / atualização bem-sucedida |
| `201` | Recurso criado |
| `204` | Exclusão / logout sem corpo |
| `400` | Payload inválido / lance de xadrez ilegal |
| `401` | Token ausente, inválido ou expirado |
| `403` | Acesso negado (ex.: upload de cápsula ainda fechada, turno errado) |
| `404` | Recurso não encontrado |
| `409` | Conflito (ex.: slug duplicado, partida encerrada) |
| `413` | Upload acima de `MAX_UPLOAD_MB` |
| `422` | Falha de validação de schema (incluindo `metadata_json`) |

---

## 2. Saúde e Autenticação

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/health` | Status da API e conexão SQLite (`{"status":"ok","db":"ok"}`) | `503` |
| `POST` | `/api/v1/auth/login` | Autentica `partner_a` ou `partner_b` | `401` |
| `POST` | `/api/v1/auth/refresh` | Rotaciona refresh token e emite novo par | `401` |
| `POST` | `/api/v1/auth/logout` | Revoga o refresh token atual | `401` |
| `GET` | `/api/v1/auth/me` | Perfil do usuário logado e resumo do parceiro (alias de `/api/v1/me`) | `401` |
| `GET` | `/api/v1/me` | Perfil do usuário logado e resumo do parceiro | `401` |
| `PATCH` | `/api/v1/me` | Atualiza `display_name`, `accent_color` ou `avatar_upload_id` | `400`, `401` |
| `GET` | `/api/v1/couple` | Retorna os 2 perfis públicos (`partner_a` e `partner_b`) | `401` |

### `POST /api/v1/auth/login`
Request:
```json
{
  "username": "parceiro_a",
  "password": "********",
  "device_name": "Pixel 8"
}
```
Response `200`:
```json
{
  "access_token": "<jwt>",
  "refresh_token": "<opaque-token>",
  "token_type": "bearer",
  "expires_in": 1800,
  "user": {
    "id": "uuid",
    "role": "partner_a",
    "username": "parceiro_a",
    "display_name": "Parceiro A",
    "accent_color": "#4A6B82",
    "avatar_url": "/api/v1/uploads/uuid?thumb=true"
  }
}
```

### `POST /api/v1/auth/refresh`
Request: `{ "refresh_token": "<opaque-token>" }`  
Response `200`: mesmo formato de `/auth/login` (com refresh token rotacionado).

---

## 3. Uploads

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `POST` | `/api/v1/uploads` | Multipart `file` + `kind` (`avatar`/`cover`/`post`/`capsule`). Processa via `Pillow` (WebP + thumb + strip EXIF). | `400`, `413`, `422` |
| `GET` | `/api/v1/uploads/{upload_id}` | Serve o arquivo `.webp` (aceita `?thumb=true`). **Bloqueia com `403` se vinculado a cápsula ainda fechada.** | `403`, `404` |
| `DELETE` | `/api/v1/uploads/{upload_id}` | Remove upload não referenciado (ou do próprio autor) | `403`, `404`, `409` |

Response `201` de `POST /api/v1/uploads`:
```json
{
  "id": "uuid",
  "kind": "post",
  "mime_type": "image/webp",
  "width": 1200,
  "height": 900,
  "size_bytes": 184320,
  "url": "/api/v1/uploads/uuid",
  "thumb_url": "/api/v1/uploads/uuid?thumb=true"
}
```

---

## 4. Coleções Dinâmicas e Itens (Mini-Letterboxd + Planejador)

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/collections` | Lista coleções (`?include_archived=false&kind=`) | `401` |
| `POST` | `/api/v1/collections` | Cria nova coleção (fixa ou livre) | `409`, `422` |
| `GET` | `/api/v1/collections/{collection_id}` | Detalhes da coleção + contadores por status | `404` |
| `PATCH` | `/api/v1/collections/{collection_id}` | Atualiza nome, descrição, ícone, schema ou `is_archived` | `404`, `409`, `422` |
| `DELETE` | `/api/v1/collections/{collection_id}` | Remove coleção e itens (ação destrutiva) | `404` |
| `GET` | `/api/v1/collections/{collection_id}/items` | Lista itens com filtros (`?status=&q=&sort=&limit=&offset=`) | `404` |
| `POST` | `/api/v1/collections/{collection_id}/items` | Cria ficha/item na coleção (valida `metadata_json`; bloqueia com `403` nota/resenha do outro parceiro) | `403`, `404`, `422` |
| `GET` | `/api/v1/items/{item_id}` | Detalhe completo do item (usa `v_collection_item_stats`) | `404` |
| `PATCH` | `/api/v1/items/{item_id}` | Atualiza metadados, status, própria nota/resenha (`403` se tentar alterar a do outro parceiro) e grava `collection_item_history` | `403`, `404`, `422` |
| `DELETE` | `/api/v1/items/{item_id}` | Remove item | `404` |
| `GET` | `/api/v1/items/{item_id}/history` | Lista histórico de alterações do item | `404` |
| `GET` | `/api/v1/planner` | Lista itens com status `planejado` ou `em_andamento` de todas as coleções (`?status=&collection_id=`) | `401` |

### `POST /api/v1/collections/{collection_id}/items` (exemplo)
```json
{
  "title": "Past Lives",
  "subtitle": "Celine Song",
  "status": "concluido",
  "metadata": {
    "year": 2023,
    "director": "Celine Song",
    "runtime_min": 106
  },
  "cover_upload_id": "uuid-ou-null",
  "rating_a": 9.5,
  "rating_b": 9.0,
  "review_a": "Silencioso e devastador na medida certa.",
  "review_b": null,
  "planned_for": null,
  "consumed_at": "2026-12-10"
}
```
Response `201` inclui `rating_avg` (`9.25`) e `rating_diff` (`0.5`).

---

## 5. Feed, Diário, Recados e Widgets

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/posts` | Feed paginado (`?kind=diary\|note&author_role=&limit=&offset=`) | `401` |
| `POST` | `/api/v1/posts` | Cria post ou recado; se `send_to_widget=true`, atualiza `widget_state` e emite `widget.updated` | `422` |
| `GET` | `/api/v1/posts/{post_id}` | Detalhe do post + comentários | `404` |
| `PATCH` | `/api/v1/posts/{post_id}` | Edita texto, foto, `taken_at` ou `send_to_widget` | `403`, `404`, `422` |
| `DELETE` | `/api/v1/posts/{post_id}` | Remove post (apenas autor) | `403`, `404` |
| `POST` | `/api/v1/posts/{post_id}/comments` | Adiciona comentário ao post | `404`, `422` |
| `DELETE` | `/api/v1/posts/{post_id}/comments/{comment_id}` | Remove comentário (apenas autor) | `403`, `404` |
| `GET` | `/api/v1/widget/latest` | Retorna o payload leve para widget (`?slot=latest_any\|latest_partner_a\|latest_partner_b`) | `401` |
| `POST` | `/api/v1/devices/push-token` | Registra/atualiza token push do aparelho (`android`/`ios`/`web`) | `422` |
| `DELETE` | `/api/v1/devices/push-token/{token_id}` | Remove/desativa token push | `404` |

### `GET /api/v1/widget/latest?slot=latest_any`
Response `200`:
```json
{
  "slot": "latest_any",
  "updated_at": "2026-12-21T12:15:00.000Z",
  "post": {
    "id": "uuid",
    "kind": "note",
    "body": "Comprei café fresco pra mais tarde.",
    "author_role": "partner_b",
    "author_display_name": "Parceiro B",
    "author_accent_color": "#C28E36",
    "photo_thumb_url": null,
    "created_at": "2026-12-21T12:15:00.000Z"
  }
}
```
*(Se não houver post enviado ao widget ainda, `post` é `null`.)*

---

## 6. Cápsula do Tempo

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/capsules` | Lista cápsulas via `v_time_capsules_public` com `seconds_remaining` | `401` |
| `POST` | `/api/v1/capsules` | Cria e lacra nova cápsula (`release_at` deve ser futuro) | `422` |
| `GET` | `/api/v1/capsules/{capsule_id}` | Retorna metadados; payload vem `null` se lacrada | `404` |
| `POST` | `/api/v1/capsules/{capsule_id}/open` | Marca `opened_at` na primeira abertura após `release_at` | `403`, `404` |
| `DELETE` | `/api/v1/capsules/{capsule_id}` | Remove cápsula (permitido apenas se lacrada e pelo autor, ou após abertura) | `403`, `404` |

### Resposta de cápsula **lacrada** (`is_unlocked = false`)
```json
{
  "id": "uuid",
  "author_role": "partner_a",
  "title": "Para nosso aniversário de 3 anos",
  "teaser": "Uma nota escrita numa terça chuvosa.",
  "kind": "photo",
  "release_at": "2027-06-15T00:00:00.000Z",
  "is_unlocked": false,
  "seconds_remaining": 15158340,
  "opened_at": null,
  "payload_text": null,
  "payload_json": null,
  "photo_url": null
}
```
*O backend nunca envia `payload_text`, `payload_json`, `photo_upload_id` ou `photo_url` antes de `release_at`.*

---

## 7. Retrospectivas e Rankings Configuráveis

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/retrospectives` | Gera relatório parametrizado do período | `400`, `422` |

Query params:
- `period`: `weekly` | `monthly` | `semiannual` | `annual` | `custom`
- `start`: obrigatório se `period=custom` (`YYYY-MM-DD`)
- `end`: obrigatório se `period=custom` (`YYYY-MM-DD`)
- `ref_date`: opcional (`YYYY-MM-DD`, padrão hoje em UTC)
- `collection_id`: opcional (filtra rankings por uma coleção específica)
- `top_n`: opcional (padrão `5`, máx. `25`)

Response `200`:
```json
{
  "period": "monthly",
  "range": { "start": "2026-12-01", "end": "2026-12-31" },
  "summary": {
    "items_completed": 14,
    "posts_diary": 9,
    "notes_sent": 23,
    "avg_rating_couple": 8.4
  },
  "top_rated": [],
  "biggest_divergences": [],
  "by_collection": [
    {
      "collection_id": "uuid",
      "collection_name": "Melhores piadas do mês",
      "kind": "joke",
      "completed_count": 6,
      "top_items": []
    }
  ]
}
```

---

## 8. Joguinhos (Arquitetura Plugável — Xadrez como 1º motor)

Todos os endpoints são genéricos por `game_type` e `game_id`, delegando validação e estado ao motor registrado em `GAME_ENGINES` (ex.: `"chess"`).

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/games/types` | Lista motores de jogos registrados em `GAME_ENGINES` | `401` |
| `GET` | `/api/v1/games` | Lista partidas (`?game_type=&status=active\|finished&limit=&offset=`) | `401` |
| `POST` | `/api/v1/games` | Cria partida (`game_type`: `"chess"`, `mode`: `live`\|`async`, `config`: `{...}`) | `400`, `422` |
| `GET` | `/api/v1/games/{game_id}` | Estado público retornado por `engine.get_public_state(...)` + metadados | `404` |
| `POST` | `/api/v1/games/{game_id}/moves` | Envia lance genérico (`{"move": {"uci": "e2e4"}}`), valida pelo motor, persiste e faz broadcast WS | `400`, `403`, `404`, `409` |
| `POST` | `/api/v1/games/{game_id}/resign` | Desiste da partida ativa | `403`, `404`, `409` |
| `GET` | `/api/v1/games/{game_id}/moves` | Histórico completo de lances (`game_moves`) | `404` |

---

## 9. Eventos WebSocket (`/ws/v1`)

### Conexão e autenticação
- URL: `wss://<APP_DOMAIN>/ws/v1?token=<access_token>` (alternativa: enviar `{"type":"auth","token":"<access_token>"}` no primeiro frame; sem auth válida em até 5s, o servidor fecha com código `4401`).
- Envelope padrão:
```json
{
  "event": "nome.do.evento",
  "ts": "2026-12-21T12:20:00.000Z",
  "payload": {}
}
```

### Eventos do Cliente -> Servidor
| Evento | Payload | Descrição |
|---|---|---|
| `ping` | `{}` | Keep-alive |
| `game.subscribe` | `{"game_id": "uuid"}` | Inscreve conexão nos updates da partida |
| `game.move` | `{"game_id": "uuid", "move": {"uci": "e2e4"}}` | Submete lance ao vivo via `GAME_ENGINES[game_type]` |

### Eventos do Servidor -> Cliente
| Evento | Payload | Descrição |
|---|---|---|
| `pong` | `{}` | Resposta ao `ping` |
| `post.created` | `{"post_id": "uuid", "kind": "note", "author_role": "partner_b"}` | Novo post/recado no feed |
| `widget.updated` | `{"slot": "latest_any", "post_id": "uuid", "updated_at": "..."}` | Conteúdo do widget atualizado |
| `capsule.unlocked` | `{"capsule_id": "uuid", "title": "..."}` | Notificação quando uma cápsula é aberta após `release_at` |
| `game.moved` | `{"game_id": "uuid", "game_type": "chess", "move_number": 1, "move": {...}, "state": {...}, "status": "active", "turn_user_id": "uuid"}` | Lance validado e persistido |
| `game.finished` | `{"game_id": "uuid", "game_type": "chess", "status": "finished", "winner_user_id": "uuid", "termination_reason": "checkmate"}` | Fim da partida |
| `error` | `{"code": "ILLEGAL_MOVE", "message": "Lance inválido."}` | Erro específico do comando WS |

---

## 10. Datas e Marcos (`/api/v1/milestones`) e Caderno de Lugares (`/api/v1/places`)

| Método | Rota | Descrição | Erros comuns |
|---|---|---|---|
| `GET` | `/api/v1/milestones` | Lista marcos com `days_delta` calculado em UTC | `401` |
| `POST` | `/api/v1/milestones` | Cria marco (`past`, `upcoming`, `recurring_annual`) | `422` |
| `PATCH` | `/api/v1/milestones/{milestone_id}` | Atualiza marco | `404`, `422` |
| `DELETE` | `/api/v1/milestones/{milestone_id}` | Remove marco | `404` |
| `GET` | `/api/v1/places` | Lista lugares (`?status=quero_ir\|fomos&category=&q=`) via `v_place_stats` | `401` |
| `POST` | `/api/v1/places` | Cria lugar (`403` se tentar definir nota/nota textual do outro parceiro) | `403`, `422` |
| `PATCH` | `/api/v1/places/{place_id}` | Atualiza lugar (`403` se tentar alterar nota/notas do outro parceiro) | `403`, `404`, `422` |
| `DELETE` | `/api/v1/places/{place_id}` | Remove lugar | `404` |
