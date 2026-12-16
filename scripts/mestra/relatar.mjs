// Uma sessão relata à mestra, em linhas curtas, para o painel "de uma olhada".
//
//   node relatar.mjs --frente <id> [--estado trabalhando|parada|esperando] [--agora "<1 linha>"]
//                    [--feito "<1 linha>"]... [--precisa "<pergunta sim/não ou OK pedido>"]...
//                    [--sessao <id>] [--nome "<nome da sessão>"] [--ref "card, arquivo ou commit"] [--sem-aviso]
//   node relatar.mjs --resolvido <id>[,<id>...]|tudo [--frente <id>] [--sessao <id>]
//
// Cada linha passa de 120 caracteres? Corta com "…" e guarda o texto inteiro à parte (o "Mais" do
// painel mostra). `--feito` e `--precisa` podem repetir. Com `--precisa` e sem `--estado`, o estado
// é "esperando". Cada `precisa` ganha um id curto (impresso aqui e mostrado no painel) e fica aberto
// até `--resolvido <id>` (ou `tudo`, da sessão ou da frente). Precisa novo = toast do Windows com
// "<frente>: <pergunta>", no máximo um por sessão a cada 5 min (`--sem-aviso` ou
// SINAPSE_MESTRA_SEM_AVISO=1 desliga).
//
// O relato leva o id (CLAUDE_CODE_SESSION_ID) e o NOME vivo da sessão (`--nome`, senão o registro
// <CONFIG>/sessions/*.json, senão `claude agents --json`): é o endereço do SendMessage com que a mestra
// entrega a resposta que o Pedro deu no painel (scripts/mestra/respostas.mjs).
//
// Formato antigo continua aceito: --tipo fez|fazendo|travou|espera-ok --texto "..." [--pede "..."].
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { lerMapa, contaDe, dadosDaConta, nomeNoRegistro, agentesVivos, gravarEvento, truncar, pastaEstado, TIPOS_RELATO } from './nucleo.mjs';
import { linhaCurta, idPedido } from './painel.mjs';

export const ESTADOS = ['trabalhando', 'parada', 'esperando'];
const TIPO_DO_ESTADO = { trabalhando: 'fazendo', parada: 'fez', esperando: 'espera-ok' };
export const AVISO_INTERVALO_MS = 5 * 60_000;

/** --chave valor; chave repetida vira lista. Flag sem valor = "true". */
export function lerArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) {
      const v = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      const nome = k.slice(2);
      a[nome] = nome in a ? [].concat(a[nome], v) : v;
    }
  }
  return a;
}

const lista = (v) => [].concat(v ?? []).map((x) => String(x).trim()).filter((x) => x && x !== 'true');
const sessaoDoAmbiente = (a, env) => (typeof a.sessao === 'string' ? a.sessao : '') || env.CLAUDE_SESSION_ID || env.CLAUDE_CODE_SESSION_ID || '';

/** Nome vivo da sessão: o do registro da conta (<CONFIG>/sessions/*.json), senão `claude agents --json`. */
export function nomeVivo(sessao, { mapa, conta, agentes = agentesVivos } = {}) {
  if (!sessao) return '';
  const doRegistro = nomeNoRegistro(sessao, dadosDaConta(mapa, conta).configDir);
  if (doRegistro) return doRegistro;
  try {
    return agentes(conta, mapa).find((v) => v.sessionId === sessao)?.name || '';
  } catch {
    return '';
  }
}

export function montarRelato(a, { mapa, conta, agora = new Date(), env = process.env, nome = '' }) {
  if (!a.frente) throw new Error('falta --frente');
  const f = (mapa.frentes || []).find((x) => x.id === a.frente);
  const sessao = sessaoDoAmbiente(a, env);
  const titulo = truncar(String((typeof a.nome === 'string' && a.nome !== 'true' ? a.nome : '') || nome || '').trim(), 120);
  const base = {
    ts: agora.toISOString(),
    sessao,
    conta,
    titulo,
    ...(titulo ? { sessaoNome: titulo } : {}),
    grupo: f?.grupo || '',
    frente: a.frente,
  };
  const aviso = f ? '' : `frente "${a.frente}" não está no MESTRA.md`;

  const novo = a.estado || a.agora || a.feito || a.precisa;
  if (!novo || a.tipo) {
    // formato antigo
    if (!TIPOS_RELATO.includes(a.tipo)) throw new Error('--tipo tem de ser ' + TIPOS_RELATO.join(' | ') + ' (ou use --agora/--feito/--precisa/--estado)');
    if (!a.texto) throw new Error('falta --texto');
    return {
      ev: { ...base, tipo: a.tipo, texto: truncar(a.texto, 200), pede: a.pede ? truncar(a.pede, 200) : '', ref: a.ref || '', origem: 'relato' },
      aviso,
    };
  }

  const precisaTxt = lista(a.precisa);
  const estado = a.estado && a.estado !== 'true' ? a.estado : precisaTxt.length ? 'esperando' : 'trabalhando';
  if (!ESTADOS.includes(estado)) throw new Error('--estado tem de ser ' + ESTADOS.join(' | '));
  const ag = typeof a.agora === 'string' && a.agora !== 'true' ? linhaCurta(a.agora) : { texto: '' };
  const feitos = lista(a.feito).map((t) => linhaCurta(t));
  const precisa = precisaTxt.map((t, i) => {
    const c = linhaCurta(t);
    return { id: idPedido(base.sessao, base.frente, base.ts, i, t), texto: c.texto, ...(c.inteiro ? { inteiro: c.inteiro } : {}) };
  });
  const ev = {
    ...base,
    tipo: TIPO_DO_ESTADO[estado],
    estado,
    agora: ag.texto,
    ...(ag.inteiro ? { agoraInteiro: ag.inteiro } : {}),
    feito: feitos.map((x) => x.texto),
    ...(feitos.some((x) => x.inteiro) ? { feitoInteiro: feitos.map((x) => x.inteiro || '') } : {}),
    precisa,
    // compatível com quem lê o formato antigo (estado.mjs, retrato)
    texto: ag.texto || feitos[0]?.texto || precisa[0]?.texto || '',
    pede: precisa[0]?.texto || '',
    ref: a.ref || '',
    origem: 'relato',
  };
  return { ev, aviso };
}

