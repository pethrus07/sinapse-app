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

/* ---------------- formato curto e painel "de uma olhada" ---------------- */

const { painel, linhaCurta, nomeCurto, idPedido, LIMITE_LINHA } = await import('./painel.mjs');
const { montarResolvido, deveAvisar, textoDoAviso } = await import('./relatar.mjs');

test('lerArgs: chave repetida vira lista', () => {
  const a = lerArgs(['--frente', 'alfa', '--feito', 'um', '--feito', 'dois', '--precisa', 'pode?', '--sem-aviso']);
  assert.deepEqual(a.feito, ['um', 'dois']);
  assert.equal(a.precisa, 'pode?');
  assert.equal(a['sem-aviso'], 'true');
});

test('linha curta: corta em 120 com "…" e guarda o inteiro', () => {
  assert.deepEqual(linhaCurta('curta  demais'), { texto: 'curta demais' });
  const l = linhaCurta('y'.repeat(300));
  assert.equal(l.texto.length, LIMITE_LINHA);
  assert.ok(l.texto.endsWith('…'));
  assert.equal(l.inteiro.length, 300);
  assert.equal(nomeCurto('Central Alfa 02 · Pacote de hoje'), 'Pacote de hoje');
  assert.equal(nomeCurto('Sem separador'), 'Sem separador');
  assert.match(idPedido('a', 'b'), /^[0-9a-z]{6}$/);
  assert.equal(idPedido('a', 'b'), idPedido('a', 'b'));
});

test('relato novo: agora, feito repetido, precisa com id, estado deduzido e compatível', () => {
  const agora = new Date('2026-01-02T12:00:00Z');
  const a = lerArgs(['--frente', 'alfa', '--agora', 'z'.repeat(200), '--feito', 'registrei no canal', '--feito', 'rascunho pronto', '--precisa', 'Posso mandar o rascunho?', '--sessao', 'aaaa1111-x']);
  const { ev } = montarRelato(a, { mapa, conta: 'conta2', agora, env: {} });
  assert.equal(ev.estado, 'esperando');
  assert.equal(ev.tipo, 'espera-ok', 'tipo antigo para quem ainda lê o formato antigo');
  assert.equal(ev.agora.length, 120);
  assert.equal(ev.agoraInteiro.length, 200);
  assert.deepEqual(ev.feito, ['registrei no canal', 'rascunho pronto']);
  assert.equal(ev.feitoInteiro, undefined, 'só guarda o inteiro quando cortou');
  assert.equal(ev.precisa.length, 1);
  assert.match(ev.precisa[0].id, /^[0-9a-z]{6}$/);
  assert.equal(ev.pede, 'Posso mandar o rascunho?');
  const t = montarRelato(lerArgs(['--frente', 'alfa', '--agora', 'lendo o card']), { mapa, conta: 'x', agora, env: { CLAUDE_CODE_SESSION_ID: 'sess-env' } }).ev;
  assert.equal(t.estado, 'trabalhando');
  assert.equal(t.sessao, 'sess-env', 'sessão vem do ambiente do Claude Code');
  assert.throws(() => montarRelato(lerArgs(['--frente', 'alfa', '--estado', 'dormindo', '--agora', 'x']), { mapa, conta: 'x', env: {} }), /--estado/);
});

test('resolvido: ids, "tudo" exige sessão ou frente, id inválido recusado', () => {
  assert.deepEqual(montarResolvido({ resolvido: 'abc123,DEF456' }, { env: {} }).resolve, ['abc123', 'def456']);
  const t = montarResolvido({ resolvido: 'tudo', frente: 'alfa' }, { env: {} });
  assert.equal(t.resolve, 'tudo');
  assert.equal(t.frente, 'alfa');
  assert.throws(() => montarResolvido({ resolvido: 'tudo' }, { env: {} }), /precisa de/);
  assert.throws(() => montarResolvido({ resolvido: '../x' }, { env: {} }), /inválido/);
  assert.throws(() => montarResolvido({ resolvido: 'true' }, { env: {} }), /falta/);
});

