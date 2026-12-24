# Diário — Vida em Conjunto

Aplicativo e site privado **self-hosted** para casais (exatamente 2 usuários), projetado para rodar com baixo consumo de memória (abaixo de 1 GB de RAM) em uma VPS Linux acessível via VPN/Tailscale.

---

## Módulos

- **Autenticação, Perfil e Status do Dia:** 2 usuários fixos (`partner_a` e `partner_b`) criados no bootstrap inicial via `.env`, com Argon2id, JWT, rotação de refresh token, edição de nome exibido, foto de avatar e nota curta de status do dia (expiração diária no fuso `America/Sao_Paulo`).
- **Diário, Recados, Rabiscos, Notas de Voz, Reações e "Neste Dia":** feed cronológico de fotos, textos, recados com fixação rápida no widget (`POST /api/v1/posts/{id}/pin-widget`), comentários, favoritos (`is_favorite`), reações lineares discretas (`heart`, `bookmark`, `quote`), etiquetas `#tag`, caderno de desenho livre (**Rabisco**), notas de voz curtas de até 60s (`expo-av` no app nativo), lembrete **"Neste dia"** e atualização em tempo real via WebSocket (`/ws/v1`).
- **Agenda Unificada:** calendário mensal (`GET /api/v1/calendar`) reunindo compromissos próprios (`calendar_events`), marcos (incluindo aniversários anuais de marcos `past` e `recurring_annual`, exibindo `Aniversário de 1 ano`, `2 anos` e assim por diante), cápsulas do tempo, itens do planejador e lugares em uma única visão.
- **Álbum de Fotos e Modo Slide:** grade editorial mensal com sincronização automática de fotos do Diário e de Lugares, leitura de data via EXIF, etiquetas `#tag`, filtros por tipo (`Fotos`, `Rabiscos`, `Tudo`), `Favoritos`, lugar e busca, visualizador com cruzamento **"Nesse mesmo dia"** e modo **Slide / Memórias**.
- **Estante, Planejador, Sorteador e Favoritos:** coleções padrão e categorias livres criadas pelo casal, notas individuais (`partner_a` e `partner_b` com bloqueio de edição cruzada), média, divergência, resenhas separadas, histórico de alterações, etiquetas `#tag` e filtro de **Favoritos** (`GET /api/v1/items/favorites`).
- **Múltiplas Listas Compartilhadas:** checklist dividida em múltiplas listas personalizáveis (`checklist_lists`) com paleta Papel e Tinta (`#B85D43`, `#4A6B82`, `#C28E36`, `#3D6B4F`, `#6B665E`), lista padrão `Geral` e sincronização em tempo real (`checklist.updated`).
- **Lista de Desejos e Presentes:** ideias para `partner_a`, `partner_b` ou ambos (`both`), com link, faixa de preço, notas e status (`aberto`, `comprado`, `entregue`). Itens com `is_secret = 1` ficam visíveis exclusivamente para o autor e nunca emitem broadcast via WebSocket.
- **Trilha Sonora do Casal:** acervo de músicas marcantes (`soundtrack_tracks`) com artista, link externo, data da memória, nota pessoal e favoritas, sincronizado via `soundtrack.updated`.
- **Diário de Viagens:** consolidação por período (`start_date` a `end_date`) reunindo fotos, entradas do Diário, lugares visitados e lista automática de roteiro e malas em `checklist_lists` (sincronizado via `trips.updated`).
- **Caderno de Lugares:** registro de restaurantes, cafés, parques e viagens (`Quero ir` / `Fomos`) com foto e avaliações individuais.
- **Datas e Marcos:** contadores de dias em `IBM Plex Mono` para datas passadas, futuras e anuais recorrentes, refletidos também como aniversários anuais na Agenda.
- **Cápsula do Tempo:** mensagens, fotos e notas de voz lacradas até `release_at`, com mascaramento estrito no backend (`v_time_capsules_public` e bloqueio `403 CAPSULE_LOCKED` para imagens e áudios antes da abertura).
- **Edições (Retrospectivas), Caderno do Ano e Arquivo Legível:** relatórios sob demanda (`weekly`, `monthly`, `semiannual`, `annual`, `custom`) com resumo de fotos, marcos e cápsulas, linha do tempo semanal, notas mais altas, maiores divergências, exportação HTML imprimível do **Caderno do Ano** (`GET /api/v1/retrospectives/year-book/{year}`) e exportação legível `.zip` (`GET /api/v1/export/archive.zip`) contendo arquivos `.md` e mídias liberadas (excluindo cápsulas lacradas e desejos secretos do outro parceiro).
- **Joguinhos Plugáveis (11 jogos):** arquitetura baseada em `GameEngine` e `GAME_ENGINES` (sem adição de novos jogos na Fase 15):
  - **Jogos do Dia e Cooperativos:** **Termo**, **Palavras Cruzadas** (`5x5`, `7x7` e `9x9`) e **Sudoku** (lápis, desfazer e dicas).
  - **Competitivos (por turno e ao vivo):** **Xadrez**, **Dama**, **Jogo da Velha**, **Batalha Naval**, **Quiz**, **Forca**, **Stop** (síncrono com categorias customizáveis) e **Desenho e Adivinha** (em tempo real com ocultação da palavra secreta).
