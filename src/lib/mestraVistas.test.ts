// Testes das vistas do painel da sessão mestra (Quadro, Mapa, Linha do dia). Dados FALSOS: frentes
// "alfa", "beta", "gama", sessões aaaa/bbbb/cccc. Rodar: node --test src/lib/mestraVistas.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CartaoSessao, EventoMestra, PedidoMestra } from './mestra.ts';
import {
  CONCLUIDOS_A_VISTA, ROTULO_COLUNA, concluidosDoQuadro, rotuloAguarda,
  COLUNAS, COR_ESTADO, blocoDoPedido, COR_VENCIDO, PALETA_FRENTES, colunasDoQuadro, corDaFrente, frentesDoMapa, hashDaVista, layoutMapa, linhaDoDia, orbita, rotuloCurto, seloDePermissao, vistaDoHash,
} from './mestraVistas.ts';

const H = (h: number, m = 0) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime();
};
const iso = (t: number) => new Date(t).toISOString();

const C = (p: Partial<CartaoSessao>): CartaoSessao => ({
  sessao: 'x', nome: 'x', titulo: '', frente: 'alfa', frenteNome: 'Alfa', conta: '', viva: true, estado: 'parada', agora: '', agoraInteiro: '',
  feitoHoje: [], ultimoTs: iso(H(10)), discreta: false, ...p,
});
const P = (p: Partial<PedidoMestra>): PedidoMestra => ({
  id: 'p', frente: 'alfa', frenteNome: 'Alfa', sessao: 'x', sessaoNome: '', conta: '', texto: 'ok?', inteiro: '', ts: iso(H(9)), origem: 'relato', ...p,
});
const E = (p: Partial<EventoMestra>): EventoMestra => ({ ts: iso(H(9)), sessao: 'x', tipo: 'inicio', origem: 'hook', ...p });

const frentes = [{ id: 'alfa', nome: 'Alfa (um, dois)' }, { id: 'beta', nome: 'Beta' }, { id: 'sem-frente', nome: 'Sem frente' }, { id: 'gama', nome: 'Gama' }];

test('hash da vista: Quadro é o padrão; mapa e linha pelo sufixo', () => {
  assert.equal(vistaDoHash('#/frentes/sessoes'), 'quadro');
  assert.equal(vistaDoHash('#/frentes/sessoes/mapa'), 'mapa');
  assert.equal(vistaDoHash('#/frentes/sessoes/linha'), 'linha');
  assert.equal(vistaDoHash('#/frentes/sessoes/outra'), 'quadro');
  assert.equal(hashDaVista('quadro'), '/frentes/sessoes');
  assert.equal(hashDaVista('mapa'), '/frentes/sessoes/mapa');
});

test('cor da frente é fixa pela ordem do mapa e "sem frente" é neutra', () => {
  assert.equal(corDaFrente('alfa', frentes), PALETA_FRENTES[0]);
  assert.equal(corDaFrente('gama', frentes), PALETA_FRENTES[2]); // "sem-frente" não ocupa cor
  assert.notEqual(corDaFrente('sem-frente', frentes), PALETA_FRENTES[0]);
  assert.equal(corDaFrente('fora-do-mapa', frentes), corDaFrente('fora-do-mapa', frentes));
  for (const c of PALETA_FRENTES) assert.ok(!Object.values(COR_ESTADO).includes(c), 'frente não usa cor de estado');
});

test('rótulo curto corta no parêntese e no limite', () => {
  assert.equal(rotuloCurto('Alfa (um, dois)'), 'Alfa');
  assert.equal(rotuloCurto('Nome muito comprido demais', 10), 'Nome muit…');
  assert.equal(rotuloCurto('Beta / Gama'), 'Beta / Gama');
});

