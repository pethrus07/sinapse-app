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
  assert.equal(por.dddd.estado, 'concluida', 'parada há 2 h sem pedido = concluída (sai de Parado)');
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
  assert.equal(por['s-feito'].estado, 'concluida', 'parada há 50 min sem pedido: concluída');
  assert.equal(por['s-feito'].selo, '');
  assert.deepEqual(por['s-feito'].feitoHoje, [{ texto: 'Apago?', inteiro: '', ts: ts(5), resposta: 'Sim, apaga', respostaTs: ts(30) }]);
  assert.deepEqual(por['s-sem'].feitoHoje, [], 'fechado sem resposta não vira "feito"');
  assert.deepEqual(por['s-sem'].resolvidosHoje, [{ id: idE, texto: 'Sem resposta?', inteiro: '', ts: ts(5) }], '...mas entra nos resolvidos de hoje');
  assert.deepEqual(por['s-feito'].resolvidosHoje, [], 'o respondido vai no feitoHoje, não repete');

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
  assert.equal(R.linhaVigia({ ...l, via: 'mestra', destino: 'aaaa1111-x' }), 'RESPOSTA abc123 alfa sess-1 [pela-mestra] :: Mando o rascunho? => Sim');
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

/* ---------------- frente fixa, recusa de frente errada, pedido pela mestra e fonte (16/12/2026) ---------------- */

const { frenteFixaDaSessao, pedidoDeFora } = await import('./nucleo.mjs');
const { frenteDoRelato } = await import('./relatar.mjs');

const relatarComo = (sessao, args, extra = {}) => montarRelato(lerArgs(args), { mapa, conta: 'conta2', env: { CLAUDE_CODE_SESSION_ID: sessao }, ...extra });

test('frente fixa: id em sessoes ou dona vale; fora do mapa é vazio; a dona basta', () => {
  assert.equal(frenteFixaDaSessao('aaaa1111-0000-0000-0000-000000000000', mapa), 'alfa');
  assert.equal(frenteFixaDaSessao('BBBB2222', mapa), 'beta');
  assert.equal(frenteFixaDaSessao('zzzz9999-x', mapa), '');
  assert.equal(frenteFixaDaSessao('', mapa), '');
  assert.equal(frenteFixaDaSessao('s-curta', mapa), '');
  // dona que não está na lista de sessoes também fixa a frente
  const soDona = lerMapaDeTexto('```mestra\n{ "frentes": [ { "id": "delta", "nome": "Delta", "sessoes": [], "dona": "dddd4444" } ] }\n```');
  assert.equal(frenteFixaDaSessao('dddd4444-1', soDona), 'delta');
  assert.equal(frenteDe({ sessao: 'dddd4444-1' }, soDona).id, 'delta');
});

test('relatar recusa --frente diferente da frente da sessão no mapa, e diz a quem pedir', () => {
  // sessão da beta relatando pela alfa
  assert.throws(
    () => relatarComo('bbbb2222-x', ['--frente', 'alfa', '--precisa', 'Mando?']),
    (e) => {
      assert.match(e.message, /este pedido é da frente "alfa", mas esta sessão é da frente "beta"/);
      assert.match(e.message, /Peça à sessão dona da frente alfa \(aaaa1111\)/);
      assert.match(e.message, /--para-frente alfa --origem mestra/);
      return true;
    },
  );
  // vale para qualquer relato, não só para o --precisa, e para o formato antigo
  assert.throws(() => relatarComo('bbbb2222-x', ['--frente', 'alfa', '--agora', 'x']), /da frente "alfa"/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--frente', 'alfa', '--tipo', 'fez', '--texto', 't']), /da frente "alfa"/);
  assert.throws(() => relatarComo('aaaa1111-x', ['--frente', 'beta', '--estado', 'parada']), /da frente "beta"/);
  // a própria frente passa; sessão fora do mapa e sem id relatam por qualquer frente, como antes
  assert.equal(relatarComo('bbbb2222-x', ['--frente', 'beta', '--agora', 'x']).ev.frente, 'beta');
  assert.equal(relatarComo('zzzz9999-x', ['--frente', 'alfa', '--agora', 'x']).ev.frente, 'alfa');
  assert.equal(relatarComo('', ['--frente', 'gama', '--agora', 'x']).ev.frente, 'gama');
  assert.throws(() => relatarComo('bbbb2222-x', ['--agora', 'x']), /falta --frente/);
  // frente sem dona: a mensagem não inventa uma
  assert.throws(() => relatarComo('aaaa1111-x', ['--frente', 'beta', '--agora', 'x']), (e) => !/\(\)/.test(e.message) && /dona da frente beta que o relate/.test(e.message));
});

test('relatar --para-frente: só a mestra, com --origem mestra, --fonte e --precisa; o pedido sai com a frente dele', () => {
  const ok = relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--origem', 'mestra', '--fonte', 'CARD-1', '--precisa', 'Reabro o card?']);
  assert.equal(ok.ev.frente, 'alfa');
  assert.equal(ok.ev.grupo, 'Grupo A');
  assert.equal(ok.ev.via, 'mestra');
  assert.equal(ok.ev.sessao, 'bbbb2222-x', 'a sessão que pediu continua sendo a da mestra');
  assert.equal(ok.ev.estado, 'esperando');
  assert.equal(ok.ev.precisa[0].fonte, 'CARD-1');
  assert.equal(ok.aviso, '');
  assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--fonte', 'x', '--precisa', 'p']), /exige --origem mestra/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--origem', 'mestra', '--frente', 'beta', '--agora', 'x']), /só vale com --para-frente/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--origem', 'outra', '--fonte', 'x', '--precisa', 'p']), /só aceita "mestra"/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--origem', 'mestra', '--precisa', 'p']), /exige --fonte/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--origem', 'mestra', '--fonte', 'x']), /falta --precisa/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'nao-existe', '--origem', 'mestra', '--fonte', 'x', '--precisa', 'p']), /não está no MESTRA/);
  assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--frente', 'gama', '--origem', 'mestra', '--fonte', 'x', '--precisa', 'p']), /sem --frente/);
  for (const k of ['--agora', '--feito', '--estado'])
    assert.throws(() => relatarComo('bbbb2222-x', ['--para-frente', 'alfa', '--origem', 'mestra', '--fonte', 'x', '--precisa', 'p', k, 'y']), /só vale --precisa/);
  // para a frente da própria sessão é relato comum (sem selo)
  const propria = relatarComo('bbbb2222-x', ['--para-frente', 'beta', '--origem', 'mestra', '--fonte', 'x', '--precisa', 'p']);
  assert.equal(propria.ev.via, undefined);
  assert.equal(frenteDoRelato(lerArgs(['--frente', 'beta']), { mapa, sessao: 'bbbb2222-x' }).via, '');
});