- **Etiquetas Transversais, Busca Global e Cache Leve Offline:** etiquetas `#tag` compartilhadas entre `post`, `photo` e `item` (`/api/v1/tags`), busca unificada em Diário, Fotos, Estante, Lugares e Marcos (`GET /api/v1/search?q=&tag=`) e cache local de leitura para uso intermitente sem conexão.
- **Widgets Nativos Android e `ntfy` Opcional:** `CoupleNoteWidget` e `MilestonesWidget` via `react-native-android-widget`, além de notificações discretas opcionais via `ntfy` self-hosted.

---

## Navegação

- **Desktop / Web:** barra superior com 7 abas principais (`Diário`, `Fotos`, `Estante`, `Lista`, `Agenda`, `Cápsulas`, `Jogos`) mais o botão **`MAIS`**, que abre modal com `Lugares`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Viagens` e `Perfil`.
- **Mobile:** 4 abas primárias (`Diário`, `Estante`, `Jogos`, `Cápsulas`) mais o menu `Mais` (`Agenda`, `Fotos`, `Lista`, `Lugares`, `Viagens`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Perfil`).

---

## Arquitetura e Design

- **Backend:** Python 3.12, FastAPI, WebSockets (`/ws/v1`), `Pillow` (WebP, thumbnail, leitura de data EXIF e strip de metadados), `python-chess`.
- **Banco de Dados:** SQLite em modo WAL (`/data/app.db`) com migrações versionadas (`backend/migrations/001` a `016`) e uploads locais em `/data/uploads` (incluindo `/data/uploads/audio`). Sem Postgres, sem Redis e sem ORM pesado.
- **Frontend:** Expo SDK 52 / React Native (Android e Expo Web) com `expo-av`, `expo-file-system`, `expo-updates` (OTA) e tema claro único **Papel e Tinta** (`#F7F4EE`, `#FFFDFA`, `#E2DBD0`, `#1F1E1C`, `#6B665E`, `#B85D43`, parceiros `#4A6B82` e `#C28E36`), tipografia `Newsreader`, `Inter` e `IBM Plex Mono`, ícones `lucide-react-native` (`strokeWidth={1.5}`) e assets `icon.png`, `adaptive-icon.png` e `splash.png`.
- **Proxy e Deploy:** Caddy + Docker Compose ou Podman Compose.

Documentação técnica:
- [docs/01-architecture.md](docs/01-architecture.md) — arquitetura, fluxos, jogos e segurança
- [docs/02-database-schema.md](docs/02-database-schema.md) — migrações `001` a `016`, tabelas, views e triggers
- [docs/03-api-contracts.md](docs/03-api-contracts.md) — todos os endpoints REST e eventos WebSocket
- [docs/04-roadmap.md](docs/04-roadmap.md) — evolução real das Fases 1 a 15
- [docs/05-design-system.md](docs/05-design-system.md) — identidade visual Papel e Tinta, navegação e proibições
- [AGENT.md](AGENT.md) — regras de governança
- [AGENTS.md](AGENTS.md) — fluxo de release automatizado