test('quadro: cinco colunas pelo estado; esperando vem dos pedidos, com o número', () => {
  const painel = {
    esperando: [P({ id: 'a1', sessao: 'aaaa', ts: iso(H(9)) }), P({ id: 'b1', sessao: 'bbbb', ts: iso(H(8)) }), P({ id: 'b2', sessao: 'bbbb', ts: iso(H(10)) })],
    sessoes: [
      C({ sessao: 'aaaa', estado: 'esperando' }),
      C({ sessao: 'bbbb', estado: 'esperando', frente: 'beta' }),
      C({ sessao: 'cccc', estado: 'trabalhando', ultimoTs: iso(H(11)) }),
      C({ sessao: 'dddd', estado: 'trabalhando', ultimoTs: iso(H(12)) }),
      C({ sessao: 'eeee', estado: 'concluida', discreta: true, ultimoTs: iso(H(12)) }),
      C({ sessao: 'ffff', estado: 'fechada', ultimoTs: iso(H(8)) }),
      C({ sessao: 'gggg', estado: 'esperando' }), // sem pedido aberto: não fica em "Esperando você"
    ],
  };
  const q = colunasDoQuadro(painel);
  assert.deepEqual(COLUNAS, ['esperando', 'andando', 'aguardando', 'parado', 'concluido']);
  assert.deepEqual(COLUNAS.map((c) => ROTULO_COLUNA[c]), ['Sua ação', 'Andando', 'Aguardando terceiros', 'Parado', 'Concluído hoje']);
  assert.deepEqual(q.esperando.map((b) => [b.sessao.sessao, b.pedidos.length]), [['bbbb', 2], ['aaaa', 1]]);
  assert.deepEqual(q.andando.map((b) => b.sessao.sessao), ['dddd', 'cccc']);
  assert.deepEqual(q.parado.map((b) => b.sessao.sessao), ['gggg', 'ffff']);
  assert.deepEqual(q.concluido.map((b) => b.sessao.sessao), ['eeee'], 'parada há 30 min (discreta) vira concluída');
  const total = COLUNAS.reduce((n, c) => n + q[c].length, 0);
  assert.equal(total, painel.sessoes.length);
});

test('quadro: pedido respondido vai para Andando; entregue segue lá; vencido volta para Esperando, depois dos abertos', () => {
  const resp = (min: number, entregue = false) => ({ texto: 'Sim', ts: iso(H(14) - min * 60_000), entregue, entregueTs: entregue ? iso(H(14)) : '' });
  const painel = {
    esperando: [
      P({ id: 'v1', sessao: 'vvvv', ts: iso(H(8)), situacao: 'vencido', resposta: resp(45) }), // mais antigo, mas vencido: depois
      P({ id: 'a1', sessao: 'aaaa', ts: iso(H(9)), situacao: 'aberto' }),
      P({ id: 'm1', sessao: 'mmmm', ts: iso(H(9)), situacao: 'aberto' }),
      P({ id: 'm3', sessao: 'mmmm', ts: iso(H(9)), situacao: 'vencido', resposta: resp(40) }),
    ],
    respondidos: [
      P({ id: 'r1', sessao: 'rrrr', situacao: 'respondido', resposta: resp(5) }),
      P({ id: 'e1', sessao: 'eeee', situacao: 'respondido', resposta: resp(10, true) }), // entregue: segue andando
      P({ id: 'm2', sessao: 'mmmm', situacao: 'respondido', resposta: resp(5) }),
    ],
    sessoes: [
      C({ sessao: 'vvvv', estado: 'esperando', selo: 'nao-executada' }),
      C({ sessao: 'aaaa', estado: 'esperando' }),
      C({ sessao: 'mmmm', estado: 'esperando' }),
      C({ sessao: 'rrrr', estado: 'parada', ultimoTs: iso(H(11)) }), // o quadro não depende do estado do servidor
      C({ sessao: 'eeee', estado: 'trabalhando', selo: 'fazendo', ultimoTs: iso(H(12)) }),
      C({ sessao: 'ffff', estado: 'parada', feitoHoje: [{ texto: 'ok?', inteiro: '', ts: iso(H(13)), resposta: 'Sim', respostaTs: iso(H(12)) }] }),
    ],
  };
  const q = colunasDoQuadro(painel);
  assert.deepEqual(q.esperando.map((b) => [b.sessao.sessao, b.pedidos.length, b.vencido]), [['mmmm', 2, false], ['aaaa', 1, false], ['vvvv', 1, true]]);
  assert.deepEqual(q.andando.map((b) => [b.sessao.sessao, b.respondidos.length]), [['eeee', 1], ['rrrr', 1]]);
  assert.equal(q.esperando[0].respondidos.length, 1, 'o respondido de uma sessão que ainda espera fica no bloco, sem tirar da coluna');
  assert.deepEqual(q.parado.map((b) => b.sessao.sessao), ['ffff'], 'fechado com resposta: regra normal');
  // mapa: respondido não conta nem pinta; vencido sozinho pinta de âmbar fraco
  const nos = frentesDoMapa([{ id: 'alfa', nome: 'Alfa' }, { id: 'beta', nome: 'Beta' }], {
    esperando: [P({ id: 'v', sessao: 'vvvv', frente: 'beta', situacao: 'vencido', resposta: resp(45) })],
    respondidos: [P({ id: 'r', sessao: 'rrrr', frente: 'alfa', situacao: 'respondido', resposta: resp(5) })],
    sessoes: [C({ sessao: 'rrrr', frente: 'alfa', estado: 'trabalhando' }), C({ sessao: 'vvvv', frente: 'beta', estado: 'esperando' })],
  });
  assert.deepEqual(nos.map((n) => [n.id, n.estado, n.pedidos, n.vencido]), [['alfa', 'andando', 0, false], ['beta', 'esperando', 1, true]]);
  assert.deepEqual(nos[1].sessoes, [{ sessao: 'vvvv', coluna: 'esperando', vencido: true }]);
  assert.deepEqual(nos[0].sessoes, [{ sessao: 'rrrr', coluna: 'andando' }]);
  assert.notEqual(COR_VENCIDO, COR_ESTADO.esperando);
  assert.ok(!PALETA_FRENTES.includes(COR_VENCIDO));
});

