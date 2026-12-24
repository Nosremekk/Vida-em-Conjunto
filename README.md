# Diário — Vida em Conjunto

Aplicativo e site privado **self-hosted** para casais (exatamente 2 usuários), projetado para rodar com baixo consumo de memória (`< 1 GB` de RAM) em uma VPS Linux acessível via VPN/Tailscale.

---

## Módulos

- **Autenticação, Perfil e Status do Dia:** 2 usuários fixos (`partner_a` e `partner_b`) criados no bootstrap inicial via `.env`, com Argon2id, JWT, rotação de refresh token, edição de nome exibido, foto de avatar e nota curta de status do dia.
- **Diário, Recados, Rabiscos e "Neste Dia":** feed cronológico de fotos, textos de diário e recados curtos com edição inline, comentários, caderno de desenho livre (**Rabisco** em 4 cores com envio para o feed e widget), lembrete **"Neste dia"** (mesma data de anos anteriores) e atualização em tempo real via WebSocket (`/ws/v1`).
- **Álbum de Fotos e Modo Slide:** grade editorial mensal com sincronização automática de fotos do Diário e Lugares, extração de data via EXIF, filtros por tipo (`Fotos`, `Rabiscos`, `Tudo`), `Favoritos`, lugar e busca, visualizador com cruzamento **"Nesse mesmo dia"** (diário, marcos, lugares e cápsulas) e modo **Slide / Memórias**.
- **Estante, Planejador, Sorteador e Favoritos:** coleções padrão (Filmes, Séries, Livros, Álbuns) e categorias livres criadas pelo casal, notas individuais (`partner_a` e `partner_b` com bloqueio de edição cruzada), média, divergência, resenhas separadas, filtro de **Favoritos** e botão **Sortear** para itens planejados.
- **Caderno de Lugares e Lista Compartilhada:** registro de restaurantes, cafés, parques e viagens (`Quero ir` / `Fomos`) com foto e avaliações; checklist compartilhada (**Lista**) com marcação rápida e limpeza de itens concluídos.
- **Datas e Marcos:** contadores de dias em `IBM Plex Mono` para datas passadas, futuras e anuais recorrentes, com cartão de contagem principal em destaque no topo.
- **Cápsula do Tempo:** cartas e fotos lacradas até uma data futura (`release_at`), com mascaramento estrito no backend (`v_time_capsules_public` e bloqueio `403` no endpoint de uploads até a abertura).
- **Edições (Retrospectivas) e Caderno do Ano:** agregações SQL sob demanda por período (`semanal`, `mensal`, `semestral`, `anual` ou intervalo customizado) com resumo de fotos e marcos, linha do tempo semanal, notas mais altas, maiores divergências e exportação imprimível do **Caderno do Ano** (HTML).
- **Joguinhos Plugáveis (10 jogos):** arquitetura baseada em `GameEngine` e `GAME_ENGINES` (sem rotas ou tabelas dedicadas por jogo):
  - **Jogos do Dia (com sequência):** **Termo** (diário e livre) e **Palavras Cruzadas** (diária e livre em `5×5`, `7×7` e `9×9`).
  - **Cooperativo:** **Sudoku** (modo lápis/notas, desfazer e dicas limitadas).
  - **Competitivos (por turno e ao vivo):** **Xadrez**, **Dama**, **Jogo da Velha**, **Batalha Naval**, **Quiz**, **Forca** e **Stop** (síncrono via WebSocket com sala de espera, categorias customizáveis, cronômetro e conferência interativa).
- **Busca Global e Modo Offline Leve:** busca unificada em Diário, Estante, Lugares e Marcos (`GET /api/v1/search`), pull-to-refresh nas listas e cache local de leitura quando sem conexão.
- **Widgets Nativos Android e Notificações `ntfy`:** `CoupleNoteWidget` (último recado, foto ou rabisco) e `MilestonesWidget` (contagem de marcos) via `react-native-android-widget`, além de notificações discretas opcionais via `ntfy` self-hosted.

---

## Arquitetura e Design

- **Backend:** Python 3.12, FastAPI, WebSockets (`/ws/v1`), `Pillow` (WebP, thumbnail, leitura de data EXIF e remoção de metadados sensíveis), `python-chess`.
- **Banco de Dados:** SQLite em modo WAL (`/data/app.db`) com migrações versionadas (`backend/migrations/001` a `007`) e uploads locais em `/data/uploads`. Sem Postgres, sem Redis e sem ORM pesado.
- **Frontend:** Expo (SDK 52) / React Native (Android com widgets nativos + Expo Web) usando exclusivamente o tema claro editorial **Papel e Tinta** (`#F7F4EE`, `#FFFDFA`, `#E2DBD0`, `#1F1E1C`, `#6B665E`, `#B85D43`), tipografia `Newsreader`, `Inter` e `IBM Plex Mono`, ícones lineares `lucide-react-native` (`strokeWidth={1.5}`) e sem UI kits prontos.
- **Proxy / Deploy:** Caddy + Docker Compose ou Podman Compose.

