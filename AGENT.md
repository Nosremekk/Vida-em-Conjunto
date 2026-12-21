# AGENT.md — Regras de Governança e Anti-Alucinação

Este documento é a **fonte primária de regras** para qualquer agente de IA (ou desenvolvedor humano) trabalhando neste repositório. Antes de escrever, alterar ou remover qualquer código, leia este arquivo e os documentos em `docs/`.

---

## 1. Fonte Única da Verdade

Antes de implementar qualquer funcionalidade, consulte o documento correspondente:

| Tema | Documento obrigatório |
|---|---|
| Arquitetura, fluxos, sync de widgets e trade-offs | `docs/01-architecture.md` |
| Tabelas, colunas, índices, FKs, constraints e JSON schemas | `docs/02-database-schema.md` |
| Endpoints REST, payloads, erros e eventos WebSocket | `docs/03-api-contracts.md` |
| Ordem de entrega, escopo de cada fase e testes | `docs/04-roadmap.md` |
| Tokens de cor, tipografia, componentes e proibições visuais | `docs/05-design-system.md` |

### Regras anti-alucinação (inegociáveis)
1. **Não invente tabelas, colunas, enums ou views** que não estejam em `docs/02-database-schema.md`.
2. **Não invente endpoints REST ou eventos WebSocket** que não estejam em `docs/03-api-contracts.md`.
3. **Não adicione serviços externos pagos, bancos adicionais ou brokers** (proibido Postgres, Redis, RabbitMQ, Firebase Storage, S3, ORMs pesados).
4. **Não ultrapasse o orçamento de memória** de ~1 GB de RAM em execução para toda a stack.
5. **Se uma mudança exigir desvio de contrato ou schema**, pare, atualize primeiro o documento Markdown correspondente, explique o trade-off e somente depois altere o código.
6. **Não misture fases**: implemente apenas o escopo da fase ativa em `docs/04-roadmap.md`.
7. **Sem caminhos ou IPs pessoais hardcoded**: tudo relativo a variáveis de ambiente definidas em `.env.example` (ex.: `/data/app.db`, `/data/uploads`).

---

## 2. Estrutura de Diretórios Esperada

```text
.
├── AGENT.md
├── compose.yaml
├── .env.example
├── .gitignore
├── Caddyfile
├── docs/
│   ├── 01-architecture.md
│   ├── 02-database-schema.md
│   ├── 03-api-contracts.md
│   ├── 04-roadmap.md
│   └── 05-design-system.md
├── backend/
│   ├── pyproject.toml
│   ├── Dockerfile
│   ├── migrations/
│   │   └── 001_initial.sql
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── security.py
│   │   ├── ws_manager.py
│   │   ├── repositories/
│   │   ├── schemas/
│   │   ├── routers/
│   │   └── services/
│   └── tests/
├── mobile/
│   ├── package.json
│   ├── app.json
│   ├── src/
│   │   ├── theme/
│   │   ├── api/
│   │   ├── components/
│   │   ├── screens/
│   │   ├── hooks/
│   │   ├── widgets/
│   │   └── utils/
│   └── __tests__/
└── scripts/
    └── backup.sh
```

Não crie pastas paralelas redundantes nem coloque lógica de negócio dentro de routers HTTP ou componentes visuais.

---

## 3. Convenções de Código

### Backend (Python 3.12 + FastAPI)
- Tipagem estática obrigatória em funções públicas (`from __future__ import annotations`, Pydantic v2 para entrada/saída).
- **SQL explícito parametrizado** (`?`) dentro de `backend/app/repositories/`. Proibido interpolar strings em queries SQL.
- Routers apenas validam entrada, checam autenticação, chamam services/repositories e devolvem modelos Pydantic.
- Formatação e lint: `ruff` (regras padrão + isort) e testes com `pytest`.
- Datas sempre em **ISO-8601 UTC** (`YYYY-MM-DDTHH:MM:SS.fffZ`). Conversão para fuso local ocorre apenas no frontend.
- Identificadores primários (`id`) em **UUIDv4** (texto) para entidades principais; `INTEGER PRIMARY KEY AUTOINCREMENT` apenas para tabelas de log/sequência (`collection_item_history`, `game_moves`, `schema_migrations`).
- Imagens processadas exclusivamente via `Pillow` antes de salvar em `/data/uploads` (remover metadados EXIF sensíveis como GPS, gerar versão principal comprimida em WebP e miniatura).

### Frontend (Expo / React Native + TypeScript)
- `strict: true` no `tsconfig.json`. Proibido `any` sem justificativa em comentário.
- Sem chamadas `fetch` espalhadas em telas: centralizar em `mobile/src/api/`.
- Tokens de cor, fonte, espaçamento e borda devem vir exclusivamente de `mobile/src/theme/` (espelhando `docs/05-design-system.md`).
- Componentes compatíveis com Android e Expo Web (isolar APIs nativas de widget em `mobile/src/widgets/` com fallback seguro na web).

---

## 4. Regras de Banco de Dados (SQLite WAL)

1. Toda conexão DEVE executar os PRAGMAs obrigatórios na inicialização:
   - `PRAGMA journal_mode = WAL;`
   - `PRAGMA synchronous = NORMAL;`
   - `PRAGMA foreign_keys = ON;`
   - `PRAGMA busy_timeout = 5000;`
