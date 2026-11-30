// Quadros de planejamento (29/11/2026): lousa livre, no estilo Miro, dentro do Sinapse.
// Cada quadro é um par no vault, em `99-MOCS/quadros/`:
//   <id>.md          a nota (título, status, período; aparece no grafo e na busca)
//   <id>.excalidraw  a cena do Excalidraw (o desenho, editável na aba Planejamento)
// O app lê pelo GET /api/quadros e /api/quadro-cena e grava pelo POST (scripts/vault-api.mjs).
// O navegador só manda o id (o caminho é montado aqui); a `versao` (hash do arquivo lido) impede
// gravar por cima de uma mudança feita fora do app (409). Formato em docs/quadros-formato.md.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import matter from 'gray-matter';

export const PASTA_QUADROS = '99-MOCS/quadros';
const ID = /^[a-z0-9][a-z0-9-]{1,60}$/;
const MAX_ELEMENTOS = 8000;
const MAX_BYTES = 8 * 1024 * 1024;

const erro = (msg, code = 400) => Object.assign(new Error(msg), { code });
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const caminho = (vault, id, ext) => {
  if (!ID.test(String(id || ''))) throw erro('id de quadro inválido');
  return join(vault, PASTA_QUADROS, `${id}.${ext}`);
};

function tituloDa(bruto, fm, id) {
  if (fm.titulo) return String(fm.titulo);
  const h = bruto.match(/^#\s+(.+)$/m);
  return h ? h[1].trim() : id;
}

/** Todos os quadros: os em uso primeiro, depois do mais novo para o mais velho. */
export function listarQuadros(vault) {
  const pasta = join(vault, PASTA_QUADROS);
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const id = f.slice(0, -3);
      const bruto = readFileSync(join(pasta, f), 'utf8');
      const fm = matter(bruto).data || {};
      const criado = fm.criado instanceof Date ? fm.criado.toISOString().slice(0, 10) : String(fm.criado || '');
      return {
        id,
        rel: `${PASTA_QUADROS}/${f}`,
        titulo: tituloDa(bruto, fm, id),
        status: String(fm.status || 'ativo'),
        criado,
        periodo: String(fm.periodo || ''),
        temCena: existsSync(join(pasta, `${id}.excalidraw`)),
      };
    })
    .sort((a, b) => (a.status === 'ativo' ? 0 : 1) - (b.status === 'ativo' ? 0 : 1) || b.criado.localeCompare(a.criado));
}

/** A cena do quadro e a versão (hash do arquivo) que o app devolve ao gravar. */
export function lerCena(vault, id) {
  const f = caminho(vault, id, 'excalidraw');
  if (!existsSync(f)) throw erro('quadro sem desenho', 404);
  const bruto = readFileSync(f, 'utf8');
  try {
    return { cena: JSON.parse(bruto), versao: hash(bruto) };
  } catch (e) {
    throw erro('o desenho do quadro no vault está quebrado: ' + e.message, 409);
  }
}

function cenaDe(p) {
  if (!p || !Array.isArray(p.elements)) throw erro('cena inválida: faltam os elementos');
  if (p.elements.length > MAX_ELEMENTOS) throw erro(`no máximo ${MAX_ELEMENTOS} elementos`);
  if (p.elements.some((e) => !e || typeof e !== 'object' || typeof e.id !== 'string' || typeof e.type !== 'string'))
    throw erro('cena inválida: elemento sem id ou tipo');
  const cena = {
    type: 'excalidraw',
    version: 2,
    source: 'sinapse-app',
    elements: p.elements.filter((e) => !e.isDeleted),
    appState: { viewBackgroundColor: p.appState?.viewBackgroundColor || '#ffffff', gridSize: p.appState?.gridSize ?? null },
    files: p.files && typeof p.files === 'object' ? p.files : {},
  };
  const texto = JSON.stringify(cena, null, 1);
  if (Buffer.byteLength(texto) > MAX_BYTES) throw erro('o quadro passou de 8 MB (imagem grande demais?)');
  return texto;
}

/** Grava a cena. `versao` é a que o app leu: se o arquivo mudou no disco desde então, 409. */
export function gravarCena(vault, id, p, versao) {
  const f = caminho(vault, id, 'excalidraw');
  if (!existsSync(caminho(vault, id, 'md'))) throw erro('quadro não encontrado', 404);
  const atual = existsSync(f) ? readFileSync(f, 'utf8') : null;
  if (versao && atual != null && hash(atual) !== versao)
    throw erro('o quadro mudou fora do app desde que você abriu; recarregue', 409);
  const texto = cenaDe(p);
  // 30/11/2026: uma lousa desmontada gravou 0 elementos por cima de dois quadros. Quadro com conteúdo
  // só fica vazio com pedido explícito (`apagarTudo: true`).
  const vivos = (els) => (Array.isArray(els) ? els.filter((e) => e && !e.isDeleted).length : 0);
  if (atual != null && !p.apagarTudo && vivos(p.elements) === 0) {
    let antes = 0;
    try { antes = vivos(JSON.parse(atual).elements); } catch { /* arquivo quebrado: o lerCena acusa */ }
    if (antes > 0) throw erro('recusei gravar o quadro vazio por cima de um quadro com conteúdo', 409);
  }
  writeFileSync(f, texto, 'utf8');
  return { id, versao: hash(texto) };
}

export function notaDoQuadro({ titulo, hoje, status = 'ativo', periodo = '', ideia }) {
  return [
    '---', 'tipo: quadro', 'area: sistema', 'tags: [quadro, planejamento]', `status: ${status}`, `criado: ${hoje}`,
    ...(periodo ? [`periodo: "${periodo}"`] : []), '---', '',
    `# ${titulo}`, '', '## Ideia central', '',
    ideia || 'Quadro de planejamento, editável na aba Planejamento do app (lousa livre). O desenho mora no arquivo `.excalidraw` com o mesmo nome.',
    '', '## Conexões', '- Onde se edita: [[sinapse-app]] · todos os quadros: [[QUADROS]]', '',
  ].join('\n');
}

/** Cria um quadro novo: em branco, ou cópia do desenho de outro (`base`). Devolve o id. */
export function criarQuadro(vault, titulo, base, hoje) {
  const t = String(titulo ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (!t) throw erro('o quadro precisa de um título');
  if (t.length > 60) throw erro('título: no máximo 60 letras');
  let id = t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  if (id.length < 2) id = 'novo';
  if (!id.startsWith('quadro')) id = 'quadro-' + id;
  const pasta = join(vault, PASTA_QUADROS);
  mkdirSync(pasta, { recursive: true });
  let final = id;
  for (let n = 2; existsSync(join(pasta, final + '.md')); n++) final = `${id}-${n}`;
  let cena = { elements: [], appState: { viewBackgroundColor: '#ffffff' }, files: {} };
  if (base) cena = lerCena(vault, base).cena;
  writeFileSync(join(pasta, final + '.md'), notaDoQuadro({ titulo: t, hoje }), 'utf8');
  writeFileSync(join(pasta, final + '.excalidraw'), cenaDe(cena), 'utf8');
  return { id: final };
}