test('relatar --fonte: uma para todos, uma por pedido, aviso quando falta, corta em 120', () => {
  const um = relatarComo('aaaa1111-x', ['--frente', 'alfa', '--fonte', 'whatsapp:Fulano', '--precisa', 'Um?', '--precisa', 'Dois?']).ev;
  assert.deepEqual(um.precisa.map((p) => p.fonte), ['whatsapp:Fulano', 'whatsapp:Fulano']);
  const duas = relatarComo('aaaa1111-x', ['--frente', 'alfa', '--fonte', 'ata-12', '--fonte', 'CARD-9', '--precisa', 'Um?', '--precisa', 'Dois?']).ev;
  assert.deepEqual(duas.precisa.map((p) => p.fonte), ['ata-12', 'CARD-9']);
  assert.throws(() => relatarComo('aaaa1111-x', ['--frente', 'alfa', '--fonte', 'a', '--fonte', 'b', '--fonte', 'c', '--precisa', 'Um?', '--precisa', 'Dois?']), /uma por --precisa/);
  const sem = relatarComo('aaaa1111-x', ['--frente', 'alfa', '--precisa', 'Um?']);
  assert.match(sem.aviso, /falta --fonte/);
  assert.equal(sem.ev.precisa[0].fonte, undefined);
  assert.equal(relatarComo('aaaa1111-x', ['--frente', 'alfa', '--agora', 'só andando']).aviso, '', 'sem pedido não precisa de fonte');
  assert.equal(relatarComo('aaaa1111-x', ['--frente', 'alfa', '--fonte', 'x'.repeat(300), '--precisa', 'p']).ev.precisa[0].fonte.length, 120);
  assert.equal(relatarComo('aaaa1111-x', ['--frente', 'alfa', '--tipo', 'espera-ok', '--texto', 't', '--pede', 'p', '--fonte', 'CARD-1']).ev.fonte, 'CARD-1');
});

const diaDe = (h, m = 0) => new Date(2026, 0, 2, h, m).getTime();
const AGORA = diaDe(15);
const tsAntes = (min) => new Date(AGORA - min * 60000).toISOString();
const hook = (sessao, tipo, min, extra = {}) => ({ ts: tsAntes(min), sessao, tipo, origem: 'hook', ...extra });
// evento do jeito que o relatar.mjs antigo gravava: a sessão da beta relatando com --frente alfa
const relatoErrado = (min = 20) => ({
  ts: tsAntes(min), sessao: 'bbbb2222-x', conta: 'conta2', titulo: 'Central · Mestra falsa', grupo: 'Grupo A', frente: 'alfa', tipo: 'espera-ok', estado: 'esperando',
  agora: 'texto da alfa que não é da mestra', feito: ['feito da alfa'], precisa: [{ id: 'leg001', texto: 'Reabro o card?' }], texto: 'x', pede: 'Reabro o card?', ref: '', origem: 'relato',
});

test('painel: frente da sessão é a do mapa; o pedido de outra frente vai para o cartão da frente dele', () => {
  const eventos = [
    hook('aaaa1111-x', 'inicio', 60, { titulo: 'Central Alfa · Sessão da alfa', frente: 'alfa' }),
    hook('bbbb2222-x', 'inicio', 55, { titulo: 'Central · Mestra falsa', frente: 'beta' }),
    relatoErrado(20),
    hook('bbbb2222-x', 'parou', 19, { frente: 'beta', texto: 'fala da mestra' }),
  ];
  const p = painel(mapa, eventos, [], { agora: AGORA });
  const por = Object.fromEntries(p.sessoes.map((s) => [s.sessao, s]));

  // a sessão da beta continua beta, não esperando, sem o texto nem o feito da alfa
  assert.equal(por['bbbb2222-x'].frente, 'beta');
  assert.equal(por['bbbb2222-x'].frenteNome, 'Beta');
  assert.notEqual(por['bbbb2222-x'].estado, 'esperando');
  assert.equal(por['bbbb2222-x'].agora, 'fala da mestra');
  assert.deepEqual(por['bbbb2222-x'].feitoHoje, []);
  // o pedido é da alfa, quem pediu foi a mestra, e aparece no cartão da dona da alfa
  assert.equal(p.esperando.length, 1);
  const ped = p.esperando[0];
  assert.deepEqual([ped.id, ped.frente, ped.frenteNome, ped.sessao, ped.sessaoNome, ped.bloco, ped.pelaMestra, ped.fonte], ['leg001', 'alfa', 'Alfa', 'bbbb2222-x', 'Mestra falsa', 'aaaa1111-x', true, '']);
  assert.equal(por['aaaa1111-x'].estado, 'esperando');
  assert.equal(por['aaaa1111-x'].frente, 'alfa');
  assert.doesNotThrow(() => JSON.stringify(p));

  // a sessão que pediu pode fechar tudo dela: o pedido pela mestra é dela
  const f = painel(mapa, [...eventos, montarResolvido({ resolvido: 'tudo', sessao: 'bbbb2222-x' }, { agora: new Date(AGORA - 5 * 60000), env: {} })], [], { agora: AGORA });
  assert.equal(f.esperando.length, 0);
  assert.equal(f.sessoes.find((s) => s.sessao === 'aaaa1111-x').estado, 'trabalhando', 'a alfa deixa de esperar: volta ao que o hook dela diz');
});

