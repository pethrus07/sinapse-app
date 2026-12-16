// Uma sessão relata à mestra, em linhas curtas, para o painel "de uma olhada".
//
//   node relatar.mjs --frente <id> [--estado trabalhando|parada|esperando|aguardando|concluida] [--agora "<1 linha>"]
//                    [--feito "<1 linha>"]... [--precisa "<pergunta sim/não ou OK pedido>"]...
//                    [--fonte "<de onde veio o pedido>"]...
//                    [--sessao <id>] [--nome "<nome da sessão>"] [--ref "card, arquivo ou commit"] [--sem-aviso]
//   node relatar.mjs --frente <id> --estado aguardando --aguarda "<quem/o quê>" [--aguarda "..."]... [--fonte "<de onde veio>"] [--agora "<1 linha>"]
//   node relatar.mjs --frente <id> --estado concluida [--feito "<1 linha>"]... [--agora "<1 linha>"]
//   node relatar.mjs --para-frente <id> --origem mestra --fonte "<...>" --precisa "<...>"...   (só a mestra)
//   node relatar.mjs --resolvido <id>[,<id>...]|tudo [--frente <id>] [--sessao <id>]
//
// FRENTE FIXA (16/12/2026): a frente de uma sessão é a que o MESTRA.md dá a ela (id em `sessoes` ou `dona`).
// `--frente` diferente dela é RECUSADO ("este pedido é da frente X; peça à sessão dona da frente X"): quem
// relata pela frente errada embaralha o painel. A única saída é a mestra abrir o pedido em nome da frente
// dona: `--para-frente X --origem mestra --fonte "..."` (só `--precisa`; o pedido aparece no cartão da frente X
// com o selo "pela mestra", não no da mestra). Sessão fora do mapa relata por qualquer `--frente`, como antes.
//
// `--fonte` = de onde veio o pedido: id de card (CARD-1), id de ata, `whatsapp:<conversa>` ou `sessão` (a
// própria sessão). Uma para todos os `--precisa` ou uma por `--precisa`. Sem `--fonte` o relato sai com
// aviso; com `--para-frente` é obrigatória. A gaveta do painel mostra em "de onde veio".
//
// PEDIDO DE ENVIO (16/12/2026, regra do Pedro: "traga aqui a mensagem para eu aprovar, sempre"): todo `--precisa` que
// pede OK para mandar, postar ou publicar algo leva o TEXTO COMPLETO na gaveta do painel, para ele ler e aprovar ali:
//   --precisa "Mando ao Fulano?" --mensagem <arquivo.md|txt> (ou --mensagem-texto "<texto>") --para "<quem · canal>"
// O corpo guarda até 8000 caracteres (acima disso o relato é recusado: texto cortado aprovado não é o que sai), com
// as quebras de linha; o destino sai em `para` ("Fulano · WhatsApp"). Com vários `--precisa`, uma `--mensagem` por
// `--precisa` (na ordem) e um `--para` para todos ou um por pedido. Pedido de envio SEM mensagem (a pergunta fala em
// mandar/enviar/postar/publicar, ou veio `--para`) sai com aviso e o painel o marca "texto não anexado".
//
// KANBAN (16/12/2026): o painel tem as colunas Sua ação · Andando · Aguardando terceiros · Parado · Concluído hoje.
//   --estado aguardando = a sessão depende de algo DE FORA (pessoa, cliente, fornecedor, outra sessão, deploy...): cada
//   --aguarda diz quem/o quê ("fornecedor mandar o token"); obrigatório nesse estado, até 5 e até 300
//   caracteres cada (linha cortada em 120 com o inteiro à parte). --aguarda sem --estado = aguardando. --fonte opcional: uma
//   para todos ou uma por --aguarda (com --precisa no mesmo relato, a --fonte é dos pedidos). O cartão mostra "aguarda X ·
//   desde HH:MM" (desde = o primeiro relato seguido com o mesmo texto). Relato posterior com outro estado limpa o aguardando.
//   --estado concluida = terminou o que tinha, nada pendente: a sessão vai para "Concluído hoje" (não fica em Parado).
//   Parada há mais de 30 min sem pedido também conta como concluída; "parada" é quem parou no meio.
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
import { join, resolve } from 'node:path';
import { lerMapa, expandir, contaDe, dadosDaConta, nomeNoRegistro, agentesVivos, gravarEvento, truncar, pastaEstado, frenteFixaDaSessao, TIPOS_RELATO } from './nucleo.mjs';
import { linhaCurta, idPedido } from './painel.mjs';