test('aviso: no máximo um por sessão a cada 5 min; texto "<frente>: <pergunta>"', () => {
  const t0 = 1_000_000;
  assert.equal(deveAvisar({}, 's1', t0), true);
  assert.equal(deveAvisar({ s1: t0 }, 's1', t0 + 4 * 60_000), false);
  assert.equal(deveAvisar({ s1: t0 }, 's1', t0 + 5 * 60_000), true);
  assert.equal(deveAvisar({ s1: t0 }, 's2', t0 + 1000), true);
  const { texto } = textoDoAviso({ frente: 'alfa', precisa: [{ texto: 'Pode?' }, { texto: 'E isso?' }] }, mapa);
  assert.equal(texto, 'Alfa: Pode? (+1)');
});

test('painel: esperando você, estados, agora, feito hoje, discreta e compatibilidade', () => {
  const agora = new Date(2026, 0, 2, 15, 0).getTime(); // 15h locais
  const ts = (min) => new Date(agora - min * 60000).toISOString();
  const rel = (args, min) => montarRelato(lerArgs(args), { mapa, conta: 'conta2', agora: new Date(agora - min * 60000), env: {} }).ev;
  const r1 = rel(['--frente', 'alfa', '--sessao', 'aaaa1111-x', '--agora', 'montando o rascunho', '--feito', 'li o pacote', '--feito', 'registrei', '--precisa', 'Mando o rascunho?'], 50);
  const eventos = [
    { ts: ts(60 * 26), sessao: 'aaaa1111-x', tipo: 'parou', origem: 'hook', frente: 'alfa', texto: 'ontem' }, // ontem: não conta
    { ts: ts(60), sessao: 'aaaa1111-x', tipo: 'inicio', origem: 'hook', titulo: 'Central Alfa · Pacote', frente: 'alfa' },
    r1,
    { ts: ts(49), sessao: 'aaaa1111-x', tipo: 'parou', origem: 'hook', frente: 'alfa', texto: 'fala longa '.repeat(30) },
    // formato antigo: fez + espera-ok com pede
    { ts: ts(40), sessao: 'bbbb2222-x', tipo: 'fez', origem: 'relato', frente: 'beta', texto: 'entreguei a peça' },
    { ts: ts(39), sessao: 'bbbb2222-x', tipo: 'espera-ok', origem: 'relato', frente: 'beta', texto: 'pronto', pede: 'OK antigo' },
    // hook de permissão que some com o próximo evento do hook
    { ts: ts(30), sessao: 'cccc', tipo: 'espera-ok', origem: 'hook', frente: 'gama', texto: 'Claude needs permission' },
    { ts: ts(29), sessao: 'cccc', tipo: 'parou', origem: 'hook', frente: 'gama', texto: 'parei de vez' },
    // só hook, parou há 2 h: discreta, "agora" = última fala
    { ts: ts(120), sessao: 'dddd', tipo: 'parou', origem: 'hook', titulo: 'Ação · velha', texto: 'última fala da sessão' },
    // relato novo resolvido depois
    rel(['--frente', 'gama', '--sessao', 'eeee', '--precisa', 'Já resolvido?'], 20),
  ];
  const idE = eventos.at(-1).precisa[0].id;
  eventos.push(montarResolvido({ resolvido: idE }, { agora: new Date(agora - 10 * 60000), env: {} }));
  const vivas = [
    { sessionId: 'aaaa1111-x', name: 'Central Alfa · Pacote', status: 'idle', conta: 'conta2' },
    { sessionId: 'ffff', name: 'Central qualquer · nova', status: 'busy', conta: 'principal' },
  ];
  const p = painel(mapa, eventos, vivas, { agora });
  const por = Object.fromEntries(p.sessoes.map((s) => [s.sessao, s]));

  assert.deepEqual(p.esperando.map((e) => e.texto), ['Mando o rascunho?', 'OK antigo'], 'mais antigo primeiro; hook e resolvido fora');
  assert.equal(p.esperando[0].frenteNome, 'Alfa');
  assert.equal(p.esperando[0].sessaoNome, 'Pacote');
  assert.equal(p.esperando[0].id, r1.precisa[0].id);

  assert.equal(por['aaaa1111-x'].estado, 'esperando');
  assert.equal(por['aaaa1111-x'].agora, 'montando o rascunho', 'o relato curto vence a fala do Stop logo depois');
  assert.equal(por['aaaa1111-x'].feitoHoje.length, 2, 'o parou de ontem não conta');
  assert.equal(por['bbbb2222-x'].estado, 'esperando');
  assert.equal(por['bbbb2222-x'].feitoHoje.length, 1, 'fez antigo conta como feito');
  assert.equal(por.cccc.estado, 'parada');
  assert.equal(por.cccc.agora, 'parei de vez');
  assert.equal(por.dddd.discreta, true);
  assert.equal(por.dddd.agora, 'última fala da sessão');
  assert.equal(por.dddd.frente, 'gama', 'frente pelo título');
  assert.equal(por.eeee.estado, 'parada', 'precisa resolvido não deixa a sessão esperando');
  assert.equal(por.ffff.estado, 'trabalhando', 'viva busy sem evento entra como trabalhando');
  assert.equal(por.ffff.frente, 'beta');
  assert.equal(p.sessoes.at(-1).sessao, 'dddd', 'discreta vai para o fim');
  assert.equal(p.sessoes[0].estado, 'esperando');

  // resolver "tudo" da frente beta limpa o pedido antigo
  const q = painel(mapa, [...eventos, montarResolvido({ resolvido: 'tudo', frente: 'beta' }, { env: {} })], vivas, { agora });
  assert.deepEqual(q.esperando.map((e) => e.texto), ['Mando o rascunho?']);
  // relato antigo novo da mesma sessão fecha o espera-ok antigo (como era)
  const r = painel(mapa, [...eventos, { ts: ts(5), sessao: 'bbbb2222-x', tipo: 'fazendo', origem: 'relato', frente: 'beta', texto: 'seguindo' }], [], { agora });
  assert.equal(r.esperando.length, 1);
});

