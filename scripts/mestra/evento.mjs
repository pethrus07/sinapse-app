// Entrada de hook do Claude Code para a sessão mestra.
// Lê o JSON do hook no stdin (session_id, transcript_path, cwd, hook_event_name, ...), descobre o
// título e a frente da sessão e grava UMA linha em ~/.sinapse/mestra/eventos.jsonl:
//   { ts, sessao, conta, titulo, grupo, frente, tipo, texto, ref, cwd, origem: "hook" }
// tipo: SessionStart -> inicio · Stop -> parou · Notification de permissão -> espera-ok · SessionEnd -> fim
// Nunca derruba a sessão: qualquer erro sai em silêncio com código 0. Se o Sinapse estiver no ar
// (:5173), avisa por POST para o painel recarregar (opcional, 400 ms no máximo).
//
// Teste à mão:  echo {"session_id":"x","hook_event_name":"Stop","cwd":"C:\\"} | node evento.mjs
import { lerMapa, frenteDe, contaDe, dadosDaConta, varrerTranscrito, nomeNoRegistro, gravarEvento, truncar } from './nucleo.mjs';

/** Do JSON do hook para o evento (sem efeito colateral; null = não grava). Exportado para teste. */
export function tipoDoHook(p) {
  switch (p.hook_event_name) {
    case 'SessionStart':
      return 'inicio';
    case 'Stop':
      return 'parou';
    case 'SessionEnd':
      return 'fim';
    case 'Notification': {
      const t = `${p.notification_type || ''} ${p.message || ''}`;
      return /permission|permiss|aprova|approv/i.test(t) ? 'espera-ok' : null;
    }
    default:
      return null;
  }
}

export function montarEvento(p, { titulo, fala, mapa, conta, agora = new Date() }) {
  const tipo = tipoDoHook(p);
  if (!tipo) return null;
  const f = frenteDe({ sessao: p.session_id, titulo, cwd: p.cwd }, mapa);
  let texto = '';
  if (tipo === 'parou') texto = truncar(p.last_assistant_message || fala || '', 200);
  if (tipo === 'espera-ok') texto = truncar(p.message || '', 200);
  const ref = p.source || p.reason || p.notification_type || '';
  return {
    ts: agora.toISOString(),
    sessao: p.session_id || '',
    conta,
    titulo: titulo || '',
    grupo: f?.grupo || '',
    frente: f?.id || '',
    tipo,
    texto,
    ref,
    cwd: p.cwd || '',
    origem: 'hook',
  };
}

async function lerStdin() {
  const partes = [];
  for await (const c of process.stdin) partes.push(c);
  return Buffer.concat(partes).toString('utf8');
}

async function main() {
  const p = JSON.parse((await lerStdin()) || '{}');
  if (!tipoDoHook(p)) return;
  let mapa = { frentes: [] };
  try {
    mapa = lerMapa();
  } catch {}
  const conta = contaDe();
  const info = p.session_id ? varrerTranscrito(p.session_id, p.transcript_path) : { titulo: '', fala: '' };
  const titulo = info.titulo || nomeNoRegistro(p.session_id, dadosDaConta(mapa, conta).configDir);
  const ev = montarEvento(p, { titulo, fala: info.fala, mapa, conta });
  if (!ev) return;
  gravarEvento(ev);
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
  main()
    .catch(() => {})
    .finally(() => process.exit(0));
}