export const ESTADOS = ['trabalhando', 'parada', 'esperando', 'aguardando', 'concluida'];
// aguardando e concluida saem como "fez" para quem lê o formato antigo (a sessão não está trabalhando)
const TIPO_DO_ESTADO = { trabalhando: 'fazendo', parada: 'fez', esperando: 'espera-ok', aguardando: 'fez', concluida: 'fez' };
/** --aguarda: quantos por relato e o tamanho de cada um (o inteiro; a linha do cartão corta em 120). */
export const AGUARDA_MAX = 5;
export const AGUARDA_TEXTO_MAX = 300;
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

const FONTE_AJUDA = '"<id do card | id da ata | whatsapp:<conversa> | sessão>"';
const umTexto = (v) => (typeof v === 'string' && v !== 'true' ? v.trim() : '');

/**
 * Confere a frente do relato com a frente da sessão no mapa. Devolve a frente do evento e se é pedido da
 * mestra em nome de outra frente (`--para-frente X --origem mestra`). Lança com a mensagem de recusa.
 */
export function frenteDoRelato(a, { mapa, sessao }) {
  const fixa = frenteFixaDaSessao(sessao, mapa);
  const paraFrente = umTexto(a['para-frente']);
  const origem = umTexto(a.origem);
  if (origem && origem !== 'mestra') throw new Error('--origem só aceita "mestra"');
  const frenteDe = (id) => (mapa.frentes || []).find((x) => x.id === id);

  if (!paraFrente) {
    if (origem) throw new Error('--origem mestra só vale com --para-frente <frente>');
    if (!a.frente || a.frente === 'true') throw new Error('falta --frente');
    if (fixa && a.frente !== fixa) {
      const dona = String(frenteDe(a.frente)?.dona || '').slice(0, 8);
      throw new Error(
        `este pedido é da frente "${a.frente}", mas esta sessão é da frente "${fixa}" (MESTRA.md). ` +
          `Peça à sessão dona da frente ${a.frente}${dona ? ' (' + dona + ')' : ''} que o relate. ` +
          `Se você é a mestra abrindo o pedido em nome dela: --para-frente ${a.frente} --origem mestra --fonte ${FONTE_AJUDA} --precisa "..."`,
      );
    }
    return { frente: a.frente, via: '', fixa };
  }

  if (origem !== 'mestra') throw new Error('--para-frente exige --origem mestra (só a mestra abre pedido em nome de outra frente)');
  if (!frenteDe(paraFrente)) throw new Error(`frente "${paraFrente}" não está no MESTRA.md`);
  if (a.frente && a.frente !== 'true' && a.frente !== paraFrente) throw new Error('use só --para-frente <frente> (sem --frente) quando a mestra abre o pedido em nome de outra frente');
  if (paraFrente === fixa) return { frente: paraFrente, via: '', fixa }; // é a frente da própria sessão: relato comum
  for (const k of ['agora', 'feito', 'estado', 'aguarda', 'tipo', 'texto', 'pede'])
    if (a[k] !== undefined) throw new Error(`com --para-frente só vale --precisa (e --fonte, --ref): --${k} é da própria sessão, relate à parte, sem --para-frente`);
  if (!lista(a.precisa).length) throw new Error('--para-frente é para abrir pedido: falta --precisa');
  if (!lista(a.fonte).length) throw new Error(`--para-frente exige --fonte ${FONTE_AJUDA}`);
  return { frente: paraFrente, via: 'mestra', fixa };
}