2. **Migrações versionadas**: arquivos SQL sequenciais (`001_initial.sql`, `002_...sql`) aplicados na subida da aplicação e registrados em `schema_migrations`. Nunca edite uma migração já aplicada; crie uma nova.
3. **Sem ORM pesado**: SQL explícito com `sqlite3` (ou `aiosqlite` como wrapper leve se necessário), mantendo transações curtas para evitar locks.
4. **Backup atômico obrigatório**: nunca copie `app.db` com `cp` enquanto o servidor escreve. Use sempre `sqlite3 /data/app.db ".backup '/backups/app-YYYYMMDD-HHMMSS.db'"` (ou API nativa `Connection.backup()` em Python) e compacte `/data/uploads` separadamente.
5. **Limite de 2 usuários**: o banco e o serviço de setup devem garantir no máximo 2 registros em `users` (`partner_a` e `partner_b`).

---

## 5. Regras de Segurança e Privacidade

1. **Segredos e `.env`**:
   - Nunca commitar `.env`, bancos `.db`, `-wal`, `-shm`, uploads ou chaves.
   - Todo segredo (`JWT_SECRET_KEY`, senhas iniciais de setup, etc.) vem de variáveis de ambiente.
   - Use senhas com hash `argon2id` ou `bcrypt`. Nunca armazene senha ou refresh token em texto puro (armazene apenas o hash SHA-256 do refresh token).
2. **Cápsula do Tempo (regra crítica — falha grave se violada)**:
   - O backend **NUNCA** pode retornar `payload_text`, `payload_json` ou `photo_upload_id` (nem URL de download da foto) quando `release_at > now_utc`.
   - O endpoint de download de upload (`/api/v1/uploads/{id}`) **DEVE** verificar se o arquivo pertence a uma cápsula ainda fechada; se sim, responder `403 Forbidden`.
   - A contagem regressiva é calculada no backend com hora UTC real; nunca confie no relógio do cliente.
3. **Uploads seguros**:
   - Validar magic bytes / abertura real pelo `Pillow` (não confiar apenas na extensão ou `Content-Type`).
   - Gerar nome de arquivo aleatório (UUID) no disco; nunca usar o `filename` enviado pelo usuário no caminho do sistema de arquivos.
   - Limitar tamanho máximo de upload via variável de ambiente (`MAX_UPLOAD_MB`, padrão `10`).
4. **WebSockets autenticados**:
   - Validar JWT antes de aceitar/manter a sessão WebSocket. Recusar conexões não autenticadas com código `4401`.
5. **Xadrez**:
   - Todo lance recebido via REST ou WebSocket DEVE ser validado no backend usando `python-chess` (turno correto, legalidade do lance, atualização de `FEN`, `PGN`, xeque-mate/empate).

---

## 6. Regra Obrigatória de Aderência Visual

Toda interface (Android, Expo Web e widgets de tela inicial) **DEVE** seguir estritamente `docs/05-design-system.md`:

- Estética **Editorial / Analógica / Papel & Tinta**.
- **Proibido** usar emojis em menus, botões, abas, cabeçalhos, tags ou estados vazios.
- **Proibido** usar gradientes em botões, cards ou fundos principais.
- **Proibido** usar sombras pesadas ou efeito glassmorphism/blur decorativo. Use bordas `1px` e respiro.
- **Proibido** usar ícones de brilho/estrelinha (`Sparkles`, `Wand`, etc.). Use apenas ícones lineares `lucide-react-native` com `strokeWidth={1.5}`.
- Tipografia exata: serifada para títulos/resenhas/diário, sans-serif neutra para UI, monoespaçada para datas/notas/contadores.
- Cores de identificação dos parceiros (`partner_a` e `partner_b`) apenas nos tons sóbrios definidos no design system.

---

## 7. Checklist Obrigatório Antes de Encerrar Qualquer Tarefa

Antes de finalizar uma tarefa e responder ao usuário, verifique:

- [ ] Nenhum arquivo fora do escopo da tarefa/fase foi alterado sem motivo.
- [ ] Nenhuma tabela, coluna ou enum foi criado fora de `docs/02-database-schema.md`.
- [ ] Nenhuma rota REST ou evento WS foi criado fora de `docs/03-api-contracts.md`.
- [ ] Testes automatizados relevantes foram executados e passaram (`pytest` no backend; `tsc --noEmit` / testes no frontend).
- [ ] Regra de ocultação da Cápsula do Tempo (payload + upload) foi verificada caso a tarefa toque em cápsulas ou uploads.
- [ ] Nenhum segredo, `.env`, arquivo em `/data` ou IP pessoal entrou no `git status` / `git diff`.
- [ ] Qualquer tela/componente alterado respeita `docs/05-design-system.md` (zero emojis na UI, zero gradientes, zero sombras pesadas, `strokeWidth={1.5}`).
- [ ] Documentação atualizada caso alguma decisão técnica tenha mudado.

---

## Fluxo de Release

Ao finalizar e validar qualquer entrega neste repositório:

1. **Commit e push:** faça o commit das alterações (sem tokens, `.env` ou segredos) e envie para `origin/main`.
2. **Release automatizado:** execute `./scripts/deploy-release.sh "<mensagem curta do release>"` carregando `~/.config/diario-release.env` (se o arquivo existir) para publicar o bundle Web na `lectoria-vps`, atualizar a API via `sudo /srv/nosreme/vida-em-conjunto/deploy-local/update-api.sh` (já configurado com `NOPASSWD` no `sudoers`) e disparar o OTA no branch `preview`.
3. **Alteração apenas no frontend (`mobile/`, sem mudança no `backend/`):** use a flag `--skip-api`.
4. **Alteração com módulos nativos** (novo widget, biblioteca nativa ou mudanças de permissão/manifesto no `app.json`): rode o deploy normalmente (Web/API) e avise explicitamente ao final que será necessário executar `eas build --profile preview --platform android` manualmente para ativar a mudança nativa.
5. **Segredos:** nunca faça hardcode de `EXPO_TOKEN` ou quaisquer segredos em scripts, código ou commits.
