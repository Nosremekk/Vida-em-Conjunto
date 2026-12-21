# 05 — Design System (Editorial / Analógica / Papel & Tinta)

Este documento define a **identidade visual obrigatória** do aplicativo (Android, Expo Web e widgets nativos). O objetivo é evocar um **diário impresso, fichas catalográficas e revista independente** — jamais um template SaaS genérico de IA.

---

## 1. Tokens de Cor

### Tema Claro (padrão)
| Token | Hex | Uso |
|---|---|---|
| `bg` | `#F7F4EE` | Fundo global (papel quente) |
| `surface` | `#FFFDFA` | Cards, fichas catalográficas, modais e widgets claros |
| `surfaceMuted` | `#EFEAE0` | Cabeçalhos de tabela, tags discretas, fundo de inputs |
| `border` | `#E2DBD0` | Bordas finas `1px` e divisórias horizontais |
| `borderStrong` | `#CFC5B6` | Estado focado/ativo de inputs e abas |
| `textPrimary` | `#1F1E1C` | Títulos, corpo de texto e conteúdo principal (tinta carvão) |
| `textSecondary` | `#6B665E` | Metadados, legendas, rótulos de campo |
| `textMuted` | `#918B82` | Placeholders e rodapés sutis |
| `accent` | `#B85D43` | Ação primária, destaques editoriais, selo de cápsula (terracota) |
| `accentSoft` | `#F3E6E1` | Fundo sutil de aviso/badge em terracota |
| `partnerA` | `#4A6B82` | Identificação do Parceiro A (azul-ardósia) |
| `partnerB` | `#C28E36` | Identificação do Parceiro B (ocre) |
| `danger` | `#9E3E37` | Ações destrutivas e erros |
| `success` | `#4B6B54` | Confirmações discretas (verde-musgo sóbrio) |

### Tema Escuro (opcional)
| Token | Hex | Uso |
|---|---|---|
| `bg` | `#161513` | Fundo global (carvão quente) |
| `surface` | `#201E1B` | Cards, fichas e modais |
| `surfaceMuted` | `#282521` | Inputs, tags e cabeçalhos sutis |
| `border` | `#302D28` | Bordas finas `1px` |
| `borderStrong` | `#433F38` | Estado focado/ativo |
| `textPrimary` | `#EDE8DF` | Texto principal |
| `textSecondary` | `#A9A297` | Metadados e legendas |
| `textMuted` | `#777168` | Placeholders |
| `accent` | `#C96F55` | Terracota suavizado para contraste no escuro |
| `accentSoft` | `#31231F` | Fundo sutil de destaque |
| `partnerA` | `#6D93AD` | Parceiro A ajustado para contraste AA |
| `partnerB` | `#D4A451` | Parceiro B ajustado para contraste AA |
| `danger` | `#C25B52` | Erros / destrutivo |
| `success` | `#6F9679` | Sucesso |

---

## 2. Tipografia

Três famílias tipográficas com papéis estritos:

| Papel | Família (primária / fallback) | Uso |
|---|---|---|
| **Editorial / Serif** | `Newsreader` (ou `Lora` / serif nativa) | Títulos de páginas, nomes de obras, resenhas longas, entradas de diário, capas de retrospectiva |
| **UI / Sans** | `Inter` (ou sans nativa do SO) | Navegação, botões, labels de formulário, filtros, textos curtos de interface |
| **Dados / Mono** | `IBM Plex Mono` (ou `JetBrains Mono`) | Datas, notas (`9.5`), médias, contagens regressivas de cápsula, notação de xadrez (`FEN`/`SAN`) |

### Escala Tipográfica
| Token | Tamanho | Altura de linha | Peso | Família |
|---|---|---|---|---|
| `display` | `30px` | `36px` | `500` | Serif |
| `title` | `22px` | `28px` | `500` | Serif |
| `heading` | `17px` | `24px` | `600` | Serif ou Sans |
| `bodyEditorial` | `16px` | `25px` | `400` | Serif |
| `bodyUi` | `15px` | `22px` | `400` | Sans |
| `label` | `12px` | `16px` | `500` | Sans (`letterSpacing: 0.6`, uppercase opcional) |
| `mono` | `13px` | `18px` | `400` | Mono (`fontVariant: ['tabular-nums']`) |
| `monoSmall` | `11px` | `14px` | `400` | Mono (`fontVariant: ['tabular-nums']`) |

---

## 3. Espaçamento, Bordas e Layout

- **Grid base:** múltiplos de `4px` (`4, 8, 12, 16, 20, 24, 32, 48`).
- **Padding de tela:** `20px` no mobile; largura máxima de leitura `720px`–`960px` centralizada na web (proporção de revista/caderno).
- **Raios de borda (contidos, não "pilula genérica"):**
  - Cards / fichas: `4px` ou `6px`
  - Inputs / botões: `4px`
  - Imagens de feed / capas: `2px`
  - Badges / tags: `2px` (retangulares editoriais)
- **Profundidade:** zero `box-shadow` pesada; hierarquia construída exclusivamente com contraste sutil entre `bg` e `surface`, bordas `1px solid border` e espaço em branco.