/** Uma `--fonte` para todos os pedidos, ou uma por pedido. */
function fontesDosPedidos(a, n) {
  const fontes = lista(a.fonte).map((x) => truncar(x, 120));
  if (!fontes.length || !n) return { fontes: Array(n).fill(''), aviso: n ? `falta --fonte ${FONTE_AJUDA}: o painel mostra "de onde veio" o pedido` : '' };
  if (fontes.length === 1) return { fontes: Array(n).fill(fontes[0]), aviso: '' };
  if (fontes.length === n) return { fontes, aviso: '' };
  throw new Error(`--fonte: use uma para todos os --precisa ou uma por --precisa (são ${n} pedidos e ${fontes.length} fontes)`);
}

/* ---------------- pedido de envio: o texto da mensagem vai junto, para o Pedro aprovar na gaveta ---------------- */

export const MENSAGEM_MAX = 8000;
export const PARA_MAX = 120;
// a pergunta fala em mandar/enviar/postar/publicar (minúsculas com acento: "público" não casa com "publico")
const PEDE_ENVIO = /\b(mando|mandar|manda|envio|enviar|envia|posto|postar|publico|publicar|respondo|encaminho|encaminhar|disparo|disparar)\b/i;

/** A pergunta pede OK para mandar algo a alguém? Então o texto tem de ir junto. */
export const ehPedidoDeEnvio = (texto) => PEDE_ENVIO.test(String(texto || ''));

/** Corpo da mensagem: com as quebras de linha, sem BOM nem caractere de controle, 1 a 8000 caracteres. */
export function limparMensagem(t) {
  if (typeof t !== 'string') throw new Error('mensagem inválida');
  const s = t
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!s) throw new Error('mensagem vazia');
  if (s.length > MENSAGEM_MAX) throw new Error(`mensagem passa de ${MENSAGEM_MAX} caracteres (${s.length}); o Pedro aprova o texto inteiro: mande em partes`);
  return s;
}

function lerArquivoDaMensagem(caminho) {
  const arq = resolve(expandir(caminho));
  if (!existsSync(arq)) throw new Error(`--mensagem: arquivo não encontrado: ${caminho}`);
  return readFileSync(arq, 'utf8');
}

/** `--mensagem <arquivo>` ou `--mensagem-texto "<texto>"` (uma por `--precisa`) e `--para` (uma para todos ou uma por pedido). */
function mensagensDosPedidos(a, n, lerArquivo) {
  const arqs = lista(a.mensagem);
  const textos = lista(a['mensagem-texto']);
  if (a.mensagem !== undefined && !arqs.length) throw new Error('falta o arquivo em --mensagem <arquivo.md|txt> (ou use --mensagem-texto "<texto>")');
  if (a['mensagem-texto'] !== undefined && !textos.length) throw new Error('falta o texto em --mensagem-texto "<texto>"');
  if (arqs.length && textos.length) throw new Error('use --mensagem (arquivo) ou --mensagem-texto, não os dois');
  const brutas = (arqs.length ? arqs.map((x) => lerArquivo(x)) : textos).map(limparMensagem);
  if (brutas.length && !n) throw new Error('--mensagem só vale junto com --precisa');
  if (brutas.length && brutas.length !== n)
    throw new Error(`use uma --mensagem por --precisa, na ordem (são ${n} pedidos e ${brutas.length} mensagens); o pedido que não é de envio, relate à parte`);
  if (a.para !== undefined && !lista(a.para).length) throw new Error('falta o destino em --para "<quem · canal>"');
  const paras = lista(a.para).map((x) => truncar(x, PARA_MAX));
  if (paras.length && !n) throw new Error('--para só vale junto com --precisa');
  if (paras.length > 1 && paras.length !== n) throw new Error(`--para: use um para todos os --precisa ou um por --precisa (são ${n} pedidos e ${paras.length} destinos)`);
  return {
    mensagens: brutas.length ? brutas : Array(n).fill(''),
    destinos: paras.length === 1 ? Array(n).fill(paras[0]) : paras.length ? paras : Array(n).fill(''),
  };
}