test('painel: parou bem depois do relato -> "agora" volta a ser a última fala; viva pedindo permissão', () => {
  const agora = new Date(2026, 0, 2, 15, 0).getTime();
  const ts = (min) => new Date(agora - min * 60000).toISOString();
  const rel = montarRelato(lerArgs(['--frente', 'alfa', '--sessao', 's9', '--agora', 'relato velho']), { mapa, conta: 'x', agora: new Date(agora - 40 * 60000), env: {} }).ev;
  const p = painel(mapa, [rel, { ts: ts(5), sessao: 's9', tipo: 'parou', origem: 'hook', texto: 'fala nova' }], [{ sessionId: 'sv', name: 'Alfa · x', status: 'waiting', waitingFor: 'permission to run Bash' }], { agora });
  const por = Object.fromEntries(p.sessoes.map((s) => [s.sessao, s]));
  assert.equal(por.s9.agora, 'fala nova');
  assert.equal(por.sv.estado, 'esperando');
  assert.equal(p.esperando[0].texto, 'Pedido de permissão');
  assert.doesNotThrow(() => JSON.stringify(p));
});

test('painel: resposta do Pedro sai do "esperando" (andando, "fazendo"), vence em 30 min e vira "feito hoje" no resolvido', () => {
  const agora = new Date(2026, 0, 2, 15, 0).getTime();
  const ts = (min) => new Date(agora - min * 60000).toISOString();
  const rel = (args, min) => montarRelato(lerArgs(args), { mapa, conta: 'x', agora: new Date(agora - min * 60000), env: {} }).ev;
  const a = rel(['--frente', 'alfa', '--sessao', 's-resp', '--precisa', 'Mando?'], 20); // respondido há 10 min
  const b = rel(['--frente', 'beta', '--sessao', 's-venc', '--precisa', 'Publico?'], 60); // respondido há 45 min
  const c = rel(['--frente', 'gama', '--sessao', 's-mista', '--precisa', 'Um?', '--precisa', 'Dois?'], 20); // um respondido, outro não
  const d = rel(['--frente', 'alfa', '--sessao', 's-feito', '--precisa', 'Apago?'], 50); // respondido e fechado
  const e = rel(['--frente', 'alfa', '--sessao', 's-sem', '--precisa', 'Sem resposta?'], 50); // fechado sem resposta
  const [idA, idB, idC1, idC2, idD, idE] = [a, b, c, c, d, e].map((ev, i) => ev.precisa[i === 3 ? 1 : 0].id);
  const resp = (id, min, texto, extra = {}) => ({ ts: ts(min), pedido_id: id, sessao: '', resposta: texto, entregue: false, ...extra });
  const eventos = [
    b, d, e, a, c,
    montarResolvido({ resolvido: [idD, idE].join(',') }, { agora: new Date(agora - 5 * 60000), env: {} }),
  ];
  const respostas = [
    resp(idA, 12, 'Não'), resp(idA, 10, 'Sim', { entregue: true, entregue_ts: ts(8) }), // a última vale
    resp(idB, 45, 'manda'), resp(idC1, 10, 'Não'), resp(idD, 30, 'Sim, apaga', { entregue: true }),
    resp('zzzzzz', 5, 'de pedido que não existe'),
  ];
  // viva parada: o "fazendo o que você pediu" vence o idle da sessão
  const p = painel(mapa, eventos, [{ sessionId: 's-resp', status: 'idle' }], { agora, respostas });
  const por = Object.fromEntries(p.sessoes.map((s) => [s.sessao, s]));

  assert.deepEqual(p.esperando.map((x) => [x.id, x.situacao]), [[idB, 'vencido'], [idC2, 'aberto']], 'respondido não espera; vencido volta');
  assert.deepEqual(p.respondidos.map((x) => x.id).sort(), [idA, idC1].sort());
  const rA = p.respondidos.find((x) => x.id === idA);
  assert.deepEqual(rA.resposta, { texto: 'Sim', ts: ts(10), entregue: true, entregueTs: ts(8) });
  assert.equal(rA.frenteNome, 'Alfa');
  assert.equal(p.esperando[0].resposta.texto, 'manda');

  assert.equal(por['s-resp'].estado, 'trabalhando');
  assert.equal(por['s-resp'].selo, 'fazendo');
  assert.equal(por['s-venc'].estado, 'esperando');
  assert.equal(por['s-venc'].selo, 'nao-executada');
  assert.equal(por['s-mista'].estado, 'esperando', 'outro pedido sem resposta segura a sessão em "esperando"');
  assert.equal(por['s-mista'].selo, '');
  assert.equal(por['s-feito'].estado, 'parada');
  assert.equal(por['s-feito'].selo, '');
  assert.deepEqual(por['s-feito'].feitoHoje, [{ texto: 'Apago?', inteiro: '', ts: ts(5), resposta: 'Sim, apaga', respostaTs: ts(30) }]);
  assert.deepEqual(por['s-sem'].feitoHoje, [], 'fechado sem resposta não vira "feito"');

  // 25 min depois: a resposta de A passa de 30 min sem o resolvido e volta a esperar
  const depois = painel(mapa, eventos, [], { agora: agora + 25 * 60000, respostas });
  const porD = Object.fromEntries(depois.sessoes.map((s) => [s.sessao, s]));
  assert.equal(porD['s-resp'].estado, 'esperando');
  assert.equal(porD['s-resp'].selo, 'nao-executada');
  assert.equal(depois.respondidos.length, 0);

  // resposta dada depois do resolvido não conta como feito; sem respostas, tudo como antes
  const tarde = painel(mapa, eventos, [], { agora, respostas: [resp(idE, 1, 'tarde')] });
  assert.deepEqual(tarde.sessoes.find((s) => s.sessao === 's-sem').feitoHoje, []);
  const sem = painel(mapa, eventos, [], { agora });
  assert.equal(sem.esperando.length, 4);
  assert.ok(sem.esperando.every((x) => x.situacao === 'aberto' && !x.resposta));
  assert.deepEqual(sem.respondidos, []);
});

