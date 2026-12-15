// Testes da sessão mestra com dados FALSOS (repo público: nenhuma frente, sessão ou cliente real).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TMP = mkdtempSync(join(tmpdir(), 'mestra-test-'));
process.env.SINAPSE_ESTADO = join(TMP, 'estado');
process.env.SINAPSE_MESTRA_POOL = join(TMP, 'pool');
process.env.SINAPSE_MESTRA_SIMULAR = '1';
mkdirSync(process.env.SINAPSE_MESTRA_POOL, { recursive: true });

const { lerMapaDeTexto, frenteDe, contaDe, lerEventosDeTexto, retrato, truncar, uuidDaSessao, varrerTranscrito } = await import('./nucleo.mjs');
const { montarEvento, tipoDoHook } = await import('./evento.mjs');
const { montarRelato, lerArgs } = await import('./relatar.mjs');
const { planoAbrir, montarUri, executarPlano } = await import('./abrir.mjs');

const MD = `# falso

\`\`\`mestra
{
  "conta_padrao": "conta2",
  "contas": { "conta2": { "config_dir": "~/.cfg2", "vscode_user_data": "C:/dados-vscode-2" } },
  "frentes": [
    { "id": "alfa", "nome": "Alfa", "grupo": "Grupo A", "skill": "alfa", "canal": "canal-alfa",
      "titulos": ["Alfa", "Central Alfa"], "pastas": ["repo-alfa"], "sessoes": ["aaaa1111"], "dona": "aaaa1111", "nome_fixo": "frente-alfa" },
    { "id": "beta", "nome": "Beta", "grupo": "Grupo B", "titulos": ["Central"], "pastas": ["repo-beta"], "sessoes": ["bbbb2222"], "dona": "" },
    { "id": "gama", "nome": "Gama", "grupo": "Grupo C", "titulos": ["Ação"], "pastas": [], "sessoes": [] }
  ]
}
\`\`\`
`;
const mapa = lerMapaDeTexto(MD);

test('mapa: lê o bloco e recusa bloco ausente ou quebrado', () => {
  assert.equal(mapa.frentes.length, 3);
  assert.deepEqual(mapa.frentes[2].notas, []);
  assert.throws(() => lerMapaDeTexto('sem bloco'), /sem bloco/);
  assert.throws(() => lerMapaDeTexto('```mestra\n{quebrado\n```'));
});

test('sessão -> frente: id vence título, título vence pasta', () => {
  assert.equal(frenteDe({ sessao: 'AAAA1111-0000-0000-0000-000000000000', titulo: 'Central Beta · x' }, mapa).id, 'alfa');
  assert.equal(frenteDe({ sessao: 'cccc', titulo: 'Alfa · qualquer coisa', cwd: 'C:\\x\\repo-beta' }, mapa).id, 'alfa');
  assert.equal(frenteDe({ sessao: 'cccc', titulo: 'outro', cwd: 'C:\\Projetos\\repo-beta\\src' }, mapa).id, 'beta');
  assert.equal(frenteDe({ sessao: 'cccc', titulo: 'outro', cwd: 'C:\\Users\\fulano' }, mapa), null);
});

test('sessão -> frente: prefixo mais longo vence e acento não atrapalha', () => {
  assert.equal(frenteDe({ titulo: 'Central Alfa 02 · pacote' }, mapa).id, 'alfa'); // "Central Alfa" > "Central"
  assert.equal(frenteDe({ titulo: 'Central qualquer' }, mapa).id, 'beta');
  assert.equal(frenteDe({ titulo: 'acao · sem acento' }, mapa).id, 'gama');
  assert.equal(frenteDe({ titulo: 'Alfabeto' }, mapa).id, 'alfa'); // prefixo é prefixo
  assert.equal(frenteDe({ titulo: 'xAlfa' }, mapa), null);
});

test('conta pelo CLAUDE_CONFIG_DIR', () => {
  assert.equal(contaDe('C:\\Users\\x\\.claude-conta2'), 'conta2');
  assert.equal(contaDe(''), 'principal');
});