/** --aguarda (quem/o quê a sessão espera de fora) com a --fonte opcional: uma para todos ou uma por --aguarda. */
export function aguardaDoRelato(a, { comPedidos = false } = {}) {
  if (a.aguarda === undefined) return [];
  const textos = lista(a.aguarda);
  if (!textos.length) throw new Error('falta o texto em --aguarda "<quem/o quê>" (ex.: --aguarda "fornecedor mandar o token")');
  if (textos.length > AGUARDA_MAX) throw new Error(`--aguarda: no máximo ${AGUARDA_MAX} por relato (vieram ${textos.length})`);
  for (const t of textos)
    if (t.replace(/\s+/g, ' ').length > AGUARDA_TEXTO_MAX) throw new Error(`--aguarda passa de ${AGUARDA_TEXTO_MAX} caracteres: diga só quem/o quê ("${truncar(t, 40)}")`);
  const fontes = comPedidos ? [] : lista(a.fonte).map((x) => truncar(x, 120));
  if (fontes.length > 1 && fontes.length !== textos.length)
    throw new Error(`--fonte: use uma para todos os --aguarda ou uma por --aguarda (são ${textos.length} e ${fontes.length} fontes)`);
  return textos.map((t, i) => {
    const c = linhaCurta(t);
    const fonte = fontes.length === 1 ? fontes[0] : fontes[i] || '';
    return { texto: c.texto, ...(c.inteiro ? { inteiro: c.inteiro } : {}), ...(fonte ? { fonte } : {}) };
  });
}

