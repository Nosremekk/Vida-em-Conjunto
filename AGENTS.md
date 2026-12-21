# Instruções para Agentes — Vida em Conjunto

As regras completas de arquitetura, banco de dados, contratos de API, segurança e design system estão em [AGENT.md](AGENT.md) e na pasta `docs/`.

---

## Fluxo de Release

Ao finalizar e validar qualquer entrega neste repositório:

1. **Commit e push:** faça o commit das alterações (sem tokens, `.env` ou segredos) e envie para `origin/main`.
2. **Release automatizado:** execute `./scripts/deploy-release.sh "<mensagem curta do release>"` carregando `~/.config/diario-release.env` (se o arquivo existir) para publicar o bundle Web na `lectoria-vps`, atualizar a API via `sudo /srv/nosreme/vida-em-conjunto/deploy-local/update-api.sh` (já configurado com `NOPASSWD` no `sudoers`) e disparar o OTA no branch `preview`.
3. **Alteração apenas no frontend (`mobile/`, sem mudança no `backend/`):** use a flag `--skip-api`.
4. **Alteração com módulos nativos** (novo widget, biblioteca nativa ou mudanças de permissão/manifesto no `app.json`): rode o deploy normalmente (Web/API) e avise explicitamente ao final que será necessário executar `eas build --profile preview --platform android` manualmente para ativar a mudança nativa.
5. **Segredos:** nunca faça hardcode de `EXPO_TOKEN` ou quaisquer segredos em scripts, código ou commits.