test('hook: tipo por evento e texto só no Stop', () => {
  assert.equal(tipoDoHook({ hook_event_name: 'SessionStart' }), 'inicio');
  assert.equal(tipoDoHook({ hook_event_name: 'Stop' }), 'parou');
  assert.equal(tipoDoHook({ hook_event_name: 'SessionEnd' }), 'fim');
  assert.equal(tipoDoHook({ hook_event_name: 'Notification', notification_type: 'permission_prompt' }), 'espera-ok');
  assert.equal(tipoDoHook({ hook_event_name: 'Notification', message: 'Claude is waiting for your input' }), null);
  assert.equal(tipoDoHook({ hook_event_name: 'UserPromptSubmit' }), null);

  const longo = 'x'.repeat(500);
  const ev = montarEvento(
    { session_id: 'bbbb2222-1', hook_event_name: 'Stop', cwd: 'C:\\', last_assistant_message: longo },
    { titulo: 'Central qualquer', fala: 'ignorada', mapa, conta: 'principal', agora: new Date('2026-01-02T03:04:05Z') },
  );
  assert.equal(ev.frente, 'beta');
  assert.equal(ev.grupo, 'Grupo B');
  assert.equal(ev.tipo, 'parou');
  assert.equal(ev.texto.length, 200);
  assert.equal(ev.ts, '2026-01-02T03:04:05.000Z');
  const ini = montarEvento({ session_id: 'z', hook_event_name: 'SessionStart', source: 'startup' }, { titulo: '', fala: 'f', mapa, conta: 'conta2' });
  assert.equal(ini.texto, '');
  assert.equal(ini.ref, 'startup');
  assert.equal(ini.frente, '');
});

test('relato: valida tipo e frente', () => {
  const { ev, aviso } = montarRelato(lerArgs(['--frente', 'alfa', '--tipo', 'espera-ok', '--texto', 'pronto', '--pede', 'OK para enviar']), { mapa, conta: 'conta2', env: {} });
  assert.equal(ev.origem, 'relato');
  assert.equal(ev.grupo, 'Grupo A');
  assert.equal(ev.pede, 'OK para enviar');
  assert.equal(aviso, '');
  assert.match(montarRelato({ frente: 'nada', tipo: 'fez', texto: 't' }, { mapa, conta: 'principal', env: {} }).aviso, /não está/);
  assert.throws(() => montarRelato({ frente: 'alfa', tipo: 'outro', texto: 't' }, { mapa, conta: 'x', env: {} }), /--tipo/);
  assert.throws(() => montarRelato({ frente: 'alfa', tipo: 'fez' }, { mapa, conta: 'x', env: {} }), /--texto/);
});

test('parser de eventos: tolera lixo, filtra por data e ordena', () => {
  const agora = Date.now();
  const iso = (min) => new Date(agora - min * 60000).toISOString();
  const texto = [
    JSON.stringify({ ts: iso(5), sessao: 's1', tipo: 'parou' }),
    '{quebrado',
    '',
    JSON.stringify({ ts: iso(20), sessao: 's1', tipo: 'inicio' }),
    JSON.stringify({ sessao: 'sem ts', tipo: 'fim' }),
    JSON.stringify({ ts: iso(60 * 24 * 10), sessao: 'velho', tipo: 'fim' }),
  ].join('\n');
  const evs = lerEventosDeTexto(texto, agora - 7 * 86400000);
  assert.deepEqual(evs.map((e) => e.tipo), ['inicio', 'parou']);
  assert.equal(lerEventosDeTexto(texto).length, 3);
});