test('linha do dia: marca de "respondido" na hora da resposta (aberto ou já feito)', () => {
  const agora = H(15);
  const l = linhaDoDia(
    [E({ sessao: 'aaaa', tipo: 'inicio', ts: iso(H(9)) })],
    [C({ sessao: 'aaaa', estado: 'trabalhando' }), C({ sessao: 'bbbb', feitoHoje: [{ texto: 'x', inteiro: '', ts: iso(H(13)), resposta: 'Sim', respostaTs: iso(H(12, 30)) }] })],
    agora,
    [
      P({ sessao: 'aaaa', situacao: 'respondido', resposta: { texto: 'Sim', ts: iso(H(14, 50)), entregue: false } }),
      P({ sessao: 'aaaa', situacao: 'aberto' }),
      P({ sessao: 'aaaa', situacao: 'respondido', resposta: { texto: 'velha', ts: iso(agora - 2 * 86400_000), entregue: false } }), // outro dia
    ],
  );
  assert.deepEqual(l.faixas[0].respostas, [H(14, 50)]);
  assert.deepEqual(l.faixas[1].respostas, [H(12, 30)]);
  assert.deepEqual(linhaDoDia([], [C({ sessao: 'aaaa' })], agora).faixas[0].respostas, []);
});

test('mapa: estado do nó, pedidos, órbita e frente apagada', () => {
  const painel = {
    esperando: [P({ sessao: 'aaaa', frente: 'alfa' })],
    sessoes: [C({ sessao: 'aaaa', estado: 'esperando', frente: 'alfa' }), C({ sessao: 'cccc', estado: 'trabalhando', frente: 'alfa' }), C({ sessao: 'bbbb', estado: 'trabalhando', frente: 'beta' })],
  };
  const nos = frentesDoMapa(frentes, painel);
  assert.deepEqual(nos.map((n) => n.id), ['alfa', 'beta', 'gama']); // sem-frente vazia fica de fora; ordem do mapa
  assert.equal(nos[0].estado, 'esperando');
  assert.equal(nos[0].pedidos, 1);
  assert.deepEqual(nos[0].sessoes.map((s) => s.coluna), ['esperando', 'andando']);
  assert.equal(nos[1].estado, 'andando');
  assert.equal(nos[2].estado, 'parado');
  assert.equal(nos[2].apagada, true);
  assert.equal(nos[0].apagada, false);
  // sem-frente com sessão entra
  const com = frentesDoMapa(frentes, { esperando: [], sessoes: [C({ sessao: 'zzzz', frente: 'sem-frente' })] });
  assert.ok(com.some((n) => n.id === 'sem-frente'));
});