---

## Como subir (Docker Compose / Podman Compose)

1. Copie o arquivo de exemplo e configure segredos e credenciais do casal:

```bash
cp .env.example .env
```

2. Gere um `JWT_SECRET_KEY` forte (`openssl rand -hex 32`) e defina `PARTNER_A_*` e `PARTNER_B_*` no `.env`.

3. Suba os serviços:

```bash
docker compose up -d --build
# ou com Podman:
podman compose up -d --build
```

4. Verifique a saúde da API:

```bash
curl http://localhost/api/v1/health
```

> Exponha a instância preferencialmente em rede privada Tailscale/WireGuard ou com TLS configurado via `APP_DOMAIN`. Nunca commite `.env` nem `data/`.

---

## Frontend (Expo Web, APK Android e OTA)

1. Configure a URL da API em `mobile/.env` a partir de `mobile/.env.example` e instale as dependências:

```bash
cd mobile
npm install
```

2. **Build estático para Web (Expo Web):**

```bash
npx expo export --platform web
```

3. **APK Android com widgets nativos e `expo-av`:**

```bash
cd mobile
EXPO_PUBLIC_API_URL=https://SEU-HOST-PRIVADO/diario npx eas-cli build --platform android --profile preview
```

4. **Atualizações OTA via `expo-updates`:**

```bash
cd mobile
EXPO_PUBLIC_API_URL=https://SEU-HOST-PRIVADO/diario npx eas-cli update --branch preview --message "Resumo da atualização"
```

Regra prática:
- **Use `eas update` (OTA):** mudanças em telas, textos, tokens visuais, jogos ou lógica TypeScript/JS.
- **Gere novo `eas build` (APK):** inclusão ou atualização de bibliotecas nativas (como `expo-av` e permissão de microfone para notas de voz), mudanças em `app.json`, widgets nativos (`CoupleNoteWidget` e `MilestonesWidget`) ou troca de `version`.

5. **Script unificado de release (`scripts/deploy-release.sh`):**

Executa `pytest`, `ruff`, `tsc`, exporta o Expo Web, sincroniza com o servidor, atualiza a API e publica OTA no branch `preview` (lendo variáveis opcionais de `~/.config/diario-release.env`):

```bash
./scripts/deploy-release.sh "Resumo curto do release"
# Flags opcionais: --skip-api | --skip-ota
```

---

## Notificações via `ntfy` (Opcional / Self-Hosted)

O `compose.yaml` inclui o perfil opcional `ntfy` para notificações discretas sem serviços externos:

```bash
docker compose --profile ntfy up -d
```

Configure no `.env`:

```env
NTFY_ENABLED=true
NTFY_URL=http://127.0.0.1:2586
NTFY_TOPIC=diario-casal
NTFY_TOKEN=
```

---

## Backup Atômico (SQLite WAL + Uploads) e Exportação Legível

Nunca copie `app.db` manualmente com `cp` enquanto a API estiver ativa. Use `scripts/backup.sh` (executa `sqlite3 .backup`, valida com `PRAGMA integrity_check;` e compacta `/data/uploads`):

```bash
chmod +x scripts/backup.sh
DATA_DIR=./data BACKUP_DIR=./backups BACKUP_RETENTION_DAYS=30 ./scripts/backup.sh
```

Para agendamento diário via `cron` (às 03:30):

```cron
30 3 * * * cd /caminho/para/o/projeto && DATA_DIR=./data BACKUP_DIR=./backups BACKUP_RETENTION_DAYS=30 ./scripts/backup.sh >> ./backups/backup.log 2>&1
```

Para levar uma cópia legível das memórias (fora do formato SQLite), a API disponibiliza `GET /api/v1/export/archive.zip`, gerando arquivos Markdown (`.md`) acompanhados de fotos e áudios liberados, sem incluir cápsulas lacradas nem desejos secretos do outro parceiro.

---

## Testes e Validação Local

```bash
# Backend
cd backend
.venv/bin/pytest -v
.venv/bin/ruff check .

# Frontend
export PATH="$HOME/.local/bin:$PATH"
cd mobile
npx tsc --noEmit
npx expo export --platform web
```
