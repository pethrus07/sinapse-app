// Uma sessão relata à mestra o que fez, o que está fazendo, onde travou ou o que espera do Pedro.
//
//   node relatar.mjs --frente <id> --tipo fez|fazendo|travou|espera-ok --texto "..." [--pede "..."]
//                    [--sessao <id>] [--ref "card, arquivo ou commit"]
//
// Grava uma linha em ~/.sinapse/mestra/eventos.jsonl com origem "relato". `--pede` é o que a sessão
// precisa do Pedro (vai junto do texto no painel). Frente desconhecida no mapa é aceita, com aviso.
import { lerMapa, contaDe, gravarEvento, truncar, TIPOS_RELATO } from './nucleo.mjs';

export function lerArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) {
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      a[k.slice(2)] = v;
    }
  }
  return a;
}

export function montarRelato(a, { mapa, conta, agora = new Date(), env = process.env }) {
  if (!a.frente) throw new Error('falta --frente');
  if (!TIPOS_RELATO.includes(a.tipo)) throw new Error('--tipo tem de ser ' + TIPOS_RELATO.join(' | '));
  if (!a.texto) throw new Error('falta --texto');
  const f = (mapa.frentes || []).find((x) => x.id === a.frente);
  return {
    ev: {
      ts: agora.toISOString(),
      sessao: a.sessao || env.CLAUDE_SESSION_ID || env.CLAUDE_CODE_SESSION_ID || '',
      conta,
      titulo: '',
      grupo: f?.grupo || '',
      frente: a.frente,
      tipo: a.tipo,
      texto: truncar(a.texto, 200),
      pede: a.pede ? truncar(a.pede, 200) : '',
      ref: a.ref || '',
      origem: 'relato',
    },
    aviso: f ? '' : `frente "${a.frente}" não está no MESTRA.md`,
  };
}

const direto = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direto) {
  try {
    let mapa = { frentes: [] };
    try {
      mapa = lerMapa();
    } catch (e) {
      console.error('aviso: mapa ilegível (' + e.message + ')');
    }
    const { ev, aviso } = montarRelato(lerArgs(process.argv.slice(2)), { mapa, conta: contaDe() });
    gravarEvento(ev);
    if (aviso) console.error('aviso: ' + aviso);
    console.log(`relatado à mestra: [${ev.frente}] ${ev.tipo} · ${ev.texto}${ev.pede ? ' · pede: ' + ev.pede : ''}`);
  } catch (e) {
    console.error('relatar: ' + e.message);
    process.exit(1);
  }
}
