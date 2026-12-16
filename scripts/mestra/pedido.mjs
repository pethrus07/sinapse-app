// Pedidos do Pedro à sessão mestra, feitos pela caixa "Pedir à mestra" do painel (POST /api/mestra/pedido).
//
// A mestra lê daqui (`respostas.mjs --vigiar` emite uma linha por pedido novo) e atualiza o andamento
// com este arquivo, que o painel mostra na lista "Seus pedidos à mestra":
//
//   node pedido.mjs --recebido <id>                         a mestra recebeu (o painel: "a mestra recebeu")
//   node pedido.mjs --andamento <id> --texto "<1 linha>"    em andamento, com o que está sendo feito
//   node pedido.mjs --feito <id> --texto "<1 linha>"        feito, com o resultado em uma linha
//   node pedido.mjs --ver <id>                              o pedido inteiro em JSON (a linha do vigia corta em 300)
//   node pedido.mjs --abertos                               JSON dos pedidos ainda não feitos
//
// Arquivo: ~/.sinapse/mestra/pedidos-pedro.jsonl (SINAPSE_ESTADO), SÓ ACRESCENTA (o servidor e a CLI nunca
// reescrevem, então não há corrida): uma linha de criação e uma por mudança de estado.
//   criação    { id, ts, texto, frente, link?, estado: "enviado" }          (frente "" = a mestra decide)
//   mudança    { id, ts, estado: "recebido" | "andamento" | "feito", resposta? }
// O estado só anda para a frente: enviado < recebido < andamento < feito. Pedido feito não muda mais.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { pastaEstado, truncar } from './nucleo.mjs';
import { lerArgs } from './relatar.mjs';

export const PEDIDO_MAX = 2000;
export const LINK_MAX = 500;
export const RESPOSTA_PEDIDO_MAX = 240;
/** Texto do pedido na linha do vigia (uma linha só; o inteiro está em `--ver <id>`). */
export const LINHA_VIGIA_MAX = 300;
export const ESTADOS_PEDIDO = ['enviado', 'recebido', 'andamento', 'feito'];
const ORDEM = { enviado: 0, recebido: 1, andamento: 2, feito: 3 };
export const ROTULO_PEDIDO = { enviado: 'enviado', recebido: 'a mestra recebeu', andamento: 'em andamento', feito: 'feito' };

export const arquivoPedidos = () => join(pastaEstado(), 'pedidos-pedro.jsonl');

const umaLinha = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/* ---------------- leitura ---------------- */

export function lerLinhasDeTexto(texto) {
  const out = [];
  for (const l of String(texto || '').split(/\r?\n/)) {
    if (!l.trim()) continue;
    try {
      const o = JSON.parse(l);
      if (o && typeof o.id === 'string' && ESTADOS_PEDIDO.includes(o.estado) && Date.parse(o.ts)) out.push(o);
    } catch {}
  }
  return out;
}

/** Junta as linhas (na ordem do arquivo) em um pedido por id, do mais antigo ao mais novo. */
export function reduzir(linhas) {
  const por = new Map();
  for (const l of linhas) {
    const atual = por.get(l.id);
    if (!atual) {
      if (typeof l.texto !== 'string' || !l.texto) continue; // mudança de um pedido que não existe: ignora
      por.set(l.id, {
        id: l.id,
        ts: l.ts,
        texto: l.texto,
        frente: typeof l.frente === 'string' ? l.frente : '',
        ...(typeof l.link === 'string' && l.link ? { link: l.link } : {}),
        estado: 'enviado',
        estadoTs: l.ts,
      });
      continue;
    }
    if (typeof l.texto === 'string') continue; // criação repetida: vale a primeira
    if (ORDEM[l.estado] < ORDEM[atual.estado]) continue; // o estado não volta
    atual.estado = l.estado;
    atual.estadoTs = l.ts;
    if (typeof l.resposta === 'string' && l.resposta) {
      atual.resposta = l.resposta;
      atual.respostaTs = l.ts;
    }
  }
  return [...por.values()].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

export function lerPedidos(arquivo = arquivoPedidos()) {
  if (!existsSync(arquivo)) return [];
  return reduzir(lerLinhasDeTexto(readFileSync(arquivo, 'utf8')));
}

/** O que o painel recebe: pedidos dos últimos `dias` dias, o mais novo primeiro. */
export function pedidosRecentes(pedidos, { dias = 7, agora = Date.now() } = {}) {
  const desde = agora - dias * 86_400_000;
  return pedidos.filter((p) => Date.parse(p.ts) >= desde).sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
}

/* ---------------- gravação ---------------- */

/** Texto livre do Pedro: várias linhas, 1 a 2000 caracteres, sem caractere de controle. */
export function limparTexto(t) {
  if (typeof t !== 'string') throw new Error('texto inválido');
  const s = t
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!s) throw new Error('pedido vazio');
  if (s.length > PEDIDO_MAX) throw new Error(`pedido passa de ${PEDIDO_MAX} caracteres`);
  return s;
}