test('painel: --para-frente grava o pedido com a frente, a fonte e o selo; o relato da mestra segue o dela', () => {
  const a = montarRelato(lerArgs(['--para-frente', 'alfa', '--origem', 'mestra', '--fonte', 'whatsapp:Fulano', '--precisa', 'Mando o rascunho?']), {
    mapa, conta: 'conta2', agora: new Date(AGORA - 20 * 60000), env: { CLAUDE_CODE_SESSION_ID: 'bbbb2222-x' }, nome: 'Central · Mestra falsa',
  }).ev;
  const dela = montarRelato(lerArgs(['--frente', 'beta', '--agora', 'distribuindo', '--feito', 'li a ata']), {
    mapa, conta: 'conta2', agora: new Date(AGORA - 10 * 60000), env: { CLAUDE_CODE_SESSION_ID: 'bbbb2222-x' }, nome: 'Central · Mestra falsa',
  }).ev;
  const eventos = [hook('aaaa1111-x', 'inicio', 60, { titulo: 'Central Alfa · A', frente: 'alfa' }), a, dela];
  assert.equal(pedidoDeFora(a, mapa), true);
  assert.equal(pedidoDeFora(dela, mapa), false);
  const p = painel(mapa, eventos, [], { agora: AGORA });
  const por = Object.fromEntries(p.sessoes.map((s) => [s.sessao, s]));
  assert.equal(por['bbbb2222-x'].estado, 'trabalhando', 'o pedido pela mestra não deixa a mestra esperando: vale o relato dela');
  assert.equal(por['bbbb2222-x'].agora, 'distribuindo');
  assert.deepEqual(por['bbbb2222-x'].feitoHoje.map((x) => x.texto), ['li a ata']);
  const ped = p.esperando[0];
  assert.deepEqual([ped.frente, ped.sessao, ped.bloco, ped.pelaMestra, ped.fonte, ped.texto], ['alfa', 'bbbb2222-x', 'aaaa1111-x', true, 'whatsapp:Fulano', 'Mando o rascunho?']);
  assert.equal(por['aaaa1111-x'].estado, 'esperando');
  // sessão fora do mapa também: só o `via: mestra` conta
  const fora = painel(mapa, [{ ...a, sessao: 'zzzz9999-x' }, { ...dela, sessao: 'zzzz9999-x', frente: 'beta' }], [], { agora: AGORA });
  assert.equal(fora.esperando[0].pelaMestra, true);
  assert.equal(fora.sessoes.find((s) => s.sessao === 'zzzz9999-x').frente, 'beta');
  assert.equal(fora.sessoes.find((s) => s.sessao === 'zzzz9999-x').estado, 'trabalhando');
});

test('painel: onde o pedido pela mestra aparece (dona, senão a mais recente da frente, senão um cartão da frente)', () => {
  const pedido = (min = 20) => ({ ...relatoErrado(min), sessao: 'bbbb2222-x' });
  // 1) a dona e outra sessão da alfa (mais recente): vence a dona
  const mapaDuas = lerMapaDeTexto(MD.replace('"sessoes": ["aaaa1111"]', '"sessoes": ["aaaa1111", "aaaa5555"]'));
  const comDuas = painel(mapaDuas, [hook('aaaa1111-x', 'inicio', 120), hook('aaaa5555-x', 'inicio', 30), pedido()], [], { agora: AGORA });
  assert.equal(comDuas.esperando[0].bloco, 'aaaa1111-x');
  // 2) sem a dona nos eventos: a mais recente da frente
  const semDona = painel(mapaDuas, [hook('aaaa5555-x', 'inicio', 30), pedido()], [], { agora: AGORA });
  assert.equal(semDona.esperando[0].bloco, 'aaaa5555-x');
  // 3) nenhuma sessão da alfa: um cartão da própria frente, com o nome dela, esperando
  const nenhuma = painel(mapa, [pedido()], [], { agora: AGORA });
  const cartao = nenhuma.sessoes.find((s) => s.sessao === 'frente:alfa');
  assert.equal(nenhuma.esperando[0].bloco, 'frente:alfa');
  assert.deepEqual([cartao.nome, cartao.frente, cartao.frenteNome, cartao.estado, cartao.viva], ['Alfa', 'alfa', 'Alfa', 'esperando', false]);
  assert.equal(cartao.ultimoTs, tsAntes(20));
  // sessão da frente viva sem evento também serve
  const viva = painel(mapa, [pedido()], [{ sessionId: 'aaaa1111-0000', name: 'Central Alfa · viva', status: 'idle', conta: 'conta2' }], { agora: AGORA });
  assert.equal(viva.esperando[0].bloco, 'aaaa1111-0000');
  assert.equal(viva.esperando[0].blocoConta, 'conta2');
  assert.notEqual(viva.sessoes.find((s) => s.sessao === 'bbbb2222-x').estado, 'esperando');
});

test('painel: pedido pela mestra respondido e fechado vira "feito hoje" no cartão da frente', () => {
  const eventos = [hook('aaaa1111-x', 'inicio', 60, { titulo: 'Central Alfa · A', frente: 'alfa' }), relatoErrado(40), montarResolvido({ resolvido: 'leg001' }, { agora: new Date(AGORA - 5 * 60000), env: {} })];
  const respostas = [{ ts: tsAntes(30), pedido_id: 'leg001', sessao: 'bbbb2222-x', resposta: 'Sim', entregue: true }];
  const p = painel(mapa, eventos, [], { agora: AGORA, respostas });
  assert.equal(p.esperando.length + p.respondidos.length, 0);
  const a = p.sessoes.find((s) => s.sessao === 'aaaa1111-x');
  assert.deepEqual(a.feitoHoje.map((x) => [x.texto, x.resposta]), [['Reabro o card?', 'Sim']]);
  assert.equal(p.sessoes.find((s) => s.sessao === 'bbbb2222-x').feitoHoje.length, 0);
});

test('painel: sessão fora do mapa segue o último relato; no mapa nunca muda', () => {
  const rel = (sessao, frente, min) => ({ ...relatoErrado(min), sessao, frente, precisa: [{ id: 'p' + min, texto: 'x' }] });
  const p = painel(mapa, [rel('zzzz9999-x', 'alfa', 30), rel('zzzz9999-x', 'beta', 10)], [], { agora: AGORA });
  assert.equal(p.sessoes.find((s) => s.sessao === 'zzzz9999-x').frente, 'beta');
  const q = painel(mapa, [rel('bbbb2222-x', 'alfa', 30), rel('bbbb2222-x', 'gama', 10)], [{ sessionId: 'bbbb2222-x', name: 'qualquer', status: 'idle' }], { agora: AGORA });
  assert.equal(q.sessoes.find((s) => s.sessao === 'bbbb2222-x').frente, 'beta');
});

