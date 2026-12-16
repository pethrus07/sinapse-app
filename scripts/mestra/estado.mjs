// Retrato das frentes para a mestra: eventos dos últimos 7 dias + sessões vivas das duas contas.
//
//   node estado.mjs [--dias 7] [--json] [--frente <id>] [--frentes]
//   (sem --frentes: o painel curto, o que espera você e uma linha por sessão de hoje)
//
// Por frente: última atividade, quantas vivas, o que espera OK do Pedro, o que travou.
import { lerMapa, lerEventos, vivasDasContas, retrato, pedidoDeFora, DIAS_PAINEL } from './nucleo.mjs';
import { lerArgs } from './relatar.mjs';
import { painel } from './painel.mjs';
import { lerRespostas } from './respostas.mjs';
import { lerPedidos, pedidosRecentes, ROTULO_PEDIDO } from './pedido.mjs';

/** Tudo o que o painel precisa, num objeto só (também usado pelo GET /api/mestra). */
export function coletar({ dias = DIAS_PAINEL, vivas, vault } = {}) {
  const mapa = vault ? lerMapa(vault) : lerMapa();
  const desde = Date.now() - dias * 86_400_000;
  // relato de OUTRA frente que não a da sessão (pedido da mestra em nome dela): o painel o leva para o cartão da frente dele
  const eventos = lerEventos(desde).map((ev) => (pedidoDeFora(ev, mapa) ? { ...ev, deFora: true } : ev));
  const v = vivas ?? vivasDasContas(mapa);
  // as respostas do Pedro pelo painel mudam a situação do pedido (respondido / vencido) e o "feito hoje"
  const p = painel(mapa, eventos, v, { respostas: lerRespostas() });
  // pedidos do Pedro à mestra (caixa "Pedir à mestra"), com o estado que a mestra deu a cada um
  const pedidos = pedidosRecentes(lerPedidos(), { dias });
  return { geradoEm: new Date().toISOString(), dias, mapa, eventos, vivas: v, frentes: retrato(mapa, eventos, v), painel: p, pedidos };
}

const quando = (ts) => {
  if (!ts) return 'sem registro';
  const min = Math.round((Date.now() - Date.parse(ts)) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  return `há ${Math.round(min / 1440)} d`;
};

/** Retrato curto (o mesmo do painel): o que espera o Pedro e uma linha por sessão de hoje. */
export function textoPainel(p, pedidos = []) {
  const l = [];
  const abertos = pedidos.filter((x) => x.estado !== 'feito');
  if (abertos.length) {
    l.push('PEDIDOS DO PEDRO À MESTRA');
    for (const x of abertos) l.push(`  [${x.id}] ${ROTULO_PEDIDO[x.estado]} · ${x.frente || 'a mestra decide'}: ${x.texto.replace(/\s+/g, ' ').slice(0, 100)}  (${quando(x.ts)})`);
    l.push('');
  }
  if (p.esperando.length) {
    l.push('ESPERANDO VOCÊ');
    for (const e of p.esperando) {
      l.push(`  [${e.id}] ${e.frenteNome}: ${e.texto}  (${quando(e.ts)})${e.pelaMestra ? ' · pela mestra' : ''}${e.fonte ? ' · fonte: ' + e.fonte : ''}${e.mensagem ? ' · mensagem de ' + e.mensagem.length + ' caracteres' + (e.para ? ' para ' + e.para : '') : e.semTexto ? ' · TEXTO NÃO ANEXADO' : ''}`);
      if (e.resposta) l.push(`         respondido ${quando(e.resposta.ts)}, ainda não executado${e.resposta.entregue ? ' (entregue)' : ''}: ${e.resposta.texto}`);
    }
    l.push('');
  }
  if (p.respondidos?.length) {
    l.push('RESPONDIDO, A SESSÃO ESTÁ FAZENDO');
    for (const e of p.respondidos)
      l.push(`  [${e.id}] ${e.frenteNome}: ${e.texto} => ${e.resposta.texto}  (${quando(e.resposta.ts)}${e.resposta.entregue ? ', entregue' : ', não entregue'})`);
    l.push('');
  }
  for (const s of p.sessoes) {
    const feito = s.feitoHoje.length ? ` · feito hoje: ${s.feitoHoje.length}` : '';
    l.push(`${s.discreta ? '  ' : ''}${s.estado.padEnd(11)} ${s.frenteNome} · ${s.nome}${feito}  (${quando(s.ultimoTs)})`);
    if (s.agora && !s.discreta) l.push(`            ${s.agora}`);
    for (const x of s.aguarda || []) l.push(`            aguarda ${x.texto} · desde ${quando(x.desde)}`);
  }
  return l.join('\n');
}

export function texto(frentes) {
  const l = [];
  for (const f of frentes) {
    const u = f.ultimo;
    const cab = `${f.nome} [${f.id}]  ${quando(u?.ts)}${f.vivas ? ` · ${f.vivas} viva${f.vivas > 1 ? 's' : ''}` : ''}`;
    l.push(cab);
    for (const s of f.esperaOk) {
      const ev = s.ultimoRelato?.tipo === 'espera-ok' ? s.ultimoRelato : s.ultimoHook;
      l.push(`   ESPERA OK  ${s.titulo || s.sessao.slice(0, 8)} · ${ev?.pede || ev?.texto || s.viva?.esperando || ''}`);
    }
    for (const s of f.travadas) l.push(`   TRAVOU     ${s.titulo || s.sessao.slice(0, 8)} · ${s.ultimoRelato?.texto || ''}`);
    if (u && !f.esperaOk.length) l.push(`   último: ${u.tipo} · ${u.texto || u.titulo || ''}`.trimEnd());
  }
  return l.join('\n');
}

const direto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direto) {
  try {
    const a = lerArgs(process.argv.slice(2));
    const r = coletar({ dias: Number(a.dias) || DIAS_PAINEL });
    const frentes = a.frente ? r.frentes.filter((f) => f.id === a.frente) : r.frentes;
    if (a.json === 'true') console.log(JSON.stringify({ ...r, frentes }, null, 2));
    else {
      console.log(`Mestra · ${r.eventos.length} eventos em ${r.dias} dias · ${r.vivas.length} sessões vivas\n`);
      console.log(a.frentes === 'true' ? texto(frentes) || '(nada)' : textoPainel(r.painel, r.pedidos) || '(nada hoje)');
    }
  } catch (e) {
    console.error('estado: ' + e.message);
    process.exit(1);
  }
}
