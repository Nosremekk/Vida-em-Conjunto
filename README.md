# Diário — Vida em Conjunto

Aplicativo e site privado **self-hosted** para casais (exatamente 2 usuários), projetado para rodar com baixo consumo de memória (`< 1 GB` de RAM) em uma VPS Linux acessível via VPN/Tailscale.

---

## Módulos

- **Autenticação e Perfil:** 2 usuários fixos (`partner_a` e `partner_b`) criados no bootstrap inicial via `.env`, com Argon2id, JWT, rotação de refresh token, edição de nome exibido e foto de avatar.
- **Estante, Coleções Dinâmicas, Planejador e Sorteador:** coleções padrão (Filmes, Séries, Livros, Álbuns) e categorias livres criadas pelo casal, notas individuais, média, divergência, resenhas separadas e botão **Sortear** para itens planejados.
- **Caderno de Lugares e Datas/Marcos:** registro de restaurantes, cafés, parques e viagens (`Quero ir` / `Fomos`) com notas individuais e contadores de dias em fonte monoespaçada para marcos passados, futuros e anuais.
- **Diário, Recados e Widgets:** feed fotográfico, recados curtos com envio para o widget nativo Android (`react-native-android-widget`), comentários, WebSocket em tempo real e notificações discretas opcionais via `ntfy` self-hosted.
- **Cápsula do Tempo:** cartas e fotos lacradas até uma data futura (`release_at`), com mascaramento estrito no backend (`v_time_capsules_public` + bloqueio `403` no endpoint de uploads).
- **Retrospectivas:** agregações SQL sob demanda por período (`semanal`, `mensal`, `semestral`, `anual` ou intervalo customizado).
- **Joguinhos Plugáveis:** arquitetura baseada em `GameEngine` e `GAME_ENGINES` com 5 jogos integrados: **Xadrez**, **Jogo da Velha**, **Ligar 4**, **Dama** e **Quiz do Casal**.

---

## Arquitetura

- **Backend:** Python 3.12, FastAPI, WebSockets (`/ws/v1`), `Pillow` (WebP + thumbnail + remoção de EXIF), `python-chess`.
- **Banco de Dados:** SQLite em modo WAL (`/data/app.db`) + uploads locais (`/data/uploads`). Sem Postgres, sem Redis, sem ORM pesado.
- **Frontend:** Expo / React Native (Android com widget nativo + Expo Web) com estética editorial **Papel & Tinta** (sem UI kits prontos).
- **Proxy / Deploy:** Caddy + Docker Compose ou Podman Compose.

Consulte a documentação completa em:
- [AGENT.md](AGENT.md) — regras de governança e desenvolvimento
- [docs/01-architecture.md](docs/01-architecture.md) — arquitetura, fluxos e trade-offs
- [docs/02-database-schema.md](docs/02-database-schema.md) — schema SQLite WAL e JSON schemas
- [docs/03-api-contracts.md](docs/03-api-contracts.md) — contratos REST e WebSocket
- [docs/04-roadmap.md](docs/04-roadmap.md) — fases de implementação
- [docs/05-design-system.md](docs/05-design-system.md) — tokens visuais Papel & Tinta

---

## Como subir (Docker Compose / Podman Compose)

1. Copie o arquivo de exemplo e ajuste segredos e credenciais do casal:

```bash
cp .env.example .env
```

2. Gere um `JWT_SECRET_KEY` forte (ex.: `openssl rand -hex 32`) e preencha `PARTNER_A_*` e `PARTNER_B_*` no `.env`.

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

## Frontend (Expo Web e APK Android)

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

O bundle gerado em `mobile/dist/` pode ser servido diretamente pelo Caddy.

4. **APK Android com widget nativo (`mobile/eas.json` já configurado):**

```bash
cd mobile
# Defina a URL da sua VPS/Tailscale antes do build:
EXPO_PUBLIC_API_URL=https://SEU-HOST-TAILSCALE/diario npx eas-cli build --platform android --profile preview

# Ou build local (requer Android SDK + JDK 17):
EXPO_PUBLIC_API_URL=https://SEU-HOST-TAILSCALE/diario npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

5. **Atualizações OTA via EAS Update (`expo-updates`):**

Após gerar e instalar um APK com `expo-updates` configurado, atualizações de telas, textos, cores e lógica TypeScript/JS podem ser enviadas diretamente para o celular sem gerar um novo APK:

```bash
cd mobile
EXPO_PUBLIC_API_URL=https://SEU-HOST-TAILSCALE/diario npx eas-cli update --branch preview --message "Descrição da atualização"
```

Regra prática:
- **Use `eas update` (OTA):** mudanças em telas, textos, tokens visuais, componentes JS/TS ou consumo de API.
- **Gere novo `eas build` (APK):** inclusão/atualização de bibliotecas nativas, alterações em `app.json` (permissões/plugins), mudanças no widget nativo `CoupleNoteWidget` ou troca de `version` (`runtimeVersion`).

6. **Script unificado de release (`scripts/deploy-release.sh`):**

Roda `pytest`, `ruff`, `tsc`, exporta o Expo Web, envia para a VPS, atualiza a API e dispara o OTA (se `EXPO_TOKEN` estiver definido):

```bash
EXPO_TOKEN="SEU_TOKEN" ./scripts/deploy-release.sh --message "feat: melhorias"
# Flags opcionais: --skip-api | --skip-ota
```

---

## Notificações Discretas via `ntfy` (Opcional / Self-Hosted)

O `compose.yaml` inclui um serviço opcional `ntfy` sob o perfil `ntfy` (`mem_limit: 64m`, escutando em `127.0.0.1:2586`), sem depender de Firebase ou serviços externos:

```bash
docker compose --profile ntfy up -d
```

Para ativar na API, defina no `.env` (na VPS via Tailscale, aponte para o container local ou `http://127.0.0.1:2586`):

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

Nunca copie `app.db` manualmente com `cp` enquanto a API estiver ativa. Utilize `scripts/backup.sh`, que usa `sqlite3 .backup` + `PRAGMA integrity_check;` e compacta `/data/uploads`:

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

## Testes Locais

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