/* ---------------- respostas do Pedro pelo painel ---------------- */

const R = await import('./respostas.mjs');
const { nomeVivo } = await import('./relatar.mjs');
const { spawn } = await import('node:child_process');
const { readFileSync: lerArq } = await import('node:fs');

test('relato leva o nome vivo da sessão (--nome, registro da conta ou claude agents)', () => {
  const cfg = join(TMP, 'cfg-nome');
  mkdirSync(join(cfg, 'sessions'), { recursive: true });
  writeFileSync(join(cfg, 'sessions', '123.json'), JSON.stringify({ pid: 123, sessionId: 'sess-reg', name: 'Alfa · nome do registro' }));
  const m = { contas: { principal: { config_dir: cfg } }, frentes: mapa.frentes };
  assert.equal(nomeVivo('sess-reg', { mapa: m, conta: 'principal', agentes: () => [] }), 'Alfa · nome do registro');
  assert.equal(nomeVivo('sess-viva', { mapa: m, conta: 'principal', agentes: () => [{ sessionId: 'sess-viva', name: 'Alfa · viva' }] }), 'Alfa · viva');
  assert.equal(nomeVivo('', { mapa: m, conta: 'principal', agentes: () => { throw new Error('não chama'); } }), '');
  const ev = montarRelato(lerArgs(['--frente', 'alfa', '--precisa', 'Mando?']), { mapa, conta: 'principal', nome: 'Alfa · viva', env: { CLAUDE_CODE_SESSION_ID: 'sess-viva' } }).ev;
  assert.equal(ev.sessao, 'sess-viva');
  assert.equal(ev.titulo, 'Alfa · viva');
  assert.equal(ev.sessaoNome, 'Alfa · viva');
  const ev2 = montarRelato(lerArgs(['--frente', 'alfa', '--agora', 'x', '--nome', 'Nome à mão']), { mapa, conta: 'principal', nome: 'ignorado', env: {} }).ev;
  assert.equal(ev2.titulo, 'Nome à mão');
  // o painel usa o nome do relato como título da sessão
  const p = painel(mapa, [ev], []);
  assert.equal(p.sessoes[0].titulo, 'Alfa · viva');
  assert.equal(p.esperando[0].sessaoNome, 'viva');
});