Consulte a documentação completa em:
- [AGENT.md](AGENT.md) — regras de governança e desenvolvimento
- [AGENTS.md](AGENTS.md) — fluxo de release automatizado
- [docs/01-architecture.md](docs/01-architecture.md) — arquitetura, fluxos e trade-offs
- [docs/02-database-schema.md](docs/02-database-schema.md) — schema SQLite WAL e JSON schemas
- [docs/03-api-contracts.md](docs/03-api-contracts.md) — contratos REST e WebSocket
- [docs/04-roadmap.md](docs/04-roadmap.md) — fases de implementação
- [docs/05-design-system.md](docs/05-design-system.md) — tokens visuais Papel e Tinta

---

## Como subir (Docker Compose / Podman Compose)

1. Copie o arquivo de exemplo e ajuste segredos e credenciais do casal:

```bash
cp .env.example .env
```

2. Gere um `JWT_SECRET_KEY` forte (`openssl rand -hex 32`) e preencha `PARTNER_A_*` e `PARTNER_B_*` no `.env`.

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

> **Recomendação de rede:** exponha a instância apenas na sua rede privada Tailscale/WireGuard ou configure um domínio com TLS no `APP_DOMAIN` do `.env`. Nunca commite o arquivo `.env` nem a pasta `data/`.

---

## Frontend (Expo Web, APK Android e OTA)

1. Configure a URL da API em `mobile/.env`:

```bash
cp mobile/.env.example mobile/.env
```

2. Instale as dependências:

```bash
cd mobile
npm install
```

3. **Build estático para Web (Expo Web):**

```bash
npx expo export --platform web
```

O bundle gerado em `mobile/dist/` pode ser servido diretamente pelo Caddy (suporta subcaminho via `EXPO_PUBLIC_BASE_URL` em `mobile/app.config.js`).

4. **APK Android com widgets nativos (`mobile/eas.json` já configurado):**

```bash
cd mobile
EXPO_PUBLIC_API_URL=https://SEU-HOST-TAILSCALE/diario npx eas-cli build --platform android --profile preview

# Ou build local (requer Android SDK + JDK 17):
EXPO_PUBLIC_API_URL=https://SEU-HOST-TAILSCALE/diario npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

5. **Atualizações OTA via EAS Update (`expo-updates`):**

Após instalar o APK gerado com `expo-updates`, alterações em telas, textos, cores, jogos e consumo de API podem ser enviadas direto para o celular sem gerar novo APK:

```bash
cd mobile
EXPO_PUBLIC_API_URL=https://SEU-HOST-TAILSCALE/diario npx eas-cli update --branch preview --message "Descrição da atualização"
```

Regra prática:
- **Use `eas update` (OTA):** mudanças em telas, textos, tokens visuais, jogos ou lógica TypeScript/JS.
- **Gere novo `eas build` (APK):** inclusão ou atualização de bibliotecas nativas, alterações em `app.json` (ícone, splash screen, permissões ou plugins), mudanças nos widgets nativos (`CoupleNoteWidget` / `MilestonesWidget`) ou troca de `version` (`runtimeVersion`).

6. **Script unificado de release (`scripts/deploy-release.sh`):**

Executa `pytest`, `ruff`, `tsc`, exporta o Expo Web, sincroniza com a VPS, atualiza o container da API e publica o OTA no branch `preview` (carregando `~/.config/diario-release.env` se existir):

```bash
./scripts/deploy-release.sh "Resumo curto do release"
# Flags opcionais: --skip-api | --skip-ota
```

---

## Notificações Discretas via `ntfy` (Opcional / Self-Hosted)

O `compose.yaml` inclui um serviço opcional `ntfy` sob o perfil `ntfy` (`mem_limit: 64m`, escutando em `127.0.0.1:2586`), sem depender de Firebase ou serviços externos:

```bash
docker compose --profile ntfy up -d
```

Para ativar na API, defina no `.env`:

```env
NTFY_URL=http://127.0.0.1:2586
NTFY_TOPIC=diario-casal
NTFY_TOKEN=
```

Teste manual via `curl`:

```bash
curl -H "Title: Teste Diario" -d "Ping do ntfy funcionando." http://127.0.0.1:2586/diario-casal
```

---

## Backup Atômico (SQLite WAL + Uploads)

Nunca copie `app.db` manualmente com `cp` enquanto a API estiver ativa. Utilize `scripts/backup.sh`, que executa `sqlite3 .backup`, valida com `PRAGMA integrity_check;` e compacta `/data/uploads`:

```bash
chmod +x scripts/backup.sh
DATA_DIR=./data BACKUP_DIR=./backups BACKUP_RETENTION_DAYS=30 ./scripts/backup.sh
```

### Agendamento via `cron` (diário às 03:30)

```cron
30 3 * * * cd /caminho/para/o/projeto && DATA_DIR=./data BACKUP_DIR=./backups BACKUP_RETENTION_DAYS=30 ./scripts/backup.sh >> ./backups/backup.log 2>&1
```

### Agendamento via `systemd` timer (exemplo)

Crie `/etc/systemd/system/diario-backup.service` executando `/caminho/para/o/projeto/scripts/backup.sh` e um `.timer` com `OnCalendar=*-*-* 03:30:00` e `Persistent=true`.

---

## Testes e Validação Local

```bash
# Backend
cd backend
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/pytest -v
.venv/bin/ruff check .

# Frontend
cd mobile
npx tsc --noEmit
npx expo export --platform web
```
