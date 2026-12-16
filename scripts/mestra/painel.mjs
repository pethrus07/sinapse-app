// Painel "de uma olhada" da sessão mestra: o que espera o Pedro e um cartão curto por sessão.
//
// Entra: mapa, eventos (hook + relato, em ordem) e vivas (`claude agents --json`). Sai:
//   esperando: [{ id, frente, frenteNome, sessao, sessaoNome, conta, texto, inteiro, ts, origem }]
//              tudo o que alguma sessão marcou como `precisa`, mais antigo primeiro
//   sessoes:   [{ sessao, nome, titulo, frente, frenteNome, conta, viva, estado, desde, agora,
//                 agoraInteiro, feitoHoje: [{ texto, inteiro, ts }], ultimoTs, discreta }]
//
// Formatos aceitos (todos convivem no mesmo eventos.jsonl):
//   relato novo   { origem: "relato", estado, agora, feito: [], precisa: [{ id, texto, inteiro }] }
//   relato antigo { origem: "relato", tipo: fez|fazendo|travou|espera-ok, texto, pede }
//   resolvido     { tipo: "resolvido", resolve: [ids] | "tudo" }  (de relatar.mjs ou do painel)
//   hook          { origem: "hook", tipo: inicio|parou|espera-ok|fim, texto }
//
// Regras:
//   - `precisa` de relato novo fica aberto até um `resolvido` (pelo id, ou "tudo" da sessão/frente).
//   - `espera-ok` de relato antigo vale até a mesma sessão relatar de novo (como era).
//   - pedido de permissão do hook some com o próximo evento de hook da sessão (como era).
//   - estado: esperando (tem precisa aberto) > viva (busy = trabalhando, senão parada) > último evento.
//   - "agora": a linha do relato novo; se a sessão parou mais de 10 min depois dele, a última fala.
//   - sessão parada (ou fechada) há mais de 30 min sem precisa = discreta.
import { createHash } from 'node:crypto';
import { frenteDe, truncar } from './nucleo.mjs';

export const LIMITE_LINHA = 120;
export const AGORA_VALE_MS = 10 * 60_000;
export const DISCRETA_MS = 30 * 60_000;

/** id curto e estável de um pedido (6 caracteres base36). */
export function idPedido(...partes) {
  return BigInt('0x' + createHash('sha1').update(partes.join('|')).digest('hex').slice(0, 12))
    .toString(36)
    .slice(-6)
    .padStart(6, '0');
}

/** Corta uma linha em `n` com "…"; devolve também o texto inteiro quando cortou. */
export function linhaCurta(s, n = LIMITE_LINHA) {
  const inteiro = String(s || '').replace(/\s+/g, ' ').trim();
  const texto = truncar(inteiro, n);
  return texto === inteiro ? { texto } : { texto, inteiro };
}

const mesmoDia = (a, b) => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
};

const ESTADO_DO_TIPO = { fazendo: 'trabalhando', fez: 'parada', travou: 'parada', 'espera-ok': 'esperando' };

/** "Central Alfa 02 · Pacote de hoje" -> "Pacote de hoje" (a frente já aparece no cartão). */
export function nomeCurto(titulo) {
  const t = String(titulo || '').trim();
  const i = t.indexOf(' · ');
  return i > 0 && t.slice(i + 3).trim() ? t.slice(i + 3).trim() : t;
}

