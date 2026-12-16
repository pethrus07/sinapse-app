// Núcleo da "sessão mestra": mapa das frentes, eventos das sessões e retrato por frente.
//
// O mapa mora no vault (`99-MOCS/MESTRA.md`, bloco ```mestra em JSON); este repo é público e não
// traz nome de frente, sessão ou cliente. Os eventos moram fora do git, em
// `~/.sinapse/mestra/eventos.jsonl` (ou SINAPSE_ESTADO/mestra), uma linha JSON por evento.
//
// Variáveis de ambiente (todas opcionais; servem ao e2e e aos testes):
//   VAULT_PATH               vault (padrão: ../sinapse ao lado do app)
//   SINAPSE_ESTADO           pasta de estado local (padrão: ~/.sinapse)
//   SINAPSE_MESTRA_AGENTES   arquivo JSON { principal: [...], conta2: [...] } no lugar de `claude agents --json`
//   SINAPSE_MESTRA_POOL      pasta dos transcritos (padrão: o `pool` do mapa)
//   SINAPSE_MESTRA_SIMULAR=1 o abrir nunca dispara o VS Code (só diz o que faria)
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFile } from 'node:child_process';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = resolve(AQUI, '..', '..');

export const TIPOS_HOOK = ['inicio', 'parou', 'espera-ok', 'fim'];
export const TIPOS_RELATO = ['fez', 'fazendo', 'travou', 'espera-ok'];
export const DIAS_PAINEL = 7;

export const caminhoVault = () => (process.env.VAULT_PATH ? resolve(process.env.VAULT_PATH) : resolve(APP_ROOT, '..', 'sinapse'));
export const pastaEstado = () =>
  join(process.env.SINAPSE_ESTADO ? resolve(process.env.SINAPSE_ESTADO) : join(homedir(), '.sinapse'), 'mestra');
export const arquivoEventos = () => join(pastaEstado(), 'eventos.jsonl');

/** "~/x" -> caminho absoluto na home. */
export function expandir(p) {
  if (!p) return '';
  return p.startsWith('~') ? join(homedir(), p.slice(1).replace(/^[\\/]/, '')) : p;
}

/* ---------------- mapa ---------------- */

const BLOCO = /```mestra\s*\r?\n([\s\S]*?)```/;

/** Lê o bloco ```mestra de um texto markdown. Bloco ausente ou JSON quebrado -> erro claro. */
export function lerMapaDeTexto(texto) {
  const m = BLOCO.exec(texto || '');
  if (!m) throw new Error('MESTRA.md sem bloco ```mestra');
  const mapa = JSON.parse(m[1]);
  if (!Array.isArray(mapa.frentes)) throw new Error('bloco ```mestra sem "frentes"');
  for (const f of mapa.frentes) {
    f.titulos = f.titulos || [];
    f.pastas = f.pastas || [];
    f.sessoes = (f.sessoes || []).map((s) => String(s).toLowerCase());
    f.notas = f.notas || [];
  }
  return mapa;
}

export function lerMapa(vault = caminhoVault()) {
  return lerMapaDeTexto(readFileSync(join(vault, '99-MOCS', 'MESTRA.md'), 'utf8'));
}

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const idCurto = (s) => String(s || '').toLowerCase().slice(0, 8);

/**
 * Frente que o MAPA dá a uma sessão: o id (8 primeiros caracteres) está em `sessoes` ou é a `dona`.
 * Sessão fora do mapa -> '' (só aí vale a frente do último relato). Vale para a vida toda da sessão:
 * relato com outra `--frente` não a muda de frente.
 */
export function frenteFixaDaSessao(sessao, mapa) {
  const curto = idCurto(sessao);
  if (!curto) return '';
  const f = (mapa?.frentes || []).find((x) => (x.sessoes || []).includes(curto) || idCurto(x.dona) === curto);
  return f ? f.id : '';
}

/**
 * O evento é um pedido de OUTRA frente que não a da sessão que relatou? Sessão no mapa: a `frente` do
 * relato difere da frente dela. Sessão fora do mapa: só o que vem marcado `via: 'mestra'` (a mestra
 * abrindo o pedido em nome da frente). Hook e evento sem `frente` nunca são.
 */
export function pedidoDeFora(ev, mapa) {
  if (!ev || ev.origem !== 'relato' || !ev.frente) return false;
  const fixa = frenteFixaDaSessao(ev.sessao, mapa);
  return fixa ? ev.frente !== fixa : ev.via === 'mestra';
}

