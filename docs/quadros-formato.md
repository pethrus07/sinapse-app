# Quadros de planejamento · formato

Aba **Planejamento** (`#/planejamento`), desde 29/11/2026. Lousa livre (Excalidraw 0.17) para os quadros da parede.

## No vault

Cada quadro é um par em `99-MOCS/quadros/`:

| arquivo | o quê |
|---|---|
| `<id>.md` | a nota: frontmatter `tipo: quadro`, `status` (`ativo` = em uso; outro = anterior), `criado`, `periodo` (opcional) e o título no `# ` |
| `<id>.excalidraw` | a cena do Excalidraw (`elements`, `appState.viewBackgroundColor`, `files`) |

O `id` é `[a-z0-9-]`, começa com `quadro` quando criado pelo app, e nunca vem com caminho do navegador.

## API (só com o dev server)

| rota | o quê |
|---|---|
| `GET /api/quadros` | lista: id, título, status, período, se tem desenho (em uso primeiro) |
| `GET /api/quadro-cena?id=` | `{ cena, versao }` (versao = hash do arquivo) |
| `POST /api/quadro-cena?id=` | `{ elements, appState, files, versao }`: grava; 409 se o arquivo mudou desde a `versao` lida; tira elementos apagados; até 8.000 elementos e 8 MB |
| `POST /api/quadro` | `{ titulo, base? }`: cria em branco ou copiando o desenho de `base`; devolve o id |

## Gravação

Abre editável. Grava 1,2 s depois da última mudança feita pelo Pedro (clique ou tecla). Mudança do próprio Excalidraw
ao abrir (normalizar elementos, remedir texto quando a fonte chega) vira a linha de base e não grava.

## Quadros de partida

`node scripts/quadros/gerar-quadros-iniciais.mjs [--vault CAMINHO] [--spec ARQUIVO.json] [--simular]` desenha
os quadros descritos em `<vault>/99-MOCS/quadros/partida/quadros-de-partida.json`. **O conteúdo mora no vault**
(privado), nunca neste repositório (público): o script só sabe desenhar. Descrição: `{ quadros: [{ id, titulo, status,
periodo, criado, ideia, topo: { titulo, sub, norte: [linha1, linha2] }, paineis: [{ x, y, w, h, titulo, cor, aviso,
itens, vazio }], faixa: { y, celulas: [[rótulo, [linhas], cor]] } }] }`. Item: `[texto, valor, cor, corValor]`,
`{ sub }`, `{ nota }`, `{ corte: true }`, `{ tarefas: [...], colunas }`, `{ caixinhas: n }`. Cada painel é um grupo; cores do quadro físico (preto fixo, azul trabalho, verde abrir, vermelho prazo).
Nunca sobrescreve quadro que já existe.
