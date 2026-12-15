// Retrato das frentes para a mestra: eventos dos últimos 7 dias + sessões vivas das duas contas.
//
//   node estado.mjs [--dias 7] [--json] [--frente <id>]
//
// Por frente: última atividade, quantas vivas, o que espera OK do Pedro, o que travou.
import { lerMapa, lerEventos, vivasDasContas, retrato, DIAS_PAINEL } from './nucleo.mjs';
import { lerArgs } from './relatar.mjs';

/** Tudo o que o painel precisa, num objeto só (também usado pelo GET /api/mestra). */
export function coletar({ dias = DIAS_PAINEL, vivas, vault } = {}) {
  const mapa = vault ? lerMapa(vault) : lerMapa();
  const desde = Date.now() - dias * 86_400_000;
  const eventos = lerEventos(desde);
  const v = vivas ?? vivasDasContas(mapa);
  return { geradoEm: new Date().toISOString(), dias, mapa, eventos, vivas: v, frentes: retrato(mapa, eventos, v) };
}

const quando = (ts) => {
  if (!ts) return 'sem registro';
  const min = Math.round((Date.now() - Date.parse(ts)) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  return `há ${Math.round(min / 1440)} d`;
};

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
      console.log(texto(frentes) || '(nada)');
    }
  } catch (e) {
    console.error('estado: ' + e.message);
    process.exit(1);
  }
}