test('respostas: montar, gravar, anexar ao pedido, entregar e linha do vigia', () => {
  const arq = join(TMP, 'resp-1', 'respostas.jsonl');
  const pedido = { id: 'abc123', sessao: 'sess-1', sessaoNome: 'curto', conta: 'conta2', frente: 'alfa', texto: 'Mando o rascunho?', inteiro: '' };
  assert.throws(() => R.montarResposta(pedido, '   '), /vazia/);
  assert.throws(() => R.montarResposta(pedido, 'x'.repeat(R.RESPOSTA_MAX + 1)), /passa/);
  const l = R.montarResposta(pedido, '  Sim\n ', { cartao: { titulo: 'Alfa · nome inteiro' }, agora: new Date('2026-01-02T10:00:00Z') });
  assert.deepEqual(l, {
    ts: '2026-01-02T10:00:00.000Z', pedido_id: 'abc123', sessao: 'sess-1', sessao_nome: 'Alfa · nome inteiro', conta: 'conta2',
    frente: 'alfa', pergunta: 'Mando o rascunho?', resposta: 'Sim', entregue: false,
  });
  R.gravarResposta(l, arq);
  R.gravarResposta({ ...l, ts: '2026-01-02T10:01:00.000Z', resposta: 'espera' }, arq);
  R.gravarResposta({ ...l, pedido_id: 'zzz999', resposta: 'manda' }, arq);
  writeFileSync(arq, lerArq(arq, 'utf8') + '{quebrado\n');
  assert.equal(R.lerRespostas(arq).length, 3, 'linha quebrada fica fora');
  assert.equal(R.pendentes(R.lerRespostas(arq)).length, 3);

  const com = R.anexarRespostas([pedido, { id: 'outro' }], R.lerRespostas(arq));
  assert.deepEqual(com[0].resposta, { texto: 'espera', ts: '2026-01-02T10:01:00.000Z', entregue: false }, 'vale a última');
  assert.equal(com[1].resposta, undefined);

  assert.equal(R.marcarEntregue(['abc123'], { arquivo: arq }), 2);
  assert.equal(R.marcarEntregue(['abc123'], { arquivo: arq }), 0, 'já entregue não conta de novo');
  assert.deepEqual(R.pendentes(R.lerRespostas(arq)).map((r) => r.pedido_id), ['zzz999']);
  assert.equal(R.anexarRespostas([pedido], R.lerRespostas(arq))[0].resposta.entregue, true);

  const longa = { ...l, pergunta: 'p'.repeat(200), resposta: 'faz assim\ne depois manda' };
  assert.equal(R.linhaVigia(l), 'RESPOSTA abc123 alfa sess-1 :: Mando o rascunho? => Sim');
  assert.match(R.linhaVigia(longa), /^RESPOSTA abc123 alfa sess-1 :: p{79}… => faz assim e depois manda$/);
  assert.equal(R.linhaVigia({ pedido_id: 'q1w2e3', pergunta: 'x', resposta: 'y' }), 'RESPOSTA q1w2e3 - - :: x => y');
});