test('retrato: a sessão fica na frente do mapa e o pedido de outra frente não entra na frente dela', () => {
  const frentes = retrato(mapa, [hook('bbbb2222-x', 'inicio', 50, { frente: 'beta' }), relatoErrado(20)], []);
  const alfa = frentes.find((f) => f.id === 'alfa');
  const beta = frentes.find((f) => f.id === 'beta');
  assert.equal(alfa.sessoes.length, 0);
  assert.equal(alfa.esperaOk.length, 0);
  assert.deepEqual(beta.sessoes.map((s) => s.sessao), ['bbbb2222-x']);
  assert.equal(beta.esperaOk.length, 0);
});

test('respostas: pedido pela mestra leva via, destino e fonte; o comum fica como era', () => {
  const comum = R.montarResposta({ id: 'abc123', sessao: 's', frente: 'alfa', texto: 'p' }, 'Sim');
  assert.equal(comum.via, undefined);
  assert.equal(comum.fonte, undefined);
  const pm = R.montarResposta({ id: 'abc124', sessao: 'bbbb2222-x', frente: 'alfa', texto: 'p', pelaMestra: true, bloco: 'aaaa1111-x', fonte: 'CARD-1' }, 'Sim');
  assert.deepEqual([pm.via, pm.destino, pm.fonte, pm.sessao, pm.frente], ['mestra', 'aaaa1111-x', 'CARD-1', 'bbbb2222-x', 'alfa']);
});

/* ---------------- caixa "Pedir à mestra", pedido de envio com texto e permissão na aba (16/12/2026) ---------------- */

const PD = await import('./pedido.mjs');
const { ehPedidoDeEnvio, limparMensagem, MENSAGEM_MAX } = await import('./relatar.mjs');
const { ferramentaDaPermissao } = await import('./painel.mjs');
const { execFileSync } = await import('node:child_process');

test('pedido: valida texto (1..2000), frente do mapa e link http(s)', () => {
  const frentes = ['alfa', 'beta'];
  assert.deepEqual(PD.limparPedido({ texto: '  Faz isso\r\ne aquilo  ' }), { texto: 'Faz isso\ne aquilo', frente: '', link: '' }, 'várias linhas valem; sem frente = a mestra decide');
  assert.throws(() => PD.limparPedido({ texto: '   ' }), /vazio/);
  assert.throws(() => PD.limparPedido({}), /inválido/);
  assert.throws(() => PD.limparPedido({ texto: 'x'.repeat(2001) }), /2000/);
  assert.equal(PD.limparPedido({ texto: 'x'.repeat(2000) }).texto.length, 2000);
  assert.equal(PD.limparPedido({ texto: 'a', frente: 'alfa' }, { frentes }).frente, 'alfa');
  assert.throws(() => PD.limparPedido({ texto: 'a', frente: 'nao-existe' }, { frentes }), /não está no MESTRA/);
  assert.throws(() => PD.limparPedido({ texto: 'a', frente: '../x' }, { frentes }), /frente inválida/);
  assert.throws(() => PD.limparPedido({ texto: 'a', frente: 'sem-frente' }, { frentes: ['sem-frente'] }), /frente inválida/);
  assert.throws(() => PD.limparPedido({ texto: 'a', frente: 'alfa' }), /não está no MESTRA/, 'sem mapa não aceita frente');
  assert.equal(PD.limparPedido({ texto: 'a', link: ' https://exemplo.test/x?y=1 ' }).link, 'https://exemplo.test/x?y=1');
  for (const ruim of ['javascript:alert(1)', 'ftp://x.test/a', 'exemplo.test', 'https://a b.test', 'https://x.test/' + 'a'.repeat(500)])
    assert.throws(() => PD.limparPedido({ texto: 'a', link: ruim }), /link/, ruim);
});

test('pedido: grava, o estado só anda para a frente e o texto da mestra vai embaixo', () => {
  const arq = join(TMP, 'pedidos-1', 'pedidos-pedro.jsonl');
  const t0 = new Date('2026-01-02T10:00:00Z');
  const l = PD.gravarPedido({ texto: 'Revisa o card\ne manda', frente: 'alfa', link: 'https://exemplo.test/c' }, { arquivo: arq, agora: t0, id: 'abc123' });
  assert.deepEqual(l, { id: 'abc123', ts: '2026-01-02T10:00:00.000Z', texto: 'Revisa o card\ne manda', frente: 'alfa', link: 'https://exemplo.test/c', estado: 'enviado' });
  assert.match(PD.gravarPedido({ texto: 'outro', frente: '' }, { arquivo: arq, agora: new Date('2026-01-02T10:05:00Z') }).id, /^[0-9a-z]{6}$/);
  assert.deepEqual(PD.lerPedidos(arq).map((p) => [p.id === 'abc123', p.estado, p.frente]), [[true, 'enviado', 'alfa'], [false, 'enviado', '']]);

  assert.throws(() => PD.atualizarPedido('zzz999', 'recebido', '', { arquivo: arq }), /não encontrado/);
  assert.throws(() => PD.atualizarPedido('abc123', 'andamento', '', { arquivo: arq }), /exige --texto/);
  assert.throws(() => PD.atualizarPedido('abc123', 'enviado', '', { arquivo: arq }), /estado inválido/);
  assert.equal(PD.atualizarPedido('abc123', 'recebido', '', { arquivo: arq, agora: new Date('2026-01-02T10:01:00Z') }).estado, 'recebido');
  const a = PD.atualizarPedido('abc123', 'andamento', '  lendo o card\n agora ', { arquivo: arq, agora: new Date('2026-01-02T10:02:00Z') });
  assert.deepEqual([a.estado, a.resposta, a.estadoTs, a.respostaTs], ['andamento', 'lendo o card agora', '2026-01-02T10:02:00.000Z', '2026-01-02T10:02:00.000Z']);
  assert.throws(() => PD.atualizarPedido('abc123', 'recebido', '', { arquivo: arq }), /não volta/);
  const f = PD.atualizarPedido('abc123', 'feito', 'respondido no card', { arquivo: arq, agora: new Date('2026-01-02T10:03:00Z') });
  assert.deepEqual([f.estado, f.resposta, f.texto, f.link], ['feito', 'respondido no card', 'Revisa o card\ne manda', 'https://exemplo.test/c']);
  assert.throws(() => PD.atualizarPedido('abc123', 'feito', 'de novo', { arquivo: arq }), /já está feito/);
});

