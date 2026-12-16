// Painel "de uma olhada" da sessão mestra: o que espera o Pedro e um cartão curto por sessão.
//
// Entra: mapa, eventos (hook + relato, em ordem) e vivas (`claude agents --json`). Sai:
//   esperando:  [{ id, frente, frenteNome, sessao, sessaoNome, conta, bloco, blocoConta, fonte, pelaMestra,
//                  texto, inteiro, ts, origem, situacao, resposta?, mensagem?, para?, semTexto? }] o que espera o Pedro: pedido sem
//                  resposta (situacao "aberto") e pedido
//                  respondido há mais de 30 min que a sessão não fechou ("vencido"), mais antigo primeiro
//   respondidos: [mesmo formato, situacao "respondido"] o Pedro respondeu há menos de 30 min e a sessão
//                  ainda não fechou com --resolvido: não conta como "esperando você"
//   sessoes:    [{ sessao, nome, titulo, frente, frenteNome, conta, viva, estado, selo, agora,
//                  agoraInteiro, feitoHoje: [{ texto, inteiro, ts, resposta?, respostaTs? }], ultimoTs, discreta }]
//   (resposta = { texto, ts, entregue, entregueTs, textoEditado? }: a última de respostas.jsonl para o pedido)
//   pedido de PERMISSÃO (hook de Notification ou sessão viva esperando aprovação): `permissao: true` e `ferramenta` (o nome
//   da ferramenta que a sessão quer usar). Só se aprova na aba da sessão: o painel não o responde (o servidor recusa).
//   pedido de envio (relatar.mjs --mensagem/--para): `mensagem` = o texto inteiro para o Pedro aprovar na gaveta,
//   `para` = quem · canal; `semTexto` = pedia para mandar algo e veio sem o texto ("texto não anexado")
//
// Formatos aceitos (todos convivem no mesmo eventos.jsonl):
//   relato novo   { origem: "relato", estado, agora, feito: [], precisa: [{ id, texto, inteiro }] }
//   relato antigo { origem: "relato", tipo: fez|fazendo|travou|espera-ok, texto, pede }
//   resolvido     { tipo: "resolvido", resolve: [ids] | "tudo" }  (de relatar.mjs ou do painel)
//   hook          { origem: "hook", tipo: inicio|parou|espera-ok|fim, texto }
//
// Regras:
//   - `precisa` de relato novo fica aberto até um `resolvido` (pelo id, ou "tudo" da sessão/frente).
//   - FRENTE FIXA (16/12/2026): a frente da sessão vem do mapa (id em `sessoes` ou `dona`) e não muda com o
//     relato; só sessão fora do mapa cai na frente do último relato. Cada pedido tem a SUA frente (`frente`),
//     `sessao` = quem pediu, `bloco` = o cartão onde aparece e `fonte` = de onde veio (`--fonte`).
//   - pedido de OUTRA frente (a mestra abrindo em nome dela com `--para-frente X --origem mestra`, ou relato
//     antigo cuja `--frente` não era a da sessão) aparece no cartão da FRENTE X (a dona dela, senão a sessão mais
//     recente da frente, senão um cartão da frente) com `pelaMestra`; o relato dele (estado, agora, feito) não
//     mexe no cartão de quem pediu.
//   - `espera-ok` de relato antigo vale até a mesma sessão relatar de novo (como era).
//   - pedido de permissão do hook some com o próximo evento de hook da sessão (como era).
//   - pedido respondido pelo painel (respostas.jsonl) sai do "esperando": a sessão vai para trabalhando com o
//     selo "fazendo" (fazendo o que você pediu). Passados 30 min da resposta sem o --resolvido, volta para
//     esperando com o selo "nao-executada" (sua resposta ainda não foi executada): nada some.
//   - pedido respondido fechado por `resolvido` entra no "feito hoje" da sessão, com a resposta e a hora.
//   - estado: esperando (tem precisa sem resposta ou vencido) > respondido (trabalhando) > viva (busy =
//     trabalhando, senão parada) > último evento.
//   - "agora": a linha do relato novo; se a sessão parou mais de 10 min depois dele, a última fala.
//   - sessão parada (ou fechada) há mais de 30 min sem precisa = discreta.
import { createHash } from 'node:crypto';
import { frenteDe, frenteFixaDaSessao, pedidoDeFora, truncar } from './nucleo.mjs';