test('retrato: espera OK sobrevive ao "parou" seguinte; travou; vivas; sem frente', () => {
  const t = (m) => new Date(Date.UTC(2026, 0, 1, 10, m)).toISOString();
  const eventos = [
    { ts: t(1), sessao: 'aaaa1111-x', tipo: 'inicio', origem: 'hook', frente: 'alfa' },
    { ts: t(2), sessao: 'aaaa1111-x', tipo: 'espera-ok', origem: 'relato', frente: 'alfa', texto: 'rascunho pronto', pede: 'OK' },
    { ts: t(3), sessao: 'aaaa1111-x', tipo: 'parou', origem: 'hook', frente: 'alfa' },
    { ts: t(4), sessao: 'bbbb2222-x', tipo: 'travou', origem: 'relato', frente: 'beta', texto: 'sem acesso' },
    { ts: t(5), sessao: 'zzzz', tipo: 'parou', origem: 'hook', titulo: 'qualquer' },
    { ts: t(6), sessao: 'cccc', tipo: 'espera-ok', origem: 'hook', frente: 'gama' },
    { ts: t(7), sessao: 'cccc', tipo: 'parou', origem: 'hook', frente: 'gama' },
  ];
  const vivas = [
    { sessionId: 'bbbb2222-x', name: 'Central qualquer', status: 'waiting', waitingFor: 'input needed', conta: 'conta2' },
    { sessionId: 'cccc', name: 'título fora do padrão', status: 'busy', waitingFor: '', conta: 'principal' },
  ];
  const r = retrato(mapa, eventos, vivas);
  const por = Object.fromEntries(r.map((f) => [f.id, f]));
  assert.equal(r[0].id, 'alfa', 'quem espera o Pedro vem primeiro');
  assert.equal(por.alfa.esperaOk.length, 1);
  assert.equal(por.beta.travadas.length, 1);
  assert.equal(por.beta.vivas, 1);
  assert.equal(por.beta.esperaOk.length, 0, '"input needed" é sessão parada, não pedido de OK');
  assert.equal(por.gama.esperaOk.length, 0, 'permissão do hook some com o evento seguinte');
  assert.equal(por['sem-frente'].sessoes.length, 1);
  assert.equal(por.gama.vivas, 1, 'viva que já tem evento fica na frente do evento');
  assert.doesNotThrow(() => JSON.stringify(r));
});

test('truncar', () => {
  assert.equal(truncar('  a\n b  '), 'a b');
  assert.equal(truncar('abcdef', 4), 'abc…');
});

test('transcrito: título manual vence o automático; leitura incremental', () => {
  const arq = join(TMP, 't.jsonl');
  writeFileSync(arq, [
    JSON.stringify({ type: 'ai-title', aiTitle: 'automático' }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'primeira fala' }] } }),
    '',
  ].join('\n'));
  let i = varrerTranscrito('s-t', arq);
  assert.equal(i.titulo, 'automático');
  assert.equal(i.fala, 'primeira fala');
  appendFileSync(arq, JSON.stringify({ type: 'custom-title', customTitle: 'Alfa · manual' }) + '\n' + JSON.stringify({ type: 'ai-title', aiTitle: 'outro' }) + '\n');
  i = varrerTranscrito('s-t', arq);
  assert.equal(i.titulo, 'Alfa · manual');
});

test('abrir: dona do pool, conta padrão, conta 2 com user-data-dir, nova sem dona', () => {
  const uuid = 'aaaa1111-2222-3333-4444-555566667777';
  writeFileSync(join(process.env.SINAPSE_MESTRA_POOL, uuid + '.jsonl'), '');
  assert.equal(uuidDaSessao('aaaa1111', mapa), uuid);
  assert.equal(uuidDaSessao('../etc', mapa), null);

  const p = planoAbrir({ frente: 'alfa' }, mapa, { LOCALAPPDATA: 'C:/L' });
  assert.equal(p.conta, 'conta2');
  assert.equal(p.sessao, uuid);
  assert.equal(p.uri, `vscode://anthropic.claude-code/open?session=${uuid}`);
  assert.deepEqual(p.args.slice(0, 2), ['--user-data-dir', 'C:/dados-vscode-2']);
  assert.match(p.exe.replace(/\\/g, '/'), /C:\/L\/Programs\/Microsoft VS Code\/Code\.exe$/);

  const q = planoAbrir({ frente: 'beta', conta: 'principal', prompt: 'olá & até' }, mapa, {});
  assert.equal(q.nova, true);
  assert.deepEqual(q.args, ['--open-url', 'vscode://anthropic.claude-code/open?prompt=ol%C3%A1%20%26%20at%C3%A9']);

  const n = planoAbrir({ frente: 'alfa', nova: true }, mapa, { CLAUDE_CONFIG_DIR: 'C:/x/.claude' });
  assert.equal(n.conta, 'principal', 'quem chamou de dentro de uma sessão abre na conta dela');
  assert.match(decodeURIComponent(n.uri), /prompt=\/alfa Sessão da frente Alfa \(frente-alfa\)/);

  assert.throws(() => planoAbrir({ frente: 'nao-existe' }, mapa, {}), /não está/);
  assert.equal(executarPlano(p).simulado, true);
  assert.equal(montarUri(null, ''), 'vscode://anthropic.claude-code/open');
});