test('layout do mapa é estável e cabe na caixa', () => {
  const a = layoutMapa(7, 900, 560);
  const b = layoutMapa(7, 900, 560);
  assert.deepEqual(a, b);
  assert.equal(a.nos.length, 7);
  assert.equal(a.nos[0].x, 450); // o primeiro no topo
  assert.ok(a.nos[0].y < a.centro.y);
  for (const w of [340, 900]) {
    const h = w < 500 ? 460 : 560;
    for (const p of layoutMapa(11, w, h).nos) {
      assert.ok(p.x >= 60 && p.x <= w - 60, `x ${p.x} dentro de ${w}`);
      assert.ok(p.y >= 50 && p.y <= h - 50, `y ${p.y} dentro de ${h}`);
    }
  }
  const o = orbita(12, 30);
  assert.equal(o.length, 8);
  for (const p of o) assert.ok(Math.abs(Math.hypot(p.x, p.y) - 30) < 0.2);
});

test('linha do dia: blocos entre início e parada, emenda curta, losango na espera, andando vai até agora', () => {
  const agora = H(15);
  const ev: EventoMestra[] = [
    E({ sessao: 'aaaa', tipo: 'inicio', ts: iso(H(9)) }),
    E({ sessao: 'aaaa', tipo: 'parou', ts: iso(H(9, 30)) }),
    E({ sessao: 'aaaa', tipo: 'parou', ts: iso(H(9, 45)) }), // 15 min depois: emenda (trabalhou de novo)
    E({ sessao: 'aaaa', tipo: 'parou', ts: iso(H(11)) }), // 75 min depois: não emenda
    { ts: iso(H(11, 5)), sessao: 'aaaa', tipo: 'espera-ok', origem: 'relato', estado: 'esperando', precisa: [{ id: 'q', texto: 'ok?' }] } as any,
    E({ sessao: 'bbbb', tipo: 'inicio', ts: iso(H(14)) }),
    E({ sessao: 'cccc', tipo: 'inicio', ts: iso(H(7, 10)) }),
    E({ sessao: 'cccc', tipo: 'fim', ts: iso(H(7, 40)) }),
    E({ sessao: 'aaaa', tipo: 'inicio', ts: iso(agora - 3 * 86400_000) }), // outro dia: fora
  ];
  const l = linhaDoDia(ev, [C({ sessao: 'aaaa', estado: 'esperando' }), C({ sessao: 'bbbb', estado: 'trabalhando' }), C({ sessao: 'cccc', estado: 'fechada' })], agora);
  const [a, b, c] = l.faixas;
  assert.deepEqual(a.blocos, [{ de: H(9), ate: H(9, 45) }]);
  assert.deepEqual(a.esperas, [H(11, 5)]);
  assert.deepEqual(a.toques, [H(11)]); // parou solto, sem começo conhecido
  assert.deepEqual(b.blocos, [{ de: H(14), ate: agora }]);
  assert.deepEqual(c.blocos, [{ de: H(7, 10), ate: H(7, 40) }]);
  assert.equal(l.de, H(7)); // alargou até o primeiro evento (hora cheia)
  assert.equal(l.ate, H(20));
  assert.equal(l.agora, agora);
});

test('linha do dia: sem eventos hoje fica das 8h às 20h', () => {
  const l = linhaDoDia([], [C({ sessao: 'aaaa' })], H(12));
  assert.equal(l.de, H(8));
  assert.equal(l.ate, H(20));
  assert.deepEqual(l.faixas[0].blocos, []);
});