/**
 * Frente de uma sessão. Ordem: id (8 primeiros caracteres) em `sessoes` ou `dona`; título começando por um
 * dos `titulos`; uma pasta do cwd igual a uma das `pastas`. Nada casou -> null.
 */
export function frenteDe({ sessao, titulo, cwd }, mapa) {
  const frentes = mapa?.frentes || [];
  const curto = idCurto(sessao);
  if (curto) {
    const f = frentes.find((x) => x.sessoes.includes(curto) || idCurto(x.dona) === curto);
    if (f) return f;
  }
  const t = semAcento(titulo);
  if (t) {
    // o prefixo mais longo vence ("Central Alfa" antes de "Alfa")
    let melhor = null;
    let tam = 0;
    for (const f of frentes)
      for (const p of f.titulos) {
        const q = semAcento(p);
        if (q && t.startsWith(q) && q.length > tam) {
          melhor = f;
          tam = q.length;
        }
      }
    if (melhor) return melhor;
  }
  if (cwd) {
    const partes = String(cwd).split(/[\\/]+/).map((x) => x.toLowerCase());
    for (const f of frentes) if (f.pastas.some((p) => partes.includes(String(p).toLowerCase()))) return f;
  }
  return null;
}

/* ---------------- contas ---------------- */

/** "principal" ou "conta2", pelo CLAUDE_CONFIG_DIR (sem ele, a principal). */
export function contaDe(configDir = process.env.CLAUDE_CONFIG_DIR) {
  return /conta2/i.test(String(configDir || '')) ? 'conta2' : 'principal';
}

export function dadosDaConta(mapa, conta) {
  const c = (mapa?.contas || {})[conta] || {};
  const padraoDir = conta === 'conta2' ? '~/.claude-conta2' : '~/.claude';
  return {
    configDir: expandir(c.config_dir || padraoDir),
    vscodeUserData: expandir(c.vscode_user_data || (conta === 'conta2' ? '~/.vscode-conta2-data' : '')),
  };
}

/* ---------------- eventos ---------------- */

export function truncar(s, n = 200) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

export function gravarEvento(ev, arquivo = arquivoEventos()) {
  mkdirSync(dirname(arquivo), { recursive: true });
  appendFileSync(arquivo, JSON.stringify(ev) + '\n', 'utf8');
}

/** Parser tolerante: linha quebrada é pulada; só os eventos desde `desdeMs` (0 = todos). */
export function lerEventosDeTexto(texto, desdeMs = 0) {
  const out = [];
  for (const linha of String(texto || '').split(/\r?\n/)) {
    if (!linha.trim()) continue;
    let ev;
    try {
      ev = JSON.parse(linha);
    } catch {
      continue;
    }
    if (!ev || typeof ev !== 'object' || !ev.ts || !ev.tipo) continue;
    const ms = Date.parse(ev.ts);
    if (Number.isNaN(ms) || ms < desdeMs) continue;
    out.push(ev);
  }
  return out.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
}

export function lerEventos(desdeMs = 0, arquivo = arquivoEventos()) {
  if (!existsSync(arquivo)) return [];
  return lerEventosDeTexto(readFileSync(arquivo, 'utf8'), desdeMs);
}

/* ---------------- transcrito (leitura incremental, ideia do hooks/canais.py) ---------------- */

const ESTADO_TRANSCRITOS = () => join(pastaEstado(), 'transcritos.json');

function textoDoAssistente(obj) {
  const c = obj?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter((p) => p && p.type === 'text').map((p) => p.text).join(' ');
  return '';
}

/**
 * Lê o transcrito do offset salvo até a última linha completa e guarda título e última fala do
 * assistente. Custa só o pedaço novo do arquivo.
 */
