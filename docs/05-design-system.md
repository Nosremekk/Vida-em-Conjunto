# 05 — Design System (Papel e Tinta)

Este documento define a identidade visual obrigatória do aplicativo (Android, Expo Web, assets e widgets nativos). A estética evoca um **diário impresso, fichas catalográficas e revista independente**.

---

## 1. Tema Claro Único (Papel e Tinta)

O aplicativo utiliza **exclusivamente o tema claro Papel e Tinta**. Não existe modo escuro nem alternador de tema.

| Token (`tokens.ts`) | Hex | Uso |
|---|---|---|
| `bg` | `#F7F4EE` | Fundo global (papel quente) |
| `surface` | `#FFFDFA` | Cards, fichas catalográficas, modais e widgets |
| `surfaceMuted` | `#EFEAE0` | Cabeçalhos discretos, tags, inputs, casas claras de tabuleiro |
| `border` | `#E2DBD0` | Bordas finas `1px` e divisórias horizontais |
| `borderStrong` | `#CFC5B6` | Contorno de foco, abas ativas e borda tracejada de cápsulas lacradas |
| `textPrimary` | `#1F1E1C` | Títulos, corpo editorial e texto principal (tinta carvão) |
| `textSecondary` | `#6B665E` | Metadados, legendas e rótulos |
| `textMuted` | `#918B82` | Placeholders e rodapés sutis |
| `accent` | `#B85D43` | Ação primária, destaques editoriais e selo de cápsula (terracota) |
| `accentSoft` | `#F3E6E1` | Fundo sutil de destaque ou aviso terracota |
| `partnerA` | `#4A6B82` | Identificação do Parceiro A (azul-ardósia) |
| `partnerB` | `#C28E36` | Identificação do Parceiro B (ocre) |
| `danger` | `#9E3E37` | Ações destrutivas e erros |
| `success` | `#4B6B54` | Confirmações discretas (verde-musgo) |
| `boardLight` | `#EFEAE0` | Casas claras dos tabuleiros |
| `boardDark` | `#C6B9A6` | Casas escuras dos tabuleiros |
| `onAccent` | `#FFFDFA` | Texto sobre botões primários |

Paleta editorial permitida para cores de **múltiplas listas (`checklist_lists`)**: `#B85D43`, `#4A6B82`, `#C28E36`, `#3D6B4F` e `#6B665E`.

---

## 2. Tipografia

Três famílias carregadas via `@expo-google-fonts/*` em `mobile/src/theme/tokens.ts`:

| Papel | Família | Uso |
|---|---|---|
| **Editorial / Serif** | `Newsreader` | Títulos de páginas, nomes de obras, entradas de diário, resenhas e capas de Edições |
| **UI / Sans** | `Inter` | Navegação, botões, filtros, rótulos de formulário e textos curtos de interface |
| **Dados / Mono** | `IBM Plex Mono` | Datas, contadores, notas (`9.5`), médias, timers, contagem regressiva de cápsulas e notação de jogos (`tabular-nums`) |

### Escala Tipográfica
| Token | Tamanho | Altura de linha | Peso | Família |
|---|---|---|---|---|
| `display` | `30px` | `36px` | `500` | `Newsreader` |
| `title` | `22px` | `28px` | `500` | `Newsreader` |
| `heading` | `17px` | `24px` | `600` | `Newsreader` |
| `bodyEditorial` | `16px` | `25px` | `400` | `Newsreader` |
| `bodyUi` | `15px` | `22px` | `400` | `Inter` |
| `label` | `12px` | `16px` | `500` | `Inter` (`letterSpacing: 0.6`) |
| `mono` | `13px` | `18px` | `400` | `IBM Plex Mono` (`tabular-nums`) |
| `monoSmall` | `11px` | `14px` | `400` | `IBM Plex Mono` (`tabular-nums`) |

---

## 3. Espaçamento, Bordas, Assets e Navegação

- **Grid base:** `4, 8, 12, 16, 20, 24, 32, 48`.
- **Padding de tela:** `20px` no mobile; largura máxima de conteúdo `840px` centralizada na Web (`MAX_CONTENT_WIDTH`).
- **Raios de borda (`RADII`):**
  - `card`: `4px`
  - `control`: `4px`
  - `badge`: `2px`
  - `image`: `2px`
- **Alinhamento de filtros e busca:** botões de filtro, seletores compactos e campos de busca em barras horizontais compartilham altura fixa **`height: 34`** para manter alinhamento vertical limpo em todas as telas (Diário, Fotos, Lugares, Listas, Desejos, Trilha, Viagens e controles de áudio).
- **Profundidade:** zero sombras pesadas e zero gradientes; hierarquia apenas por contraste entre `bg` e `surface`, bordas `1px solid border` e espaço em branco.
- **Assets oficiais (`mobile/assets/`):**
  - `icon.png` — ícone principal do app e favicon Web na estética Papel e Tinta.
  - `adaptive-icon.png` — ícone adaptativo Android sobre fundo `#F7F4EE`.
  - `splash.png` — tela de abertura em modo `contain` sobre fundo `#F7F4EE`.