test('pedido: a linha do vigia tem formato fixo, uma linha, texto até 300 e link no fim', () => {
  assert.equal(PD.linhaPedido({ id: 'abc123', frente: 'alfa', texto: 'Faz isso' }), 'PEDIDO abc123 alfa :: Faz isso');
  assert.equal(PD.linhaPedido({ id: 'abc123', frente: '', texto: 'a mestra decide' }), 'PEDIDO abc123 - :: a mestra decide');
  const l = PD.linhaPedido({ id: 'abc123', frente: 'beta', texto: 'primeira\n\nsegunda   linha ' + 'z'.repeat(400) });
  assert.match(l, /^PEDIDO abc123 beta :: primeira segunda linha z+…$/);
  assert.equal(l.includes('\n'), false);
  assert.equal(l.slice('PEDIDO abc123 beta :: '.length).length, PD.LINHA_VIGIA_MAX);
  assert.equal(PD.linhaPedido({ id: 'abc123', frente: 'alfa', texto: 'olha isto', link: 'https://exemplo.test/x' }), 'PEDIDO abc123 alfa :: olha isto [link: https://exemplo.test/x]');
});

test('pedido.mjs (CLI): --recebido, --andamento, --feito, --ver e --abertos mudam o arquivo; erro sai com código 1', () => {
  const estado = join(TMP, 'estado-cli');
  const arq = join(estado, 'mestra', 'pedidos-pedro.jsonl');
  PD.gravarPedido({ texto: 'pedido pela CLI', frente: 'alfa' }, { arquivo: arq, id: 'cli001' });
  const cli = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, 'pedido.mjs'), ...args], { env: { ...process.env, SINAPSE_ESTADO: estado }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const falha = (...args) => {
    try {
      cli(...args);
    } catch (e) {
      return String(e.stderr);
    }
    return '';
  };
  assert.match(cli('--recebido', 'cli001'), /^a mestra recebeu: cli001/);
  assert.equal(PD.lerPedidos(arq)[0].estado, 'recebido');
  assert.match(cli('--andamento', 'cli001', '--texto', 'lendo o card'), /^em andamento: cli001 · lendo o card/);
  assert.match(falha('--andamento', 'cli001'), /exige --texto/);
  assert.match(falha('--recebido', 'cli001'), /não volta/);
  assert.match(falha('--feito', '../x', '--texto', 'x'), /falta o id/);
  assert.match(falha('--feito', 'nada99', '--texto', 'x'), /não encontrado/);
  assert.equal(JSON.parse(cli('--ver', 'cli001')).resposta, 'lendo o card');
  assert.deepEqual(JSON.parse(cli('--abertos')).map((p) => p.id), ['cli001']);
  assert.match(cli('--feito', 'cli001', '--texto', 'respondido no card'), /^feito: cli001 · respondido no card/);
  assert.deepEqual(JSON.parse(cli('--abertos')), []);
  assert.match(falha(), /uso:/);
});

test('respostas.mjs --vigiar: pedido do Pedro vira linha PEDIDO (os já recebidos não), sem quebrar a linha RESPOSTA', async () => {
  const estado = join(TMP, 'estado-vigia-pedidos');
  const arq = join(estado, 'mestra', 'pedidos-pedro.jsonl');
  const resp = join(estado, 'mestra', 'respostas.jsonl');
  PD.gravarPedido({ texto: 'de antes, ainda não recebido', frente: 'alfa' }, { arquivo: arq, id: 'old001', agora: new Date('2026-01-02T10:00:00Z') });
  PD.gravarPedido({ texto: 'de antes, já recebido', frente: '' }, { arquivo: arq, id: 'old002', agora: new Date('2026-01-02T10:01:00Z') });
  PD.atualizarPedido('old002', 'recebido', '', { arquivo: arq });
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
    await esperar(() => saida.includes('old001'));
    PD.gravarPedido({ texto: 'novo\ncom duas linhas', frente: 'beta', link: 'https://exemplo.test/n' }, { arquivo: arq, id: 'new003' });
    R.gravarResposta({ ts: '2026-01-02T10:00:02.000Z', pedido_id: 'ccc333', sessao: 's-v', sessao_nome: '', conta: '', frente: 'alfa', pergunta: 'Mando?', resposta: 'Sim', entregue: false, texto_editado: 'texto ajustado' }, resp);
    await esperar(() => saida.includes('new003') && saida.includes('ccc333'));
    assert.equal(filho.exitCode, null, 'segue rodando');
    const linhas = saida.trim().split(/\r?\n/);
    assert.equal(linhas[0], 'PEDIDO old001 alfa :: de antes, ainda não recebido');
    assert.deepEqual(linhas.slice(1).sort(), [
      'PEDIDO new003 beta :: novo com duas linhas [link: https://exemplo.test/n]',
      'RESPOSTA ccc333 alfa s-v [editado] :: Mando? => Sim',
    ]);
    assert.equal(linhas.length, 3, 'old002 já foi recebido: não sai');
    // o mesmo pedido não sai duas vezes quando o arquivo muda de novo
    PD.atualizarPedido('new003', 'recebido', '', { arquivo: arq });
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(saida.trim().split(/\r?\n/).length, 3);
  } finally {
    filho.kill();
  }
});