export function painel(mapa, eventos, vivas = [], { agora = Date.now() } = {}) {
  const frentes = mapa?.frentes || [];
  const nomeFrente = (id) => frentes.find((f) => f.id === id)?.nome || (id && id !== 'sem-frente' ? id : 'Sem frente');
  const sessoes = new Map();
  const abertos = new Map(); // id -> pedido

  const garantir = (chave) => {
    if (!sessoes.has(chave))
      sessoes.set(chave, { sessao: chave, titulo: '', conta: '', frente: '', relato: null, hook: null, ultimoTs: '', feitoHoje: [], viva: null });
    return sessoes.get(chave);
  };
  const fechar = (pred) => {
    for (const [id, p] of abertos) if (pred(p)) abertos.delete(id);
  };

  for (const ev of eventos) {
    if (ev.tipo === 'resolvido') {
      const r = ev.resolve;
      if (r === 'tudo') fechar((p) => (ev.sessao ? p.sessao === ev.sessao : ev.frente ? p.frente === ev.frente : false));
      else for (const id of [].concat(r || [])) abertos.delete(String(id));
      continue;
    }
    const frente = ev.frente || frenteDe({ sessao: ev.sessao, titulo: ev.titulo, cwd: ev.cwd }, mapa)?.id || '';
    const chave = ev.sessao || 'relato-' + (frente || 'sem-frente');
    const s = garantir(chave);
    if (frente && (!s.frente || ev.origem === 'relato')) s.frente = frente;
    if (ev.titulo) s.titulo = ev.titulo;
    if (ev.conta) s.conta = ev.conta;
    s.ultimoTs = ev.ts;
    const hoje = mesmoDia(Date.parse(ev.ts), agora);
    const base = { sessao: chave, frente: s.frente, ts: ev.ts };

    if (ev.origem === 'relato') {
      fechar((p) => p.sessao === chave && p.origem === 'relato-antigo');
      if (ev.estado) {
        s.relato = { ts: ev.ts, estado: ev.estado, agora: ev.agora || '', agoraInteiro: ev.agoraInteiro || '' };
        if (hoje)
          (ev.feito || []).forEach((t, i) => s.feitoHoje.push({ texto: t, inteiro: ev.feitoInteiro?.[i] || '', ts: ev.ts }));
        for (const p of ev.precisa || []) if (p && p.id) abertos.set(p.id, { ...base, id: p.id, texto: p.texto, inteiro: p.inteiro || '', origem: 'relato' });
      } else {
        const curta = linhaCurta(ev.texto);
        const travou = ev.tipo === 'travou';
        s.relato = {
          ts: ev.ts,
          estado: ESTADO_DO_TIPO[ev.tipo] || 'parada',
          agora: (travou ? 'Travou: ' : '') + curta.texto,
          agoraInteiro: curta.inteiro ? (travou ? 'Travou: ' : '') + curta.inteiro : '',
        };
        if (ev.tipo === 'fez' && hoje && ev.texto) s.feitoHoje.push({ texto: curta.texto, inteiro: curta.inteiro || '', ts: ev.ts });
        if (ev.tipo === 'espera-ok') {
          const c = linhaCurta(ev.pede || ev.texto || 'pede seu OK');
          const id = idPedido(chave, ev.ts, 'antigo');
          abertos.set(id, { ...base, id, texto: c.texto, inteiro: c.inteiro || '', origem: 'relato-antigo' });
        }
      }
    } else {
      fechar((p) => p.sessao === chave && p.origem === 'hook');
      s.hook = ev;
      if (ev.tipo === 'espera-ok') {
        const c = linhaCurta('Pedido de permissão' + (ev.texto ? ': ' + ev.texto : ''));
        const id = idPedido(chave, ev.ts, 'hook');
        abertos.set(id, { ...base, id, texto: c.texto, inteiro: c.inteiro || '', origem: 'hook' });
      }
    }
  }

  // sessões vivas (as duas contas): entram mesmo sem evento; viva que já tem evento fica na frente dele
  for (const v of vivas) {
    if (!v || !v.sessionId) continue;
    const s = garantir(v.sessionId);
    if (!s.frente) s.frente = frenteDe({ sessao: v.sessionId, titulo: v.name, cwd: v.cwd }, mapa)?.id || '';
    s.viva = { status: v.status || '', esperando: v.waitingFor || '' };
    if (v.name && !s.titulo) s.titulo = v.name;
    if (v.conta) s.conta = v.conta;
    const temPedido = [...abertos.values()].some((p) => p.sessao === s.sessao);
    if (!temPedido && /permiss|aprova|approv/i.test(s.viva.esperando)) {
      const id = idPedido(s.sessao, 'viva');
      abertos.set(id, { sessao: s.sessao, frente: s.frente, ts: new Date(agora).toISOString(), id, texto: 'Pedido de permissão', inteiro: '', origem: 'viva' });
    }
  }

  const pedidosDa = (chave) => [...abertos.values()].filter((p) => p.sessao === chave);
  const lista = [];
  for (const s of sessoes.values()) {
    const ultimoMs = Date.parse(s.ultimoTs || 0) || 0;
    if (!s.viva && !(ultimoMs && mesmoDia(ultimoMs, agora)) && !pedidosDa(s.sessao).length) continue;

    let estado;
    if (pedidosDa(s.sessao).length) estado = 'esperando';
    else if (s.viva) estado = /busy|running|working/i.test(s.viva.status) ? 'trabalhando' : 'parada';
    else {
      const rMs = Date.parse(s.relato?.ts || 0) || 0;
      const hMs = Date.parse(s.hook?.ts || 0) || 0;
      if (hMs >= rMs && s.hook) estado = s.hook.tipo === 'fim' ? 'fechada' : s.hook.tipo === 'inicio' ? 'trabalhando' : 'parada';
      else estado = s.relato?.estado === 'esperando' ? 'parada' : s.relato?.estado || 'parada';
    }

    // "agora": o relato curto vale até a sessão parar de novo bem depois dele
    let agoraTxt = '';
    let agoraInteiro = '';
    const r = s.relato;
    const h = s.hook;
    const parouDepois = h && h.tipo === 'parou' && r && Date.parse(h.ts) - Date.parse(r.ts) > AGORA_VALE_MS;
    if (r && r.agora && !parouDepois) {
      agoraTxt = r.agora;
      agoraInteiro = r.agoraInteiro;
    } else if (h && h.tipo === 'parou' && h.texto) {
      const c = linhaCurta(h.texto);
      agoraTxt = c.texto;
      agoraInteiro = c.inteiro || '';
    } else if (r && r.agora) {
      agoraTxt = r.agora;
      agoraInteiro = r.agoraInteiro;
    }

    const discreta = (estado === 'parada' || estado === 'fechada') && agora - ultimoMs > DISCRETA_MS;
    lista.push({
      sessao: s.sessao,
      nome: truncar(nomeCurto(s.titulo) || (s.sessao.startsWith('relato-') ? 'Relatos sem sessão' : s.sessao.slice(0, 8)), 60),
      titulo: s.titulo,
      frente: s.frente || 'sem-frente',
      frenteNome: nomeFrente(s.frente),
      conta: s.conta,
      viva: !!s.viva,
      estado,
      agora: agoraTxt,
      agoraInteiro,
      feitoHoje: s.feitoHoje,
      ultimoTs: s.ultimoTs || '',
      discreta,
    });
  }
  const ordem = { esperando: 0, trabalhando: 1, parada: 2, fechada: 3 };
  lista.sort(
    (a, b) =>
      a.discreta - b.discreta || ordem[a.estado] - ordem[b.estado] || (Date.parse(b.ultimoTs || 0) || 0) - (Date.parse(a.ultimoTs || 0) || 0),
  );

  const porSessao = new Map(lista.map((s) => [s.sessao, s]));
  const esperando = [...abertos.values()]
    .map((p) => {
      const s = porSessao.get(p.sessao) || sessoes.get(p.sessao);
      const frente = p.frente || s?.frente || 'sem-frente';
      return {
        ...p,
        frente,
        frenteNome: nomeFrente(frente),
        sessaoNome: s ? s.nome || nomeCurto(s.titulo) : '',
        conta: s?.conta || '',
      };
    })
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));

  return { esperando, sessoes: lista };
}