export function montarRelato(a, { mapa, conta, agora = new Date(), env = process.env, nome = '', lerArquivo = lerArquivoDaMensagem }) {
  const sessao = sessaoDoAmbiente(a, env);
  const { frente, via } = frenteDoRelato(a, { mapa, sessao });
  const f = (mapa.frentes || []).find((x) => x.id === frente);
  const titulo = truncar(String((typeof a.nome === 'string' && a.nome !== 'true' ? a.nome : '') || nome || '').trim(), 120);
  const base = {
    ts: agora.toISOString(),
    sessao,
    conta,
    titulo,
    ...(titulo ? { sessaoNome: titulo } : {}),
    grupo: f?.grupo || '',
    frente,
    ...(via ? { via } : {}),
  };
  const avisos = f ? [] : [`frente "${frente}" não está no MESTRA.md`];

  const novo = a.estado || a.agora || a.feito || a.precisa || a.aguarda;
  if (!novo || a.tipo) {
    // formato antigo
    if (!TIPOS_RELATO.includes(a.tipo)) throw new Error('--tipo tem de ser ' + TIPOS_RELATO.join(' | ') + ' (ou use --agora/--feito/--precisa/--estado)');
    if (!a.texto) throw new Error('falta --texto');
    const fonteAntiga = lista(a.fonte)[0] ? truncar(lista(a.fonte)[0], 120) : '';
    return {
      ev: { ...base, tipo: a.tipo, texto: truncar(a.texto, 200), pede: a.pede ? truncar(a.pede, 200) : '', ref: a.ref || '', ...(fonteAntiga ? { fonte: fonteAntiga } : {}), origem: 'relato' },
      aviso: avisos.join('; '),
    };
  }

  const precisaTxt = lista(a.precisa);
  const estado =
    a.estado && a.estado !== 'true' ? a.estado : a.aguarda !== undefined ? 'aguardando' : precisaTxt.length ? 'esperando' : 'trabalhando';
  if (!ESTADOS.includes(estado)) throw new Error('--estado tem de ser ' + ESTADOS.join(' | '));
  const aguarda = aguardaDoRelato(a, { comPedidos: precisaTxt.length > 0 });
  if (estado === 'aguardando' && !aguarda.length)
    throw new Error('--estado aguardando exige --aguarda "<quem/o quê>" (pode repetir): o cartão mostra o que a sessão espera');
  if (estado !== 'aguardando' && aguarda.length) throw new Error(`--aguarda só vale com --estado aguardando (veio --estado ${estado})`);
  const ag = typeof a.agora === 'string' && a.agora !== 'true' ? linhaCurta(a.agora) : { texto: '' };
  const feitos = lista(a.feito).map((t) => linhaCurta(t));
  const { fontes, aviso: avisoFonte } = fontesDosPedidos(a, precisaTxt.length);
  if (avisoFonte) avisos.push(avisoFonte);
  const { mensagens, destinos } = mensagensDosPedidos(a, precisaTxt.length, lerArquivo);
  const precisa = precisaTxt.map((t, i) => {
    const c = linhaCurta(t);
    const mensagem = mensagens[i];
    const para = destinos[i];
    // pedido de envio sem o texto: o painel marca "texto não anexado" e o relato avisa
    const semTexto = !mensagem && (!!para || ehPedidoDeEnvio(t));
    if (semTexto)
      avisos.push(`pedido de envio sem texto ("${truncar(t, 60)}"): o Pedro lê a mensagem inteira na gaveta para aprovar; use --mensagem <arquivo.md|txt> (ou --mensagem-texto "...") e --para "<quem · canal>"`);
    else if (mensagem && !para) avisos.push(`falta --para "<quem · canal>" no pedido "${truncar(t, 60)}": a gaveta mostra o destino da mensagem`);
    return {
      id: idPedido(base.sessao, base.frente, base.ts, i, t),
      texto: c.texto,
      ...(c.inteiro ? { inteiro: c.inteiro } : {}),
      ...(fontes[i] ? { fonte: fontes[i] } : {}),
      ...(mensagem ? { mensagem } : {}),
      ...(para ? { para } : {}),
      ...(semTexto ? { semTexto: true } : {}),
    };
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
    ...(aguarda.length ? { aguarda } : {}),
    // compatível com quem lê o formato antigo (estado.mjs, retrato)
    texto: ag.texto || feitos[0]?.texto || precisa[0]?.texto || (aguarda[0] ? 'aguarda ' + aguarda[0].texto : ''),
    pede: precisa[0]?.texto || '',
    ref: a.ref || '',
    origem: 'relato',
  };
  return { ev, aviso: avisos.join('; ') };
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

/** O que a saída diz da mensagem de um pedido de envio. */
export const notaDaMensagem = (p) =>
  p.mensagem ? ` · mensagem de ${p.mensagem.length} caracteres${p.para ? ' para ' + p.para : ''} na gaveta` : p.semTexto ? ' · SEM TEXTO (o painel marca "texto não anexado")' : '';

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
      if (ev.via === 'mestra') {
        console.log(`pedido aberto pela mestra na frente [${ev.frente}] (aparece no cartão dela, com o selo "pela mestra")`);
        for (const p of ev.precisa) console.log(`  precisa [${p.id}] ${p.texto}${notaDaMensagem(p)}   (resolver: --resolvido ${p.id})`);
        if (a['sem-aviso'] !== 'true') console.log('  ' + (await avisar(ev, mapa)));
      } else if (ev.estado) {
        console.log(`relatado à mestra: [${ev.frente}] ${ev.estado}${ev.agora ? ' · ' + ev.agora : ''}${ev.feito.length ? ` · feito ${ev.feito.length}` : ''}`);
        for (const x of ev.aguarda || []) console.log(`  aguarda ${x.texto}${x.fonte ? ' (fonte: ' + x.fonte + ')' : ''}`);
        for (const p of ev.precisa) console.log(`  precisa [${p.id}] ${p.texto}${notaDaMensagem(p)}   (resolver: --resolvido ${p.id})`);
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