export function varrerTranscrito(sessao, caminho) {
  let estado = {};
  try {
    estado = JSON.parse(readFileSync(ESTADO_TRANSCRITOS(), 'utf8'));
  } catch {}
  const info = estado[sessao] || { offset: 0, titulo: '', fala: '' };
  if (!caminho || !existsSync(caminho)) return info;
  const tam = statSync(caminho).size;
  if (tam < info.offset) info.offset = 0;
  if (tam > info.offset) {
    const fd = openSync(caminho, 'r');
    try {
      const buf = Buffer.alloc(tam - info.offset);
      readSync(fd, buf, 0, buf.length, info.offset);
      const corte = buf.lastIndexOf(0x0a) + 1;
      info.offset += corte;
      for (const linha of buf.subarray(0, corte).toString('utf8').split('\n')) {
        if (linha.includes('"custom-title"') || (!info.manual && linha.includes('"ai-title"'))) {
          try {
            const o = JSON.parse(linha);
            if (o.type === 'custom-title' && o.customTitle) {
              info.titulo = o.customTitle;
              info.manual = true;
            } else if (o.type === 'ai-title' && (o.aiTitle || o.title)) info.titulo = o.aiTitle || o.title;
          } catch {}
        } else if (linha.includes('"assistant"') && linha.includes('"text"')) {
          try {
            const o = JSON.parse(linha);
            if (o.type === 'assistant') {
              const t = textoDoAssistente(o);
              if (t.trim()) info.fala = truncar(t, 400);
            }
          } catch {}
        }
      }
    } finally {
      closeSync(fd);
    }
  }
  estado[sessao] = info;
  try {
    mkdirSync(pastaEstado(), { recursive: true });
    writeFileSync(ESTADO_TRANSCRITOS(), JSON.stringify(estado), 'utf8');
  } catch {}
  return info;
}

/** Nome da sessão no registro de vivas (<config>/sessions/<pid>.json), se estiver lá. */
export function nomeNoRegistro(sessao, configDir) {
  try {
    const dir = join(configDir, 'sessions');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      try {
        const o = JSON.parse(readFileSync(join(dir, f), 'utf8'));
        if (o.sessionId === sessao && o.name) return o.name;
      } catch {}
    }
  } catch {}
  return '';
}

/* ---------------- sessões vivas ---------------- */

/** `claude agents --json` de uma conta (com o CLAUDE_CONFIG_DIR dela). Falha -> []. */
export function agentesVivos(conta, mapa) {
  if (process.env.SINAPSE_MESTRA_AGENTES) {
    try {
      const o = JSON.parse(readFileSync(process.env.SINAPSE_MESTRA_AGENTES, 'utf8'));
      return (o[conta] || []).map((a) => ({ ...a, conta }));
    } catch {
      return [];
    }
  }
  const env = { ...process.env };
  if (conta === 'principal') delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = dadosDaConta(mapa, conta).configDir;
  const r = spawnSync('claude', ['agents', '--json'], { env, encoding: 'utf8', timeout: 8000, windowsHide: true });
  if (r.status !== 0 || !r.stdout) return [];
  try {
    const lista = JSON.parse(r.stdout);
    return Array.isArray(lista) ? lista.map((a) => ({ ...a, conta })) : [];
  } catch {
    return [];
  }
}

export function vivasDasContas(mapa) {
  return ['principal', 'conta2'].flatMap((c) => agentesVivos(c, mapa));
}

/** Igual ao agentesVivos, sem travar quem chama (o dev server do Vite). */
export function agentesVivosAsync(conta, mapa) {
  if (process.env.SINAPSE_MESTRA_AGENTES) return Promise.resolve(agentesVivos(conta, mapa));
  const env = { ...process.env };
  if (conta === 'principal') delete env.CLAUDE_CONFIG_DIR;
  else env.CLAUDE_CONFIG_DIR = dadosDaConta(mapa, conta).configDir;
  return new Promise((res) => {
    execFile('claude', ['agents', '--json'], { env, encoding: 'utf8', timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return res([]);
      try {
        const lista = JSON.parse(stdout);
        res(Array.isArray(lista) ? lista.map((a) => ({ ...a, conta })) : []);
      } catch {
        res([]);
      }
    });
  });
}

export async function vivasDasContasAsync(mapa) {
  const [a, b] = await Promise.all([agentesVivosAsync('principal', mapa), agentesVivosAsync('conta2', mapa)]);
  return [...a, ...b];
}

/* ---------------- retrato por frente ---------------- */

/**
 * Junta eventos e vivas por frente. Por sessão vale o último evento; "espera OK" é a sessão cujo
 * último evento é `espera-ok`, ou viva esperando o Pedro; "travada" é a cujo último relato é `travou`.
 */