/** Link opcional: só http(s), sem espaço, até 500 caracteres. Devolve '' quando não veio. */
export function limparLink(l) {
  if (l == null || l === '') return '';
  if (typeof l !== 'string') throw new Error('link inválido');
  const s = l.trim();
  if (!s) return '';
  if (s.length > LINK_MAX) throw new Error(`link passa de ${LINK_MAX} caracteres`);
  if (/\s/.test(s)) throw new Error('link inválido (sem espaços)');
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error('link inválido');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('link inválido (só http ou https)');
  return s;
}

/**
 * Valida o corpo do POST. `frentes` = ids do MESTRA.md (só é exigido quando veio `frente`).
 * Devolve { texto, frente, link } limpos ou lança com a mensagem para a tela.
 */
export function limparPedido(p, { frentes = null } = {}) {
  const texto = limparTexto(p?.texto);
  const bruta = p?.frente;
  let frente = '';
  if (bruta != null && bruta !== '') {
    if (typeof bruta !== 'string' || !/^[a-z0-9-]{1,40}$/.test(bruta) || bruta === 'sem-frente') throw new Error('frente inválida');
    if (!frentes || !frentes.includes(bruta)) throw new Error(`frente "${bruta}" não está no MESTRA.md`);
    frente = bruta;
  }
  return { texto, frente, link: limparLink(p?.link) };
}

export function novoId(existentes = new Set(), aleatorio = () => randomBytes(5)) {
  for (let i = 0; i < 20; i++) {
    const id = aleatorio().readUIntBE(0, 5).toString(36).slice(-6).padStart(6, '0');
    if (!existentes.has(id)) return id;
  }
  throw new Error('não deu para gerar um id novo');
}

/** Acrescenta o pedido ao arquivo e devolve a linha gravada. */
export function gravarPedido({ texto, frente = '', link = '' }, { arquivo = arquivoPedidos(), agora = new Date(), id } = {}) {
  const usados = new Set(lerPedidos(arquivo).map((p) => p.id));
  const linha = {
    id: id || novoId(usados),
    ts: agora.toISOString(),
    texto,
    frente,
    ...(link ? { link } : {}),
    estado: 'enviado',
  };
  mkdirSync(dirname(arquivo), { recursive: true });
  appendFileSync(arquivo, JSON.stringify(linha) + '\n', 'utf8');
  return linha;
}

/**
 * A mestra muda o estado de um pedido. `texto` (1 linha) é obrigatório em andamento e feito: é o que o Pedro lê
 * embaixo do pedido. Devolve o pedido já atualizado. Lança se o id não existe, se já está feito ou se o estado voltaria.
 */
