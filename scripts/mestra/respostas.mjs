// Respostas do Pedro aos pedidos das sessões, dadas pelo painel (POST /api/mestra/responder).
//
// A sessão mestra lê daqui e entrega à sessão dona (SendMessage pelo nome ou id), que segue o trabalho
// e fecha o pedido com `relatar.mjs --resolvido <id>`. Até lá o painel põe a sessão em "Andando" (fazendo o
// que você pediu); passados 30 min sem o --resolvido, volta a "Esperando você" (painel.mjs).
//
//   node respostas.mjs --pendentes          JSON das respostas ainda não entregues
//   node respostas.mjs --entregue <id>[,<id>...]   marca entregues as respostas desses pedidos
//   node respostas.mjs --vigiar [--so-novas] [--intervalo 1000]
//        fica rodando; uma linha por resposta nova (as pendentes de antes saem primeiro, salvo
//        --so-novas), no formato
//        RESPOSTA <pedido_id> <frente> <sessao> :: <pergunta curta> => <resposta>
//        (pedido que a própria mestra abriu em nome da frente: `<sessao> [pela-mestra] ::`)
//
// Arquivo: ~/.sinapse/mestra/respostas.jsonl (SINAPSE_ESTADO), uma linha JSON por resposta:
//   { ts, pedido_id, sessao, sessao_nome, conta, frente, pergunta, resposta, entregue, entregue_ts?, via?, destino?, fonte? }
//   (`via: "mestra"`: a própria mestra abriu o pedido em nome da frente; `sessao` é a mestra e `destino` a sessão
//   da frente em que o painel mostrou o pedido. Quem executa é a sessão dona da frente: a mestra entrega a ela.)
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { pastaEstado, truncar } from './nucleo.mjs';
import { lerArgs } from './relatar.mjs';

export const RESPOSTA_MAX = 500;
export const PERGUNTA_CURTA = 80;
export const ATALHOS = ['Sim', 'Não', 'manda', 'espera', 'depois da call'];

export const arquivoRespostas = () => join(pastaEstado(), 'respostas.jsonl');

const umaLinha = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function lerRespostasDeTexto(texto) {
  const out = [];
  for (const l of String(texto || '').split(/\r?\n/)) {
    if (!l.trim()) continue;
    try {
      const o = JSON.parse(l);
      if (o && typeof o.pedido_id === 'string') out.push(o);
    } catch {}
  }
  return out;
}

export function lerRespostas(arquivo = arquivoRespostas()) {
  if (!existsSync(arquivo)) return [];
  return lerRespostasDeTexto(readFileSync(arquivo, 'utf8'));
}

/** Valida a resposta: texto de uma linha, 1 a 500 caracteres. Devolve o texto limpo ou lança. */
export function limparResposta(r) {
  const t = umaLinha(r);
  if (!t) throw new Error('resposta vazia');
  if (t.length > RESPOSTA_MAX) throw new Error(`resposta passa de ${RESPOSTA_MAX} caracteres`);
  return t;
}

/** Linha do respostas.jsonl a partir do pedido aberto do painel (esperando[]) e do cartão da sessão. */
export function montarResposta(pedido, resposta, { cartao = null, agora = new Date() } = {}) {
  return {
    ts: agora.toISOString(),
    pedido_id: pedido.id,
    sessao: pedido.sessao || '',
    sessao_nome: cartao?.titulo || pedido.sessaoNome || '',
    conta: pedido.conta || cartao?.conta || '',
    frente: pedido.frente || '',
    pergunta: pedido.inteiro || pedido.texto || '',
    resposta: limparResposta(resposta),
    entregue: false,
    // pedido que a mestra abriu em nome de uma frente: `sessao` é a mestra (quem pediu), `destino` o cartão da frente
    ...(pedido.pelaMestra ? { via: 'mestra', destino: pedido.bloco || '' } : {}),
    ...(pedido.fonte ? { fonte: pedido.fonte } : {}),
  };
}

export function gravarResposta(linha, arquivo = arquivoRespostas()) {
  mkdirSync(join(arquivo, '..'), { recursive: true });
  appendFileSync(arquivo, JSON.stringify(linha) + '\n', 'utf8');
  return linha;
}