test('pedido de envio: --mensagem/--mensagem-texto + --para guardam o texto inteiro; sem texto avisa e marca semTexto', () => {
  const agora = new Date('2026-01-02T12:00:00Z');
  const fake = (arq) => ({ 'msg.md': 'Oi, Fulano!\r\n\r\nSegue o orçamento.\n\nAbraço' }[arq] ?? (() => { throw new Error('--mensagem: arquivo não encontrado: ' + arq); })());
  const mont = (args, extra = {}) => montarRelato(lerArgs(args), { mapa, conta: 'conta2', agora, env: { CLAUDE_CODE_SESSION_ID: 'aaaa1111-x' }, lerArquivo: fake, ...extra });
  const ok = mont(['--frente', 'alfa', '--fonte', 'CARD-1', '--precisa', 'Mando ao Fulano?', '--mensagem', 'msg.md', '--para', 'Fulano · WhatsApp']);
  assert.equal(ok.aviso, '');
  assert.deepEqual(ok.ev.precisa[0].mensagem, 'Oi, Fulano!\n\nSegue o orçamento.\n\nAbraço', 'guarda as quebras de linha');
  assert.equal(ok.ev.precisa[0].para, 'Fulano · WhatsApp');
  assert.equal(ok.ev.precisa[0].semTexto, undefined);

  const txt = mont(['--frente', 'alfa', '--precisa', 'Posso enviar?', '--mensagem-texto', 'Texto direto', '--para', 'Beltrano · e-mail']);
  assert.equal(txt.ev.precisa[0].mensagem, 'Texto direto');

  // pedido de envio sem texto: avisa e marca; pergunta que não é de envio fica como era
  const sem = mont(['--frente', 'alfa', '--precisa', 'Mando o rascunho?']);
  assert.equal(sem.ev.precisa[0].semTexto, true);
  assert.equal(sem.ev.precisa[0].mensagem, undefined);
  assert.match(sem.aviso, /pedido de envio sem texto/);
  assert.match(sem.aviso, /--mensagem/);
  const soPara = mont(['--frente', 'alfa', '--precisa', 'Pode seguir?', '--para', 'Fulano · WhatsApp']);
  assert.equal(soPara.ev.precisa[0].semTexto, true, '--para sem mensagem também é envio sem texto');
  const comum = mont(['--frente', 'alfa', '--fonte', 'CARD-1', '--precisa', 'Pode seguir com a opção B?']);
  assert.equal(comum.ev.precisa[0].semTexto, undefined);
  assert.equal(comum.aviso, '');
  const semPara = mont(['--frente', 'alfa', '--fonte', 'x', '--precisa', 'Mando?', '--mensagem-texto', 'oi']);
  assert.match(semPara.aviso, /falta --para/);

  // erros: arquivo que não existe, mensagem grande, contagem, flag sem valor, mensagem sem precisa
  assert.throws(() => mont(['--frente', 'alfa', '--precisa', 'Mando?', '--mensagem', 'nao-existe.md']), /não encontrado/);
  assert.throws(() => mont(['--frente', 'alfa', '--precisa', 'Mando?', '--mensagem-texto', 'x'.repeat(MENSAGEM_MAX + 1)]), /passa de 8000/);
  assert.equal(limparMensagem('y'.repeat(MENSAGEM_MAX)).length, MENSAGEM_MAX);
  assert.throws(() => mont(['--frente', 'alfa', '--precisa', 'Mando um?', '--precisa', 'Mando dois?', '--mensagem-texto', 'só uma']), /uma --mensagem por --precisa/);
  assert.throws(() => mont(['--frente', 'alfa', '--agora', 'x', '--mensagem-texto', 'solta']), /junto com --precisa/);
  assert.throws(() => mont(['--frente', 'alfa', '--precisa', 'Mando?', '--mensagem']), /falta o arquivo/);
  assert.throws(() => mont(['--frente', 'alfa', '--precisa', 'Mando?', '--mensagem', 'msg.md', '--mensagem-texto', 'x']), /não os dois/);
  const dois = mont(['--frente', 'alfa', '--fonte', 'x', '--precisa', 'Mando um?', '--precisa', 'Mando dois?', '--mensagem-texto', 'um', '--mensagem-texto', 'dois', '--para', 'Fulano · WhatsApp']);
  assert.deepEqual(dois.ev.precisa.map((p) => [p.mensagem, p.para]), [['um', 'Fulano · WhatsApp'], ['dois', 'Fulano · WhatsApp']]);

  assert.deepEqual(['Mando ao Valdir?', 'Posso postar no canal?', 'Publico a nota?', 'Respondo o card?'].map(ehPedidoDeEnvio), [true, true, true, true]);
  assert.deepEqual(['Pode seguir?', 'O repo é público, subo?', 'Qual opção?'].map(ehPedidoDeEnvio), [false, false, false]);
});

test('painel: pedido de envio leva mensagem, destino e semTexto; resposta editada volta no pedido e no vigia', () => {
  const agora = new Date(2026, 0, 2, 15, 0).getTime();
  const rel = (args, min) => montarRelato(lerArgs(args), { mapa, conta: 'x', agora: new Date(agora - min * 60000), env: {}, lerArquivo: () => '' }).ev;
  const a = rel(['--frente', 'alfa', '--sessao', 'aaaa1111-x', '--precisa', 'Mando ao Fulano?', '--mensagem-texto', 'Oi, Fulano.\n\nTudo bem?', '--para', 'Fulano · WhatsApp'], 20);
  const b = rel(['--frente', 'beta', '--sessao', 'bbbb2222-x', '--precisa', 'Posto no canal?'], 15);
  const p0 = painel(mapa, [a, b], [], { agora });
  const pa = p0.esperando.find((p) => p.id === a.precisa[0].id);
  const pb = p0.esperando.find((p) => p.id === b.precisa[0].id);
  assert.deepEqual([pa.mensagem, pa.para, pa.semTexto], ['Oi, Fulano.\n\nTudo bem?', 'Fulano · WhatsApp', undefined]);
  assert.deepEqual([pb.mensagem, pb.para, pb.semTexto], [undefined, undefined, true]);

  // o Pedro edita e aprova: texto_editado só vale se mudou, e só em pedido com mensagem
  assert.equal(R.limparTextoEditado(pa, 'Oi, Fulano.\r\n\r\nTudo bem?'), '', 'igual ao original não conta como edição');
  assert.equal(R.limparTextoEditado(pa, '  Oi, Fulano!\n\nTudo ótimo?  '), 'Oi, Fulano!\n\nTudo ótimo?');
  assert.equal(R.limparTextoEditado(pa, undefined), '');
  assert.throws(() => R.limparTextoEditado(pb, 'qualquer'), /não tem mensagem/);
  assert.throws(() => R.limparTextoEditado(pa, 'x'.repeat(MENSAGEM_MAX + 1)), /passa de 8000/);
  assert.throws(() => R.limparTextoEditado(pa, '   '), /vazia/);
  const linha = R.montarResposta(pa, 'Sim', { agora: new Date(agora - 5 * 60000), textoEditado: 'Oi, Fulano!\n\nTudo ótimo?' });
  assert.equal(linha.texto_editado, 'Oi, Fulano!\n\nTudo ótimo?');
  assert.equal(R.montarResposta(pa, 'Sim', { textoEditado: 'Oi, Fulano.\n\nTudo bem?' }).texto_editado, undefined);
  assert.match(R.linhaVigia(linha), /^RESPOSTA \S+ alfa aaaa1111-x \[editado\] :: Mando ao Fulano\? => Sim$/);
  assert.match(R.linhaVigia({ ...linha, via: 'mestra' }), / \[pela-mestra\] \[editado\] :: /);
  assert.doesNotMatch(R.linhaVigia({ ...linha, texto_editado: undefined }), /editado/);
  const p1 = painel(mapa, [a, b], [], { agora, respostas: [linha] });
  const resp = [...p1.esperando, ...p1.respondidos].find((p) => p.id === pa.id).resposta;
  assert.equal(resp.textoEditado, 'Oi, Fulano!\n\nTudo ótimo?');
  assert.equal(R.anexarRespostas([pa], [linha])[0].resposta.textoEditado, 'Oi, Fulano!\n\nTudo ótimo?');

  // respostas.mjs --texto <id> imprime só o texto editado (a última resposta vale)
  const estado = join(TMP, 'estado-texto');
  R.gravarResposta(linha, join(estado, 'mestra', 'respostas.jsonl'));
  const cli = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, 'respostas.mjs'), ...args], { env: { ...process.env, SINAPSE_ESTADO: estado }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(cli('--texto', pa.id), 'Oi, Fulano!\n\nTudo ótimo?\n');
  R.gravarResposta({ ...linha, ts: new Date(agora).toISOString(), resposta: 'Não', texto_editado: undefined }, join(estado, 'mestra', 'respostas.jsonl'));
  assert.throws(() => cli('--texto', pa.id), /Command failed/, 'a última resposta não editou: não há texto editado');
});