test('frente fixa: pedido da mestra em nome de outra frente aparece no bloco da frente, com o selo, não no da mestra', () => {
  // a mestra (sessão "mmmm", frente omega) abriu dois pedidos para a frente alfa, cujo bloco é "aaaa"
  const pedMestra = (id: string, p: Partial<PedidoMestra> = {}) =>
    P({ id, sessao: 'mmmm', sessaoNome: 'Mestra falsa', frente: 'alfa', frenteNome: 'Alfa', bloco: 'aaaa', pelaMestra: true, fonte: 'CARD-1', ...p });
  const painel = {
    esperando: [pedMestra('m1'), pedMestra('m2', { ts: iso(H(10)) }), P({ id: 'a1', sessao: 'aaaa', frente: 'alfa' })],
    respondidos: [pedMestra('m3', { situacao: 'respondido', resposta: { texto: 'Sim', ts: iso(H(11)), entregue: false } })],
    sessoes: [
      C({ sessao: 'aaaa', frente: 'alfa', estado: 'esperando' }),
      C({ sessao: 'mmmm', frente: 'omega', frenteNome: 'Omega', estado: 'trabalhando' }),
    ],
  };
  assert.equal(blocoDoPedido(painel.esperando[0]), 'aaaa');
  assert.equal(blocoDoPedido(P({ sessao: 'x' })), 'x', 'sem bloco, vale a sessão (dado de antes)');
  const q = colunasDoQuadro(painel);
  assert.deepEqual(q.esperando.map((b) => [b.sessao.sessao, b.pedidos.length, b.pelaMestra]), [['aaaa', 3, 3]]);
  assert.deepEqual(q.andando.map((b) => [b.sessao.sessao, b.pedidos.length, b.pelaMestra]), [['mmmm', 0, 0]], 'a mestra segue andando, sem os pedidos da alfa');
  assert.equal(q.esperando[0].respondidos.length, 1);
  // o nó da frente conta os pedidos pela frente do PEDIDO; a omega fica sem pedido
  const nos = frentesDoMapa([{ id: 'alfa', nome: 'Alfa' }, { id: 'omega', nome: 'Omega' }], painel);
  assert.deepEqual(nos.map((n) => [n.id, n.estado, n.pedidos]), [['alfa', 'esperando', 3], ['omega', 'andando', 0]]);
});

test('linha do dia: relato de outra frente não conta para quem pediu; o pedido vira losango na faixa da frente', () => {
  const agora = H(15);
  const deFora = { ts: iso(H(11)), sessao: 'mmmm', tipo: 'espera-ok', origem: 'relato', estado: 'esperando', frente: 'alfa', deFora: true, precisa: [{ id: 'q', texto: 'ok?' }] } as any;
  const ev: EventoMestra[] = [E({ sessao: 'mmmm', tipo: 'inicio', ts: iso(H(10)) }), deFora, E({ sessao: 'mmmm', tipo: 'parou', ts: iso(H(12)) })];
  const l = linhaDoDia(
    ev,
    [C({ sessao: 'mmmm', frente: 'omega', estado: 'parada' }), C({ sessao: 'aaaa', frente: 'alfa', estado: 'esperando' })],
    agora,
    [P({ id: 'q', sessao: 'mmmm', bloco: 'aaaa', frente: 'alfa', pelaMestra: true, ts: iso(H(11)) })],
  );
  const [mestra, alfa] = l.faixas;
  assert.deepEqual(mestra.esperas, [], 'a mestra não "passou a esperar você" por um pedido da alfa');
  assert.deepEqual(mestra.blocos, [{ de: H(10), ate: H(12) }], 'o relato de fora não corta o bloco de trabalho dela');
  assert.deepEqual(alfa.esperas, [H(11)]);
});