---

## 4. Especificação dos Componentes Principais

### 4.1 Fichas de Mídia / Coleções (`collection_items`)
- Estrutura de **ficha catalográfica**:
  - Linha superior: tag retangular com o `status` (`planejado`, `em andamento`, `concluído`) e data em `monoSmall`.
  - Capa opcional à esquerda (proporção `2:3` para filmes/livros, `1:1` para álbuns) com borda `1px`.
  - Título em `Serif`, subtítulo (autor/diretor/artista) em `textSecondary`.
  - Bloco de notas lado a lado em `mono`, com marcador colorido fino (`3px` de largura ou ponto sóbrio `6px`):
    - Parceiro A (`partnerA`): ex. `A  9.5`
    - Parceiro B (`partnerB`): ex. `B  9.0`
    - Média (`textPrimary` em negrito): ex. `MÉDIA  9.2`
  - Resenhas individuais separadas por linha fina `1px` em `bodyEditorial`.

### 4.2 Feed de Diário e Recados (`posts`)
- **Diário (`kind = 'diary'`):** foto em moldura limpa (sem recorte agressivo, borda `1px`), data `taken_at` em `monoSmall` e texto em `bodyEditorial` logo abaixo — semelhante a uma página de caderno fotográfico.
- **Recado (`kind = 'note'`):** cartão de papel (`surface`) com barra lateral esquerda de `3px` na cor do autor (`partnerA` ou `partnerB`), texto curto em `Serif` ou `Sans` e indicador textual discreto `No widget` quando `send_to_widget = true`.

### 4.3 Cápsula do Tempo (`time_capsules`)
- **Lacrada:** card com borda tracejada (`1px dashed borderStrong`), ícone linear `Lock` (`lucide-react-native`, `strokeWidth={1.5}`), título em `Serif`, `teaser` em `textSecondary` e contagem regressiva em `mono` (`214d 06h 18m`).
- **Liberada:** borda sólida terracota (`1px solid accent`), botão sóbrio `"Abrir cápsula"`.

### 4.4 Retrospectivas
- Estética de **capa/edição impressa**: cabeçalho com período em `monoSmall` uppercase, título grande em `display` (`Edição de Dezembro · 2026`), grade de números tabulares separados por linhas finas `1px` (estilo índice de revista).

### 4.5 Tabuleiro de Xadrez
- Casas claras: `#EFEAE0` (`surfaceMuted`); casas escuras: `#C6B9A6` (tom de papel pardo/madeira fosca).
- Destaque de último lance: contorno fino `2px` em `accent` (sem brilho neon).
- Histórico de lances exibido em duas colunas `mono` (`1. e4 e5`).

### 4.6 Widgets de Tela Inicial (Android & futuro iOS)
- Fundo `surface` (`#FFFDFA` claro / `#201E1B` escuro) com borda `1px solid border` e raio `8px`.
- Cabeçalho mínimo: nome do autor + barra fina colorida (`partnerA`/`partnerB`) + horário relativo em `monoSmall` + ícone discreto `RefreshCw` (`strokeWidth={1.5}`).
- Widget de **recado**: exibe até 3–4 linhas em `Serif`.
- Widget de **foto**: foto preenchendo a moldura com legenda curta e data em `monoSmall` no rodapé opaco de papel.

---

## 5. Ícones e Estados Vazios

- Biblioteca única: `lucide-react-native` com `strokeWidth={1.5}` em toda a aplicação.
- Tamanhos padrão: `16px` (inline), `18px`–`20px` (navegação/botões), `28px` (estados vazios).
- **Estados vazios (zero emojis):** ícone linear discreto em `textMuted`, título curto em `Serif` e uma única frase de ação clara em `Sans`.
  - Exemplo (coleção vazia): ícone `BookOpen`, *"Nenhum item catalogado."* / *"Adicione o primeiro título ou ideia a esta ficha."*
  - Exemplo (feed vazio): ícone `Feather`, *"O caderno ainda está em branco."* / *"Registre uma foto ou um recado rápido."*

---

## 6. Proibições Explícitas (Anti-"AI Look")

Qualquer PR ou tarefa que contenha os itens abaixo **deve ser rejeitada**:

1. **Emojis em UI:** zero emojis em menus, botões, títulos, tags, placeholders, notificações internas ou estados vazios.
2. **Gradientes:** proibido `linear-gradient` / `radial-gradient` em botões, cards, headers ou fundos.
3. **Sombras pesadas e glassmorphism:** proibido `elevation` alta, `shadowRadius` exagerado, `backdrop-filter: blur` decorativo ou cartões "flutuantes" estilo SaaS.
4. **Ícones de "mágica/IA":** proibido `Sparkles`, `Wand`, `Stars` ou similares.
5. **Cores neon ou roxo/azul elétrico padrão de templates:** manter rigorosamente a paleta Papel & Tinta acima.
6. **Excesso de bordas arredondadas:** evitar `borderRadius: 999` em botões e badges principais (preferir `2px`–`4px`).