test('permissão pedida na aba: hook e sessão viva viram pedido com a ferramenta, e o painel não responde', () => {
  const agora = new Date(2026, 0, 2, 15, 0).getTime();
  const ts = (min) => new Date(agora - min * 60000).toISOString();
  const eventos = [
    { ts: ts(30), sessao: 'aaaa1111-x', tipo: 'inicio', origem: 'hook', frente: 'alfa', titulo: 'Alfa · Pacote' },
    { ts: ts(5), sessao: 'aaaa1111-x', tipo: 'espera-ok', origem: 'hook', frente: 'alfa', texto: 'Claude needs your permission to use Bash' },
  ];
  const p = painel(mapa, eventos, [{ sessionId: 'bbbb2222-x', name: 'Beta viva', status: 'waiting', waitingFor: 'approve the permission to use Edit' }], { agora });
  const hook = p.esperando.find((x) => x.origem === 'hook');
  assert.deepEqual([hook.permissao, hook.ferramenta, hook.texto], [true, 'Bash', 'Pedido de permissão: Claude needs your permission to use Bash']);
  const viva = p.esperando.find((x) => x.origem === 'viva');
  assert.deepEqual([viva.permissao, viva.ferramenta], [true, 'Edit']);
  assert.equal(ferramentaDaPermissao('Claude is waiting for your input'), '');
  assert.equal(ferramentaDaPermissao('Claude needs your permission to use mcp__x__y.'), 'mcp__x__y');
  // o pedido de relato (precisa) NÃO é permissão
  const r = painel(mapa, [montarRelato(lerArgs(['--frente', 'alfa', '--sessao', 'aaaa1111-x', '--precisa', 'Pode seguir?']), { mapa, conta: 'x', agora: new Date(agora), env: {} }).ev], [], { agora });
  assert.equal(r.esperando[0].permissao, undefined);
  // quem responder permissão pelo painel recebe recusa (o servidor devolve 400 com esta mensagem)
  assert.throws(() => R.montarResposta(hook, 'Sim'), /aba da sessão/);
  assert.throws(() => R.montarResposta(viva, 'Sim'), /aba da sessão/);
  assert.doesNotThrow(() => R.montarResposta(r.esperando[0], 'Sim'));
});

/* ---------- kanban de 16/12/2026: --estado aguardando (--aguarda) e --estado concluida ---------- */

test('relatar --estado aguardando: --aguarda obrigatório, repete, corta em 120, --fonte opcional; erros claros', () => {
  const agora = new Date('2026-01-02T12:00:00Z');
  const mont = (args) => montarRelato(lerArgs(args), { mapa, conta: 'conta2', agora, env: { CLAUDE_CODE_SESSION_ID: 'aaaa1111-x' } });
  const { ev } = mont(['--frente', 'alfa', '--estado', 'aguardando', '--aguarda', 'fornecedor mandar o token', '--aguarda', 'y'.repeat(150), '--fonte', 'CARD-1']);
  assert.equal(ev.estado, 'aguardando');
  assert.equal(ev.tipo, 'fez', 'quem lê o formato antigo vê "não está trabalhando"');
  assert.deepEqual(ev.aguarda[0], { texto: 'fornecedor mandar o token', fonte: 'CARD-1' });
  assert.equal(ev.aguarda[1].texto.length, 120);
  assert.equal(ev.aguarda[1].inteiro.length, 150);
  assert.equal(ev.texto, 'aguarda fornecedor mandar o token');
  // --aguarda sozinho deduz o estado; uma --fonte por --aguarda
  const d = mont(['--frente', 'alfa', '--aguarda', 'a', '--aguarda', 'b', '--fonte', 'f1', '--fonte', 'f2']).ev;
  assert.equal(d.estado, 'aguardando');
  assert.deepEqual(d.aguarda.map((x) => x.fonte), ['f1', 'f2']);
  assert.equal(mont(['--frente', 'alfa', '--estado', 'aguardando', '--aguarda', 'a']).ev.aguarda[0].fonte, undefined, '--fonte é opcional');
  // com --precisa no mesmo relato, a --fonte é dos pedidos
  const m = mont(['--frente', 'alfa', '--estado', 'aguardando', '--aguarda', 'a', '--precisa', 'Sigo sem?', '--fonte', 'sessão']).ev;
  assert.equal(m.precisa[0].fonte, 'sessão');
  assert.equal(m.aguarda[0].fonte, undefined);

  assert.throws(() => mont(['--frente', 'alfa', '--estado', 'aguardando', '--agora', 'x']), /exige --aguarda/);
  assert.throws(() => mont(['--frente', 'alfa', '--estado', 'aguardando', '--aguarda']), /falta o texto em --aguarda/);
  assert.throws(() => mont(['--frente', 'alfa', '--estado', 'trabalhando', '--aguarda', 'a']), /só vale com --estado aguardando/);
  assert.throws(() => mont(['--frente', 'alfa', '--aguarda', 'z'.repeat(301)]), /300 caracteres/);
  assert.throws(() => mont(['--frente', 'alfa', ...Array(6).fill(['--aguarda', 'a']).flat()]), /no máximo 5/);
  assert.throws(() => mont(['--frente', 'alfa', '--aguarda', 'a', '--aguarda', 'b', '--aguarda', 'c', '--fonte', 'f1', '--fonte', 'f2']), /uma por --aguarda/);
  // a mestra em nome de outra frente não relata estado nem aguarda
  assert.throws(() => mont(['--para-frente', 'beta', '--origem', 'mestra', '--fonte', 'x', '--precisa', 'ok?', '--aguarda', 'a']), /--aguarda é da própria sessão/);
  // --estado concluida
  const c = mont(['--frente', 'alfa', '--estado', 'concluida', '--feito', 'mandei o acompanhamento']).ev;
  assert.equal(c.estado, 'concluida');
  assert.equal(c.tipo, 'fez');
  assert.equal(c.aguarda, undefined);
});