export function atualizarPedido(id, estado, texto, { arquivo = arquivoPedidos(), agora = new Date() } = {}) {
  if (!ESTADOS_PEDIDO.includes(estado) || estado === 'enviado') throw new Error('estado inválido');
  const p = lerPedidos(arquivo).find((x) => x.id === id);
  if (!p) throw new Error(`pedido ${id} não encontrado`);
  if (p.estado === 'feito') throw new Error(`pedido ${id} já está feito`);
  if (ORDEM[estado] < ORDEM[p.estado]) throw new Error(`pedido ${id} já está em "${ROTULO_PEDIDO[p.estado]}"; o estado não volta para "${ROTULO_PEDIDO[estado]}"`);
  const t = typeof texto === 'string' && texto !== 'true' ? umaLinha(texto) : '';
  if (!t && (estado === 'andamento' || estado === 'feito')) throw new Error(`--${estado} exige --texto "<1 linha>" (é o que o Pedro lê no painel)`);
  const resposta = truncar(t, RESPOSTA_PEDIDO_MAX);
  const linha = { id, ts: agora.toISOString(), estado, ...(resposta ? { resposta } : {}) };
  appendFileSync(arquivo, JSON.stringify(linha) + '\n', 'utf8');
  return reduzir([...lerLinhasDeTexto(readFileSync(arquivo, 'utf8'))]).find((x) => x.id === id);
}

/* ---------------- vigia ---------------- */

/**
 * PEDIDO <id> <frente|-> :: <texto em uma linha, até 300 caracteres>
 * Com link: o link vai no fim, depois do texto: ` [link: <url>]` (fora dos 300). O inteiro: `pedido.mjs --ver <id>`.
 */
export function linhaPedido(p) {
  return `PEDIDO ${p.id} ${p.frente || '-'} :: ${truncar(umaLinha(p.texto), LINHA_VIGIA_MAX)}${p.link ? ` [link: ${p.link}]` : ''}`;
}

/**
 * Vigia o arquivo: chama `cada` uma vez por pedido novo ainda "enviado". Os que já estavam lá e a mestra não
 * recebeu (estado "enviado") saem primeiro, salvo `soNovas`; o que já passou de "enviado" nunca volta.
 * Devolve a função de parar.
 */
export function vigiarPedidos(cada, { arquivo = arquivoPedidos(), soNovas = false, intervalo = 1000 } = {}) {
  const vistos = new Set();
  if (soNovas) for (const p of lerPedidos(arquivo)) vistos.add(p.id);
  let ultimo = '';
  const olhar = () => {
    let marca = '';
    try {
      const s = statSync(arquivo);
      marca = s.size + ':' + s.mtimeMs;
    } catch {
      return;
    }
    if (marca === ultimo) return;
    ultimo = marca;
    for (const p of lerPedidos(arquivo)) {
      if (vistos.has(p.id)) continue;
      vistos.add(p.id);
      if (p.estado === 'enviado') cada(p);
    }
  };
  olhar();
  const t = setInterval(olhar, intervalo);
  return () => clearInterval(t);
}

/* ---------------- CLI ---------------- */

const idValido = (v) => typeof v === 'string' && /^[a-z0-9]{4,12}$/i.test(v);

const direto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direto) {
  const a = lerArgs(process.argv.slice(2));
  try {
    const estado = ['recebido', 'andamento', 'feito'].find((e) => a[e] !== undefined);
    if (estado) {
      if (!idValido(a[estado])) throw new Error(`falta o id em --${estado} <id>`);
      const id = a[estado].toLowerCase();
      const p = atualizarPedido(id, estado, a.texto);
      console.log(`${ROTULO_PEDIDO[p.estado]}: ${p.id}${p.resposta ? ' · ' + p.resposta : ''}`);
    } else if (a.ver !== undefined) {
      if (!idValido(a.ver)) throw new Error('falta o id em --ver <id>');
      const p = lerPedidos().find((x) => x.id === a.ver.toLowerCase());
      if (!p) throw new Error(`pedido ${a.ver} não encontrado`);
      console.log(JSON.stringify(p, null, 2));
    } else if (a.abertos !== undefined) {
      console.log(JSON.stringify(lerPedidos().filter((p) => p.estado !== 'feito'), null, 2));
    } else {
      console.error('uso: node pedido.mjs --recebido <id> | --andamento <id> --texto "<1 linha>" | --feito <id> --texto "<1 linha>" | --ver <id> | --abertos');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error('pedido: ' + e.message);
    process.exitCode = 1;
  }
}