### Navegação (`mobile/src/App.tsx`)
- **Desktop / Web (`width > 768`):** barra superior com 7 abas principais (`Diário`, `Fotos`, `Estante`, `Lista`, `Agenda`, `Cápsulas`, `Jogos`) mais o botão **`MAIS`**, que abre modal com `Lugares`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Viagens` e `Perfil`.
- **Mobile:** 4 abas primárias (`Diário`, `Estante`, `Jogos`, `Cápsulas`) e menu `Mais` (`Agenda`, `Fotos`, `Lista`, `Lugares`, `Viagens`, `Marcos`, `Edições`, `Desejos`, `Trilha`, `Perfil`).

---

## 4. Ícones e Estados Vazios

- **Biblioteca única:** `lucide-react-native` com **`strokeWidth={1.5}`** em toda a aplicação (`ICON_STROKE_WIDTH`).
- **Tamanhos padrão:** `16px` inline, `18px`–`20px` navegação e botões, `28px` em estados vazios.
- **Estados vazios compactos:** ícone linear em `textMuted`, título curto em `Newsreader` e uma frase direta de ação em `Inter`, sem ilustrações grandes nem espaços excessivos.
  - Coleção vazia: ícone `BookOpen`, *"Nenhum item catalogado."* / *"Adicione o primeiro título ou ideia a esta ficha."*
  - Diário vazio: ícone `Feather`, *"O caderno ainda está em branco."* / *"Registre uma foto, nota de voz ou recado."*

---

## 5. Componentes Principais

- **Fichas de Estante (`collection_items`):** tag retangular de status, capa com borda `1px` (`2px` radius), indicador de favorito, etiquetas `#tag`, título em `Newsreader`, notas lado a lado em `IBM Plex Mono` (`partnerA`, `partnerB`, `MÉDIA`) e resenhas separadas por linha `1px`.
- **Diário, Recados, Reações e Notas de Voz (`posts`):** moldura limpa para fotos e rabiscos; recados com barra lateral `3px` na cor do autor e rótulo discreto `No widget` quando `send_to_widget = true`; ação linear de fixação no widget (`pin-widget`); reações lineares discretas (`heart`, `bookmark`, `quote`) com `lucide-react-native` sem emojis; etiquetas `#tag`; player/gravador compacto (`AudioNoteControls`) seguindo `height: 34` e `IBM Plex Mono` para duração.
- **Múltiplas Listas (`checklist_lists`):** seletor horizontal de listas com marcador discreto na cor Papel e Tinta escolhida e contador tabular de pendências.
- **Lista de Desejos (`wishlist_items`):** cartões sob borda `1px` com status (`aberto`, `comprado`, `entregue`), destinatário e indicação discreta (`Lock`) quando o item é secreto e visível apenas para o autor.
- **Trilha Sonora (`soundtrack_tracks`):** lista editorial com título em `Newsreader`, artista, data em `IBM Plex Mono`, nota da memória e ação de favorito/link externo.
- **Diário de Viagens (`trips`):** capa horizontal com borda fina, período em `IBM Plex Mono`, contadores agregados (fotos, registros, lugares, pendências) e abas/seções limpas para o conteúdo da viagem.
- **Álbum de Fotos (`photos`):** grade mensal editorial, filtros alinhados em `34px`, etiquetas `#tag`, visualizador com cruzamento **"Nesse mesmo dia"** e modo Slide.
- **Agenda (`calendar`):** visão mensal unificada com marcadores sóbrios para compromissos, marcos (incluindo aniversários anuais), cápsulas, planejador e lugares.
- **Cápsulas do Tempo (`time_capsules`):** lacradas com borda tracejada (`1px dashed borderStrong`), ícone `Lock` e contagem regressiva em `IBM Plex Mono`; liberadas com borda sólida `accent` e botão sóbrio *"Abrir cápsula"*.
- **Edições (Retrospectivas) e Caderno do Ano:** cabeçalho de revista com período em `IBM Plex Mono`, título `display`, números tabulares separados por linhas `1px` e versão HTML imprimível.
- **Jogos:** tabuleiros em `boardLight` (`#EFEAE0`) e `boardDark` (`#C6B9A6`), contorno `2px` em `accent` para destaque de lance, notação e timers em `IBM Plex Mono`.
- **Widgets Android (`mobile/src/widgets/`):**
  - `CoupleNoteWidget`: fundo `#FFFDFA`, borda `1px solid #E2DBD0`, barra colorida do autor e último recado, foto ou rabisco.
  - `MilestonesWidget`: contagem regressiva do próximo marco ou dias juntos em `IBM Plex Mono`.

---

## 6. Proibições Explícitas

Qualquer alteração que viole os itens abaixo deve ser rejeitada:

1. **Dark mode:** proibido adicionar tema escuro ou alternador de tema.
2. **Emojis em UI:** zero emojis em menus, botões, títulos, tags, reações, placeholders, notificações internas ou estados vazios.
3. **`" & "` em textos de UI:** nunca use o caractere `&` entre palavras em títulos, rótulos ou mensagens visíveis; use sempre `" e "`.
4. **Placeholders `"Ex.:"`:** nunca use prefixos `"Ex.:"` em campos de texto ou formulários.
5. **Ícone `Sparkles` e similares:** proibido `Sparkles`, `Wand` ou metáforas de mágica/IA.
6. **Gradientes:** proibido `linear-gradient` e `radial-gradient`.
7. **Sombras pesadas e glassmorphism:** proibido elevação alta, sombras difusas ou blur decorativo.
8. **Cores fora da paleta e pílulas exageradas:** manter estritamente os tokens Papel e Tinta e raios contidos (`2px`–`4px`).