test('painel: aguardando terceiros (desde, limpa com outro estado, fica de um dia para o outro) e concluída', () => {
  const agora = new Date(2026, 0, 2, 15, 0).getTime();
  const rel = (sessao, args, min) => montarRelato(lerArgs(['--frente', 'gama', '--sessao', sessao, ...args]), { mapa, conta: 'x', agora: new Date(agora - min * 60000), env: {} }).ev;
  const eventos = [
    rel('s-agu', ['--aguarda', 'fornecedor mandar o token'], 120),
    rel('s-agu', ['--aguarda', 'Fornecedor  mandar o token', '--aguarda', 'cliente aprovar'], 30), // mesmo texto: o desde fica
    rel('s-limpa', ['--aguarda', 'deploy'], 60),
    rel('s-limpa', ['--estado', 'trabalhando', '--agora', 'voltei'], 10),
    rel('s-ontem', ['--aguarda', 'outra sessão terminar'], 60 * 20), // ontem, sem viva: segue no painel
    rel('s-conc', ['--estado', 'concluida', '--feito', 'mandei o acompanhamento'], 5),
    rel('s-recente', ['--estado', 'parada', '--agora', 'parei no meio'], 10),
    rel('s-volta', ['--estado', 'concluida'], 40),
    rel('s-volta', ['--estado', 'trabalhando', '--agora', 'tarefa nova'], 3), // relato novo de trabalho tira de Concluído
  ];
  const vivas = [{ sessionId: 's-conc', status: 'busy' }]; // o relato sai de dentro do turno: a viva ocupada não desfaz o "concluida"
  const p = painel(mapa, eventos, vivas, { agora });
  const por = Object.fromEntries(p.sessoes.map((s) => [s.sessao, s]));
  const t = (min) => new Date(agora - min * 60000).toISOString();

  assert.equal(por['s-agu'].estado, 'aguardando');
  assert.deepEqual(por['s-agu'].aguarda, [
    { texto: 'Fornecedor mandar o token', desde: t(120) },
    { texto: 'cliente aprovar', desde: t(30) },
  ]);
  assert.equal(por['s-limpa'].estado, 'trabalhando');
  assert.deepEqual(por['s-limpa'].aguarda, []);
  assert.equal(por['s-ontem'].estado, 'aguardando', 'aguardando não vira concluída pelo tempo');
  assert.equal(por['s-conc'].estado, 'concluida');
  assert.deepEqual(por['s-conc'].feitoHoje.map((x) => x.texto), ['mandei o acompanhamento']);
  assert.equal(por['s-recente'].estado, 'parada', 'parou há menos de 30 min: Parado');
  assert.equal(por['s-volta'].estado, 'trabalhando');

  // viva ocupada DEPOIS de um Stop posterior ao relato: trabalho novo, sai de Concluído
  const stop = { ts: t(2), sessao: 's-conc', tipo: 'parou', origem: 'hook', texto: 'ok' };
  const q = painel(mapa, [...eventos, stop], vivas, { agora });
  assert.equal(q.sessoes.find((s) => s.sessao === 's-conc').estado, 'trabalhando');
  // pedido aberto vence o aguardando (Sua ação)
  const r = painel(mapa, [...eventos, rel('s-agu', ['--estado', 'aguardando', '--aguarda', 'cliente aprovar', '--precisa', 'Sigo sem ele?'], 1)], [], { agora });
  assert.equal(r.sessoes.find((s) => s.sessao === 's-agu').estado, 'esperando');
});

test('relatar.mjs (CLI) --estado aguardando grava o evento na pasta de estado e imprime o que aguarda', () => {
  const estado = mkdtempSync(join(tmpdir(), 'mestra-aguarda-'));
  const env = { ...process.env, SINAPSE_ESTADO: estado, SINAPSE_MESTRA_SEM_POST: '1', SINAPSE_MESTRA_SEM_AVISO: '1', VAULT_PATH: join(estado, 'sem-vault'), CLAUDE_CODE_SESSION_ID: 'zzzz9999-x' };
  const saida = execFileSync(process.execPath, [join(import.meta.dirname, 'relatar.mjs'), '--frente', 'alfa', '--estado', 'aguardando', '--aguarda', 'fornecedor mandar o token', '--nome', 'Teste'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(saida, /aguardando/);
  assert.match(saida, /aguarda fornecedor mandar o token/);
  const linhas = lerArq(join(estado, 'mestra', 'eventos.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(linhas.at(-1).estado, 'aguardando');
  assert.deepEqual(linhas.at(-1).aguarda, [{ texto: 'fornecedor mandar o token' }]);
});