export function retrato(mapa, eventos, vivas = []) {
  const porFrente = new Map();
  const garantir = (id) => {
    if (!porFrente.has(id)) {
      const f = (mapa.frentes || []).find((x) => x.id === id);
      porFrente.set(id, { id, nome: f ? f.nome : 'Sem frente', grupo: f?.grupo || '', canal: f?.canal || '', dona: f?.dona || '', sessoes: new Map() });
    }
    return porFrente.get(id);
  };
  for (const f of mapa.frentes || []) garantir(f.id);

  const sessaoDe = (fr, id) => {
    if (!fr.sessoes.has(id)) fr.sessoes.set(id, { sessao: id, titulo: '', conta: '', ultimo: null, ultimoRelato: null, ultimoHook: null, viva: null });
    return fr.sessoes.get(id);
  };

  for (const ev of eventos) {
    if (ev.tipo === 'resolvido') continue; // só o painel (painel.mjs) usa
    if (pedidoDeFora(ev, mapa)) continue; // o pedido é de outra frente: aparece lá (painel.mjs), não na da sessão que relatou
    const id = frenteFixaDaSessao(ev.sessao, mapa) || ev.frente || frenteDe({ sessao: ev.sessao, titulo: ev.titulo, cwd: ev.cwd }, mapa)?.id || 'sem-frente';
    const s = sessaoDe(garantir(id), ev.sessao || 'relato-' + id);
    if (ev.titulo) s.titulo = ev.titulo;
    if (ev.conta) s.conta = ev.conta;
    s.ultimo = ev;
    if (ev.origem === 'relato') s.ultimoRelato = ev;
    else s.ultimoHook = ev;
  }
  // sessão viva que já relatou fica na frente do relato, mesmo sem título no padrão
  const frenteDaSessao = new Map();
  for (const fr of porFrente.values()) for (const id of fr.sessoes.keys()) frenteDaSessao.set(id, fr.id);
  for (const v of vivas) {
    const id =
      frenteFixaDaSessao(v.sessionId, mapa) ||
      frenteDaSessao.get(v.sessionId) ||
      frenteDe({ sessao: v.sessionId, titulo: v.name, cwd: v.cwd }, mapa)?.id ||
      'sem-frente';
    const s = sessaoDe(garantir(id), v.sessionId);
    s.viva = { status: v.status || '', esperando: v.waitingFor || '', nome: v.name || '', pid: v.pid };
    if (v.name && !s.titulo) s.titulo = v.name;
    s.conta = v.conta || s.conta;
  }

  const frentes = [];
  for (const fr of porFrente.values()) {
    // o relato vale até a própria sessão relatar de novo (o "parou" do hook vem logo depois e não
    // apaga um pedido de OK); o espera-ok do hook (pedido de permissão) some com o próximo evento do hook
    const sessoes = [...fr.sessoes.values()].map((s) => ({
      ...s,
      esperaOk:
        s.ultimoRelato?.tipo === 'espera-ok' ||
        s.ultimoHook?.tipo === 'espera-ok' ||
        (!!s.viva && /permiss|aprova|approv/i.test(s.viva.esperando)),
      travada: s.ultimoRelato?.tipo === 'travou',
    }));
    sessoes.sort((a, b) => (Date.parse(b.ultimo?.ts || 0) || 0) - (Date.parse(a.ultimo?.ts || 0) || 0));
    const ultimo = sessoes.map((s) => s.ultimo).filter(Boolean).sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0] || null;
    if (fr.id === 'sem-frente' && !sessoes.length) continue;
    frentes.push({
      id: fr.id,
      nome: fr.nome,
      grupo: fr.grupo,
      canal: fr.canal,
      dona: fr.dona,
      ultimo,
      vivas: sessoes.filter((s) => s.viva).length,
      esperaOk: sessoes.filter((s) => s.esperaOk),
      travadas: sessoes.filter((s) => s.travada),
      sessoes,
    });
  }
  // quem espera o Pedro primeiro, depois a atividade mais recente
  frentes.sort(
    (a, b) =>
      (b.esperaOk.length > 0) - (a.esperaOk.length > 0) ||
      (Date.parse(b.ultimo?.ts || 0) || 0) - (Date.parse(a.ultimo?.ts || 0) || 0),
  );
  return frentes;
}

/* ---------------- pool: 8 caracteres -> uuid ---------------- */

export function caminhoPool(mapa) {
  return process.env.SINAPSE_MESTRA_POOL ? resolve(process.env.SINAPSE_MESTRA_POOL) : (mapa?.pool ? expandir(mapa.pool) : join(homedir(), '.claude', 'projects', homedir().replace(/[:\\/]/g, '-')));
}

/** uuid completo de uma sessão a partir do começo do id (procura `<id>*.jsonl` no pool). */
export function uuidDaSessao(curto, mapa) {
  const c = String(curto || '').toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c)) return c;
  if (!/^[0-9a-f-]{8,36}$/.test(c)) return null;
  try {
    const achados = readdirSync(caminhoPool(mapa)).filter((f) => f.toLowerCase().startsWith(c) && f.endsWith('.jsonl'));
    return achados.length === 1 ? achados[0].slice(0, -'.jsonl'.length) : null;
  } catch {
    return null;
  }
}