test('quadro: permissão pedida na aba aparece no bloco com a ferramenta; pedido comum não', () => {
  const painel = {
    esperando: [
      P({ id: 'p1', sessao: 'a', origem: 'hook', permissao: true, ferramenta: 'Bash' }),
      P({ id: 'p2', sessao: 'b', origem: 'hook', permissao: true, ferramenta: 'Bash' }),
      P({ id: 'p3', sessao: 'b', origem: 'viva', permissao: true, ferramenta: 'Edit' }),
      P({ id: 'p4', sessao: 'c' }),
      P({ id: 'p5', sessao: 'd', origem: 'hook', permissao: true }),
      P({ id: 'p6', sessao: 'd' }),
    ],
    sessoes: ['a', 'b', 'c', 'd'].map((x) => C({ sessao: x, nome: x, estado: 'esperando' })),
  };
  const por = Object.fromEntries(colunasDoQuadro(painel).esperando.map((b) => [b.sessao.sessao, b]));
  assert.deepEqual(por.a.permissao, { total: 1, ferramentas: ['Bash'] });
  assert.deepEqual(por.b.permissao, { total: 2, ferramentas: ['Bash', 'Edit'] }, 'ferramentas sem repetir');
  assert.deepEqual(por.c.permissao, { total: 0, ferramentas: [] });
  assert.equal(seloDePermissao(por.a), 'Permissão pedida na aba · Bash');
  assert.equal(seloDePermissao(por.b), 'Permissão pedida na aba · Bash, Edit');
  assert.equal(seloDePermissao(por.c), '', 'sem permissão não tem selo');
  assert.equal(seloDePermissao(por.d), '1 permissão na aba', 'misturado com pedido comum: só conta');
});

/* ---------- kanban de 16/12/2026: Aguardando terceiros e Concluído hoje ---------- */

const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contraste = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('cores novas: aguardando e concluído fora da paleta, distintas dos estados, contraste >= 4,5 nos dois fundos', () => {
  for (const c of ['aguardando', 'concluido'] as const) {
    const cor = COR_ESTADO[c];
    assert.ok(!PALETA_FRENTES.includes(cor), c + ' fora da paleta das frentes');
    assert.equal(Object.values(COR_ESTADO).filter((x) => x === cor).length, 1, c + ' com cor própria');
    assert.notEqual(cor, COR_VENCIDO);
    for (const fundo of ['#11141C', '#0C0E14']) assert.ok(contraste(cor, fundo) >= 4.5, `${c} contra ${fundo}: ${contraste(cor, fundo).toFixed(2)}`);
  }
  assert.ok(Math.abs(contraste(COR_ESTADO.aguardando, '#11141C') - 6.83) < 0.01, 'o número anotado no comentário');
});

test('quadro: aguardando terceiros tem coluna própria, quem espera há mais tempo primeiro; pedido aberto vence', () => {
  const painel = {
    esperando: [P({ id: 'x1', sessao: 'pppp' })],
    sessoes: [
      C({ sessao: 'aaaa', estado: 'aguardando', aguarda: [{ texto: 'fornecedor mandar o token', desde: iso(H(11)) }], ultimoTs: iso(H(12)) }),
      C({ sessao: 'bbbb', estado: 'aguardando', aguarda: [{ texto: 'deploy da outra sessão', desde: iso(H(9)) }], ultimoTs: iso(H(13)) }),
      C({ sessao: 'pppp', estado: 'esperando', aguarda: [{ texto: 'cliente responder', desde: iso(H(8)) }] }),
    ],
  };
  const q = colunasDoQuadro(painel);
  assert.deepEqual(q.aguardando.map((b) => b.sessao.sessao), ['bbbb', 'aaaa']);
  assert.deepEqual(q.esperando.map((b) => b.sessao.sessao), ['pppp'], 'pedido aberto do Pedro: Sua ação');
  assert.equal(rotuloAguarda('fornecedor mandar o token'), 'aguarda fornecedor mandar o token');
  assert.equal(rotuloAguarda('Aguarda o cliente'), 'Aguarda o cliente');
});