/** Marca entregues as respostas pendentes desses pedidos. Devolve quantas mudou. */
export function marcarEntregue(ids, { arquivo = arquivoRespostas(), agora = new Date() } = {}) {
  const alvo = new Set([].concat(ids).map((x) => String(x).trim().toLowerCase()).filter(Boolean));
  if (!existsSync(arquivo) || !alvo.size) return 0;
  const linhas = readFileSync(arquivo, 'utf8').split(/\r?\n/);
  let n = 0;
  const novas = linhas.map((l) => {
    if (!l.trim()) return l;
    try {
      const o = JSON.parse(l);
      if (o && alvo.has(String(o.pedido_id)) && !o.entregue) {
        n++;
        return JSON.stringify({ ...o, entregue: true, entregue_ts: agora.toISOString() });
      }
    } catch {}
    return l;
  });
  if (n) {
    const tmp = arquivo + '.tmp';
    writeFileSync(tmp, novas.join('\n'), 'utf8');
    renameSync(tmp, arquivo);
  }
  return n;
}

export const pendentes = (lista) => lista.filter((r) => !r.entregue);

/** RESPOSTA <pedido_id> <frente> <sessao> :: <pergunta curta> => <resposta> */
export function linhaVigia(r) {
  const pela = r.via === 'mestra' ? ' [pela-mestra]' : ''; // a mestra abriu o pedido: entrega à sessão dona da frente
  return `RESPOSTA ${r.pedido_id} ${r.frente || '-'} ${r.sessao || '-'}${pela} :: ${truncar(umaLinha(r.pergunta), PERGUNTA_CURTA)} => ${umaLinha(r.resposta)}`;
}

/** Junta a última resposta de cada pedido aos pedidos abertos do painel (campo `resposta`). */
export function anexarRespostas(esperando, respostas) {
  const ultima = new Map();
  for (const r of respostas) ultima.set(r.pedido_id, r);
  return esperando.map((p) => {
    const r = ultima.get(p.id);
    return r ? { ...p, resposta: { texto: r.resposta, ts: r.ts, entregue: !!r.entregue } } : p;
  });
}

/** Vigia: chama `cada` para cada resposta nova (chave ts+pedido). Devolve a função de parar. */
export function vigiar(cada, { arquivo = arquivoRespostas(), soNovas = false, intervalo = 1000 } = {}) {
  const vistas = new Set();
  const chave = (r) => r.ts + '|' + r.pedido_id;
  for (const r of lerRespostas(arquivo)) if (soNovas || r.entregue) vistas.add(chave(r));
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
    for (const r of lerRespostas(arquivo)) {
      const k = chave(r);
      if (vistas.has(k)) continue;
      vistas.add(k);
      if (!r.entregue) cada(r);
    }
  };
  olhar();
  const t = setInterval(olhar, intervalo);
  return () => clearInterval(t);
}

const direto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direto) {
  const a = lerArgs(process.argv.slice(2));
  try {
    if (a.pendentes) {
      console.log(JSON.stringify(pendentes(lerRespostas()), null, 2));
    } else if (a.entregue) {
      const ids = [].concat(a.entregue).join(',').split(',').map((x) => x.trim()).filter((x) => x && x !== 'true');
      if (!ids.length || ids.some((x) => !/^[a-z0-9]{4,12}$/i.test(x))) throw new Error('id inválido em --entregue');
      const n = marcarEntregue(ids);
      if (!n) {
        console.error('nenhuma resposta pendente para ' + ids.join(', '));
        process.exitCode = 1;
      } else console.log(`entregue: ${n} resposta${n > 1 ? 's' : ''} (${ids.join(', ')})`);
    } else if (a.vigiar) {
      const intervalo = Math.max(200, Number(a.intervalo) || 1000);
      // writeSync no fd 1: cada linha sai na hora, mesmo com a saída num arquivo ou pipe
      vigiar((r) => writeSync(1, linhaVigia(r) + '\n'), { soNovas: a['so-novas'] === 'true', intervalo });
    } else {
      console.error('uso: node respostas.mjs --pendentes | --entregue <id>[,<id>] | --vigiar [--so-novas]');
      process.exitCode = 1;
    }
  } catch (e) {
    console.error('respostas: ' + e.message);
    process.exitCode = 1;
  }
}