/** Evento que fecha pedidos: ids (lista) ou "tudo" (da sessão, senão da frente). */
export function montarResolvido(a, { conta = '', agora = new Date(), env = process.env, origem = 'relato' } = {}) {
  const bruto = lista(a.resolvido).join(',');
  if (!bruto) throw new Error('falta o id em --resolvido (ou "tudo")');
  const sessao = sessaoDoAmbiente(a, env);
  let resolve;
  if (bruto === 'tudo') {
    if (!sessao && !a.frente) throw new Error('--resolvido tudo precisa de --sessao ou --frente');
    resolve = 'tudo';
  } else {
    resolve = bruto.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (resolve.some((x) => !/^[a-z0-9]{4,12}$/.test(x))) throw new Error('id de pedido inválido');
  }
  return { ts: agora.toISOString(), sessao: resolve === 'tudo' ? sessao : '', conta, frente: a.frente || '', tipo: 'resolvido', resolve, origem };
}

/* ---------------- aviso (toast), no máximo um por sessão a cada 5 min ---------------- */

const ARQ_AVISOS = () => join(pastaEstado(), 'avisos.json');

export function deveAvisar(registro, chave, agoraMs = Date.now(), intervalo = AVISO_INTERVALO_MS) {
  const ultimo = Number(registro?.[chave] || 0);
  return !ultimo || agoraMs - ultimo >= intervalo;
}

export function textoDoAviso(ev, mapa) {
  const nome = (mapa.frentes || []).find((f) => f.id === ev.frente)?.nome || ev.frente;
  const mais = ev.precisa.length > 1 ? ` (+${ev.precisa.length - 1})` : '';
  return { titulo: 'Esperando você', texto: `${nome}: ${ev.precisa[0].texto}${mais}` };
}

async function avisar(ev, mapa) {
  if (!ev.precisa?.length || process.env.SINAPSE_MESTRA_SEM_AVISO === '1') return 'sem aviso';
  let reg = {};
  try {
    if (existsSync(ARQ_AVISOS())) reg = JSON.parse(readFileSync(ARQ_AVISOS(), 'utf8'));
  } catch {}
  const chave = ev.sessao || 'frente:' + ev.frente;
  if (!deveAvisar(reg, chave)) return 'aviso já dado há menos de 5 min';
  const { titulo, texto } = textoDoAviso(ev, mapa);
  const { toast } = await import('../lembretes/avisar.mjs');
  const ok = toast(titulo, texto);
  reg[chave] = Date.now();
  try {
    mkdirSync(pastaEstado(), { recursive: true });
    writeFileSync(ARQ_AVISOS(), JSON.stringify(reg), 'utf8');
  } catch {}
  return ok ? 'toast mostrado' : 'toast falhou';
}

async function cutucarPainel(ev) {
  if (process.env.SINAPSE_MESTRA_SEM_POST === '1') return;
  try {
    await fetch('http://localhost:5173/api/mestra/evento', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessao: ev.sessao, tipo: ev.tipo }),
      signal: AbortSignal.timeout(400),
    });
  } catch {}
}

const direto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direto) {
  (async () => {
    try {
      const a = lerArgs(process.argv.slice(2));
      if (a.resolvido) {
        const ev = montarResolvido(a, { conta: contaDe() });
        gravarEvento(ev);
        await cutucarPainel(ev);
        console.log(`resolvido na mestra: ${ev.resolve === 'tudo' ? 'tudo de ' + (ev.sessao || ev.frente) : ev.resolve.join(', ')}`);
        return;
      }
      let mapa = { frentes: [] };
      try {
        mapa = lerMapa();
      } catch (e) {
        console.error('aviso: mapa ilegível (' + e.message + ')');
      }
      const conta = contaDe();
      const sessao = sessaoDoAmbiente(a, process.env);
      const nome = typeof a.nome === 'string' && a.nome !== 'true' ? '' : nomeVivo(sessao, { mapa, conta });
      const { ev, aviso } = montarRelato(a, { mapa, conta, nome });
      gravarEvento(ev);
      if (aviso) console.error('aviso: ' + aviso);
      if (ev.estado) {
        console.log(`relatado à mestra: [${ev.frente}] ${ev.estado}${ev.agora ? ' · ' + ev.agora : ''}${ev.feito.length ? ` · feito ${ev.feito.length}` : ''}`);
        for (const p of ev.precisa) console.log(`  precisa [${p.id}] ${p.texto}   (resolver: --resolvido ${p.id})`);
        if (ev.precisa.length && a['sem-aviso'] !== 'true') console.log('  ' + (await avisar(ev, mapa)));
      } else {
        console.log(`relatado à mestra: [${ev.frente}] ${ev.tipo} · ${ev.texto}${ev.pede ? ' · pede: ' + ev.pede : ''}`);
      }
      await cutucarPainel(ev);
    } catch (e) {
      console.error('relatar: ' + e.message);
      process.exitCode = 1;
    }
  })();
}