test('concluído hoje: feitos, pedidos resolvidos, sessão concluída sem item e pedidos do Pedro feitos hoje; mais recente primeiro', () => {
  const agora = H(18);
  const painel = {
    esperando: [],
    sessoes: [
      C({ sessao: 'aaaa', estado: 'trabalhando', feitoHoje: [{ texto: 'subi a correção', inteiro: '', ts: iso(H(10)) }, { texto: 'Apago?', inteiro: '', ts: iso(H(15)), resposta: 'Sim', respostaTs: iso(H(14)) }] }),
      C({ sessao: 'bbbb', estado: 'concluida', frente: 'beta', frenteNome: 'Beta', agora: 'mandei o acompanhamento', ultimoTs: iso(H(12)) }),
      C({ sessao: 'cccc', estado: 'parada', resolvidosHoje: [{ id: 'r1', texto: 'Posso fechar?', inteiro: '', ts: iso(H(16)) }] }),
      C({ sessao: 'dddd', estado: 'concluida', feitoHoje: [{ texto: 'registrei', inteiro: '', ts: iso(H(11)) }], ultimoTs: iso(H(11)) }),
    ],
  };
  const meus = [
    { id: 'm1', ts: iso(H(9)), texto: 'organiza a fila', frente: '', estado: 'feito' as const, estadoTs: iso(H(17)), resposta: 'fila em ordem' },
    { id: 'm2', ts: iso(H(9)), texto: 'em aberto', frente: '', estado: 'andamento' as const, estadoTs: iso(H(10)) },
    { id: 'm3', ts: iso(H(9) - 86_400_000), texto: 'de ontem', frente: '', estado: 'feito' as const, estadoTs: iso(H(9) - 86_400_000) },
  ];
  const itens = concluidosDoQuadro(painel, meus, agora);
  assert.deepEqual(itens.map((i) => [i.tipo, i.texto]), [
    ['meu', 'organiza a fila'],
    ['resolvido', 'Posso fechar?'],
    ['feito', 'Apago?'],
    ['sessao', 'mandei o acompanhamento'],
    ['feito', 'registrei'],
    ['feito', 'subi a correção'],
  ]);
  assert.equal(itens[2].resposta, 'Sim');
  assert.equal(itens[3].sessao, 'bbbb');
  assert.equal(itens.filter((i) => i.sessao === 'dddd').length, 1, 'sessão concluída com item não ganha a linha extra');
  assert.equal(CONCLUIDOS_A_VISTA, 8);
});

test('mapa e linha do dia tratam aguardando e concluída', () => {
  const painel = {
    esperando: [],
    sessoes: [
      C({ sessao: 'aaaa', frente: 'alfa', estado: 'aguardando', aguarda: [{ texto: 'x', desde: iso(H(9)) }] }),
      C({ sessao: 'bbbb', frente: 'alfa', estado: 'concluida' }),
      C({ sessao: 'cccc', frente: 'beta', estado: 'concluida' }),
      C({ sessao: 'dddd', frente: 'gama', estado: 'parada' }),
      C({ sessao: 'eeee', frente: 'gama', estado: 'concluida' }),
    ],
  };
  const nos = frentesDoMapa(frentes, painel);
  const por = Object.fromEntries(nos.map((n) => [n.id, n]));
  assert.equal(por.alfa.estado, 'aguardando');
  assert.equal(por.beta.estado, 'concluido');
  assert.equal(por.gama.estado, 'parado', 'uma parada no meio segura o nó em Parado');
  assert.deepEqual(por.alfa.sessoes.map((s) => s.coluna), ['aguardando', 'concluido']);

  const ev = (min: number, p: Partial<EventoMestra> & Record<string, unknown>) => E({ sessao: 'aaaa', ts: iso(H(9) + min * 60_000), ...p });
  const eventos = [
    ev(0, { tipo: 'inicio' }),
    ev(30, { tipo: 'fez', origem: 'relato', estado: 'aguardando' } as any),
    ev(60, { tipo: 'fez', origem: 'relato', estado: 'aguardando' } as any), // segue aguardando: não marca de novo
    ev(90, { tipo: 'fazendo', origem: 'relato', estado: 'trabalhando' } as any),
    ev(120, { tipo: 'fez', origem: 'relato', estado: 'aguardando' } as any),
    ev(150, { tipo: 'fez', origem: 'relato', estado: 'concluida' } as any),
  ];
  const l = linhaDoDia(eventos, [C({ sessao: 'aaaa', estado: 'concluida' })], H(18));
  const f = l.faixas[0];
  assert.deepEqual(f.aguardas, [H(9, 30), H(11)]);
  assert.deepEqual(f.blocos[0], { de: H(9), ate: H(9, 30) }, 'aguardando fecha o bloco de trabalho');
  assert.ok(f.blocos.every((b) => b.ate <= H(11, 30)), 'concluída não deixa bloco aberto');
});