export const LIMITE_LINHA = 120;
export const AGORA_VALE_MS = 10 * 60_000;
export const DISCRETA_MS = 30 * 60_000;
/** Resposta do Pedro que a sessão não fechou em 30 min volta a esperar por ele. */
export const RESPOSTA_VENCE_MS = 30 * 60_000;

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

/** "Claude needs your permission to use Bash" -> "Bash" (vazio quando a mensagem não diz a ferramenta). */
export function ferramentaDaPermissao(texto) {
  const m = /\b(?:to use|para usar|usar)\s+(.+?)\s*[.:]?\s*$/i.exec(String(texto || '').replace(/\s+/g, ' ').trim());
  return m ? truncar(m[1], 60) : '';
}

/** Os campos de um pedido de envio (texto, destino e a marca "sem texto") que passam do relato para o painel. */
const envioDe = (p) => ({
  ...(p.mensagem ? { mensagem: p.mensagem } : {}),
  ...(p.para ? { para: p.para } : {}),
  ...(p.semTexto ? { semTexto: true } : {}),
});

export function painel(mapa, eventos, vivas = [], { agora = Date.now(), respostas = [] } = {}) {
  const frentes = mapa?.frentes || [];
  // respostas do Pedro por pedido, em ordem de hora (a última vale)
  const respostasDe = new Map();
  for (const r of respostas) {
    if (!r || typeof r.pedido_id !== 'string' || !Date.parse(r.ts)) continue;
    if (!respostasDe.has(r.pedido_id)) respostasDe.set(r.pedido_id, []);
    respostasDe.get(r.pedido_id).push(r);
  }
  for (const l of respostasDe.values()) l.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const respostaAte = (id, ateMs) => {
    const l = respostasDe.get(id) || [];
    for (let i = l.length - 1; i >= 0; i--) if (Date.parse(l[i].ts) <= ateMs) return l[i];
    return null;
  };
  const nomeFrente = (id) => frentes.find((f) => f.id === id)?.nome || (id && id !== 'sem-frente' ? id : 'Sem frente');
  const sessoes = new Map();
  const abertos = new Map(); // id -> pedido
  const fechadosComResposta = []; // pedidos respondidos e fechados hoje: viram "feito hoje" quando o cartão (bloco) for conhecido

  const garantir = (chave) => {
    if (!sessoes.has(chave))
      sessoes.set(chave, { sessao: chave, titulo: '', conta: '', frente: '', relato: null, hook: null, ultimoTs: '', feitoHoje: [], viva: null });
    return sessoes.get(chave);
  };
  const fechar = (pred) => {
    const fechados = [];
    for (const [id, p] of abertos)
      if (pred(p)) {
        abertos.delete(id);
        fechados.push(p);
      }
    return fechados;
  };

  for (const ev of eventos) {
    if (ev.tipo === 'resolvido') {
      const r = ev.resolve;
      const ids = r === 'tudo' ? null : new Set([].concat(r || []).map(String));
      const fechados = fechar((p) =>
        ids ? ids.has(p.id) : ev.sessao ? p.sessao === ev.sessao : ev.frente ? p.frente === ev.frente : false,
      );
      // pedido que o Pedro respondeu e a sessão fechou: vira "feito hoje", com a resposta dada
      const evMs = Date.parse(ev.ts) || 0;
      if (evMs && mesmoDia(evMs, agora))
        for (const p of fechados) {
          const resp = respostaAte(p.id, evMs);
          if (resp) fechadosComResposta.push({ p, ts: ev.ts, resposta: resp.resposta, respostaTs: resp.ts });
        }
      continue;
    }
    const fixa = frenteFixaDaSessao(ev.sessao, mapa);
    const frente = ev.frente || fixa || frenteDe({ sessao: ev.sessao, titulo: ev.titulo, cwd: ev.cwd }, mapa)?.id || '';
    const chave = ev.sessao || 'relato-' + (frente || 'sem-frente');
    const s = garantir(chave);
    if (ev.titulo) s.titulo = ev.titulo;
    if (ev.conta) s.conta = ev.conta;
    s.ultimoTs = ev.ts;
    const hoje = mesmoDia(Date.parse(ev.ts), agora);

    // pedido de OUTRA frente: vai para o cartão dela; o resto do relato não vale para quem pediu
    if (pedidoDeFora(ev, mapa)) {
      const itens = ev.estado
        ? ev.precisa || []
        : ev.tipo === 'espera-ok'
          ? [{ id: idPedido(chave, ev.ts, 'antigo'), ...linhaCurta(ev.pede || ev.texto || 'pede seu OK') }]
          : [];
      for (const p of itens)
        if (p && p.id)
          abertos.set(p.id, {
            sessao: chave, frente: ev.frente, ts: ev.ts, id: p.id, texto: p.texto, inteiro: p.inteiro || '',
            fonte: p.fonte || '', origem: ev.estado ? 'relato' : 'relato-antigo', pelaMestra: true, ...envioDe(p),
          });
      continue;
    }

    // a frente da sessão é a do mapa; só sessão fora do mapa segue o último relato
    if (fixa) s.frente = fixa;
    else if (frente && (!s.frente || ev.origem === 'relato')) s.frente = frente;
    const base = { sessao: chave, frente: s.frente, ts: ev.ts };

    if (ev.origem === 'relato') {
      fechar((p) => p.sessao === chave && p.origem === 'relato-antigo');
      if (ev.estado) {
        s.relato = { ts: ev.ts, estado: ev.estado, agora: ev.agora || '', agoraInteiro: ev.agoraInteiro || '' };
        if (hoje)
          (ev.feito || []).forEach((t, i) => s.feitoHoje.push({ texto: t, inteiro: ev.feitoInteiro?.[i] || '', ts: ev.ts }));
        for (const p of ev.precisa || [])
          if (p && p.id) abertos.set(p.id, { ...base, id: p.id, texto: p.texto, inteiro: p.inteiro || '', fonte: p.fonte || '', origem: 'relato', ...envioDe(p) });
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
          abertos.set(id, { ...base, id, texto: c.texto, inteiro: c.inteiro || '', fonte: ev.fonte || '', origem: 'relato-antigo' });
        }
      }
    } else {
      fechar((p) => p.sessao === chave && p.origem === 'hook');
      s.hook = ev;
      if (ev.tipo === 'espera-ok') {
        const c = linhaCurta('Pedido de permissão' + (ev.texto ? ': ' + ev.texto : ''));
        const id = idPedido(chave, ev.ts, 'hook');
        abertos.set(id, { ...base, id, texto: c.texto, inteiro: c.inteiro || '', origem: 'hook', permissao: true, ferramenta: ferramentaDaPermissao(ev.texto) });
      }
    }
  }

  // sessões vivas (as duas contas): entram mesmo sem evento; viva que já tem evento fica na frente dele
  for (const v of vivas) {
    if (!v || !v.sessionId) continue;
    const s = garantir(v.sessionId);
    const fixaViva = frenteFixaDaSessao(v.sessionId, mapa);
    if (fixaViva) s.frente = fixaViva;
    else if (!s.frente) s.frente = frenteDe({ sessao: v.sessionId, titulo: v.name, cwd: v.cwd }, mapa)?.id || '';
    s.viva = { status: v.status || '', esperando: v.waitingFor || '' };
    if (v.name && !s.titulo) s.titulo = v.name;
    if (v.conta) s.conta = v.conta;
    const temPedido = [...abertos.values()].some((p) => p.sessao === s.sessao);
    if (!temPedido && /permiss|aprova|approv/i.test(s.viva.esperando)) {
      const id = idPedido(s.sessao, 'viva');
      abertos.set(id, {
        sessao: s.sessao, frente: s.frente, ts: new Date(agora).toISOString(), id, texto: 'Pedido de permissão', inteiro: '', origem: 'viva',
        permissao: true, ferramenta: ferramentaDaPermissao(s.viva.esperando),
      });
    }
  }

  // Onde cada pedido aparece (o "bloco"): o cartão de quem pediu; o pedido de outra frente vai para o cartão
  // da frente dele: a sessão dona dela, senão a mais recente da frente, senão um cartão da própria frente.
  const alvos = new Map();
  const alvoDaFrente = (frente) => {
    if (alvos.has(frente)) return alvos.get(frente);
    const donaCurta = String(frentes.find((f) => f.id === frente)?.dona || '').toLowerCase().slice(0, 8);
    const daFrente = [...sessoes.values()].filter((x) => x.frente === frente && !x.sintetica);
    let alvo =
      (donaCurta && daFrente.find((x) => x.sessao.toLowerCase().startsWith(donaCurta))) ||
      daFrente.sort((a, b) => (Date.parse(b.ultimoTs || 0) || 0) - (Date.parse(a.ultimoTs || 0) || 0))[0];
    if (!alvo) {
      alvo = garantir('frente:' + frente);
      alvo.sintetica = true;
      alvo.frente = frente;
    }
    alvos.set(frente, alvo.sessao);
    return alvo.sessao;
  };
  const blocoDe = (p) => (p.pelaMestra ? alvoDaFrente(p.frente) : p.sessao);
  for (const p of abertos.values()) p.bloco = blocoDe(p);
  for (const { p, ts, resposta, respostaTs } of fechadosComResposta)
    sessoes.get(blocoDe(p))?.feitoHoje.push({ texto: p.texto, inteiro: p.inteiro || '', ts, resposta, respostaTs });
  for (const s of sessoes.values())
    if (s.sintetica) s.ultimoTs = [...abertos.values()].filter((p) => p.bloco === s.sessao).map((p) => p.ts).sort().at(-1) || '';

  // situação de cada pedido aberto pela última resposta do Pedro
  for (const p of abertos.values()) {
    const r = respostaAte(p.id, agora);
    if (!r) {
      p.situacao = 'aberto';
      continue;
    }
    p.resposta = { texto: r.resposta, ts: r.ts, entregue: !!r.entregue, entregueTs: r.entregue_ts || '', ...(r.texto_editado ? { textoEditado: r.texto_editado } : {}) };
    p.situacao = agora - Date.parse(r.ts) > RESPOSTA_VENCE_MS ? 'vencido' : 'respondido';
  }
  const todosDa = (chave) => [...abertos.values()].filter((p) => p.bloco === chave);
  const pedidosDa = (chave) => todosDa(chave).filter((p) => p.situacao !== 'respondido');
  const lista = [];
  for (const s of sessoes.values()) {
    const ultimoMs = Date.parse(s.ultimoTs || 0) || 0;
    if (!s.viva && !(ultimoMs && mesmoDia(ultimoMs, agora)) && !todosDa(s.sessao).length) continue;

    const aguardando = pedidosDa(s.sessao);
    const respondidos = todosDa(s.sessao).length - aguardando.length;
    let estado;
    let selo = '';
    if (aguardando.length) {
      estado = 'esperando';
      if (aguardando.every((p) => p.situacao === 'vencido')) selo = 'nao-executada';
    } else if (respondidos) {
      estado = 'trabalhando';
      selo = 'fazendo';
    } else if (s.viva) estado = /busy|running|working/i.test(s.viva.status) ? 'trabalhando' : 'parada';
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
      nome: truncar(nomeCurto(s.titulo) || (s.sintetica ? nomeFrente(s.frente) : s.sessao.startsWith('relato-') ? 'Relatos sem sessão' : s.sessao.slice(0, 8)), 60),
      titulo: s.titulo,
      frente: s.frente || 'sem-frente',
      frenteNome: nomeFrente(s.frente),
      conta: s.conta,
      viva: !!s.viva,
      estado,
      selo,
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
  const completar = (p) => {
    const s = porSessao.get(p.sessao) || sessoes.get(p.sessao); // quem pediu
    const b = porSessao.get(p.bloco) || sessoes.get(p.bloco); // onde aparece
    const frente = p.frente || s?.frente || 'sem-frente';
    return {
      ...p,
      frente,
      frenteNome: nomeFrente(frente),
      sessaoNome: s ? s.nome || nomeCurto(s.titulo) : '',
      conta: s?.conta || '',
      blocoConta: b?.conta || '',
      fonte: p.fonte || '',
      pelaMestra: !!p.pelaMestra,
    };
  };
  const porHora = (a, b) => Date.parse(a.ts) - Date.parse(b.ts);
  const todos = [...abertos.values()].map(completar).sort(porHora);
  const esperando = todos.filter((p) => p.situacao !== 'respondido');
  const respondidos = todos.filter((p) => p.situacao === 'respondido');

  return { esperando, respondidos, sessoes: lista };
}