test('respostas.mjs --vigiar: pendentes primeiro, depois uma linha por resposta nova, sem sair', async () => {
  const estado = join(TMP, 'estado-vigia');
  const arq = join(estado, 'mestra', 'respostas.jsonl');
  const base = { sessao: 's-v', sessao_nome: '', conta: '', frente: 'alfa', entregue: false };
  R.gravarResposta({ ...base, ts: '2026-01-02T10:00:00.000Z', pedido_id: 'aaa111', pergunta: 'Primeira?', resposta: 'Sim' }, arq);
  R.gravarResposta({ ...base, ts: '2026-01-02T10:00:01.000Z', pedido_id: 'bbb222', pergunta: 'Já entregue?', resposta: 'Não', entregue: true }, arq);
  const filho = spawn(process.execPath, [join(import.meta.dirname, 'respostas.mjs'), '--vigiar', '--intervalo', '200'], {
    env: { ...process.env, SINAPSE_ESTADO: estado },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let saida = '';
  filho.stdout.on('data', (d) => (saida += d));
  const esperar = async (pred, ms = 5000) => {
    const fim = Date.now() + ms;
    while (!pred() && Date.now() < fim) await new Promise((r) => setTimeout(r, 50));
  };
  try {
    await esperar(() => saida.includes('aaa111'));
    R.gravarResposta({ ...base, ts: '2026-01-02T10:00:02.000Z', pedido_id: 'ccc333', pergunta: 'Nova?', resposta: 'depois da call' }, arq);
    await esperar(() => saida.includes('ccc333'));
    assert.equal(filho.exitCode, null, 'segue rodando');
    assert.deepEqual(saida.trim().split(/\r?\n/), [
      'RESPOSTA aaa111 alfa s-v :: Primeira? => Sim',
      'RESPOSTA ccc333 alfa s-v :: Nova? => depois da call',
    ]);
  } finally {
    filho.kill();
  }
});
