// Testes da caixa "Pedir à mestra" e da lista "Seus pedidos à mestra". Dados FALSOS.
// Rodar: node --test src/lib/mestraPedidos.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PedidoPedro } from './mestra.ts';
import {
  ESTADOS_PEDIDO, ROTULO_PEDIDO, etapaDoPedido, horaDoPedido, linkCurto, linkSeguro, mensagemEditada, pedidosDoQuadro, pedidosVisiveis, textoCurto, validarPedido,
} from './mestraPedidos.ts';

const H = (dia: number, h: number, m = 0) => new Date(2026, 11, dia, h, m, 0, 0).getTime();
const AGORA = H(16, 15, 0);
const iso = (t: number) => new Date(t).toISOString();
const P = (p: Partial<PedidoPedro>): PedidoPedro => ({ id: 'abc123', ts: iso(H(16, 9)), texto: 'faz isso', frente: '', estado: 'enviado', estadoTs: iso(H(16, 9)), ...p });

test('estados do pedido: rótulos do Pedro e etapa de 1 a 4', () => {
  assert.deepEqual(ESTADOS_PEDIDO.map((e) => ROTULO_PEDIDO[e]), ['enviado', 'a mestra recebeu', 'em andamento', 'feito']);
  assert.deepEqual(ESTADOS_PEDIDO.map(etapaDoPedido), [1, 2, 3, 4]);
});

test('lista: os de hoje e os de antes que ainda não estão feitos; o mais novo primeiro', () => {
  const lista = pedidosVisiveis(
    [
      P({ id: 'a', ts: iso(H(16, 9)), estado: 'feito' }),
      P({ id: 'b', ts: iso(H(16, 13)), estado: 'enviado' }),
      P({ id: 'c', ts: iso(H(15, 18)), estado: 'andamento' }), // ontem e aberto: fica
      P({ id: 'd', ts: iso(H(15, 17)), estado: 'feito' }), // ontem e feito: sai
      P({ id: 'e', ts: iso(H(10, 8)), estado: 'recebido' }), // dias atrás e aberto: fica
      P({ id: 'f', ts: 'lixo' }),
    ],
    AGORA,
  );
  assert.deepEqual(lista.map((p) => p.id), ['b', 'a', 'c', 'e']);
  assert.deepEqual(pedidosVisiveis(undefined, AGORA), []);
});

test('hora: hoje só a hora, ontem e antes com o dia', () => {
  assert.equal(horaDoPedido(iso(H(16, 9, 5)), AGORA), '09:05');
  assert.equal(horaDoPedido(iso(H(15, 22, 40)), AGORA), 'ontem 22:40');
  assert.equal(horaDoPedido(iso(H(10, 8, 0)), AGORA), '10/12 08:00');
  assert.equal(horaDoPedido('', AGORA), '');
});

test('texto curto e link: uma linha, corte com reticências, só http(s) vira link', () => {
  assert.equal(textoCurto('a\n\nb   c'), 'a b c');
  assert.equal(textoCurto('x'.repeat(300), 50).length, 50);
  assert.ok(textoCurto('x'.repeat(300), 50).endsWith('…'));
  assert.equal(linkSeguro('https://exemplo.test/a'), true);
  assert.equal(linkSeguro('javascript:alert(1)'), false);
  assert.equal(linkSeguro('https://a b.test'), false);
  assert.equal(linkSeguro(undefined), false);
  assert.equal(linkCurto('https://www.exemplo.test/pasta/arquivo'), 'exemplo.test/pasta/arquivo');
  assert.equal(linkCurto('https://exemplo.test/'), 'exemplo.test');
  assert.ok(linkCurto('https://exemplo.test/' + 'p'.repeat(100)).length <= 36);
});

test('validar: vazio, passa de 2000 e link ruim dizem o que fazer', () => {
  assert.equal(validarPedido('faz isso', ''), '');
  assert.equal(validarPedido('faz isso', 'https://exemplo.test/a'), '');
  assert.match(validarPedido('   ', ''), /Escreva/);
  assert.match(validarPedido('x'.repeat(2001), ''), /2000/);
  assert.match(validarPedido('ok', 'exemplo.test'), /http/);
});

test('mensagem editada: ignora fim de linha e espaço nas pontas', () => {
  assert.equal(mensagemEditada('Oi\n\nTudo bem?', 'Oi\r\n\r\nTudo bem?  '), false);
  assert.equal(mensagemEditada('Oi\n\nTudo bem?', 'Oi\n\nTudo ótimo?'), true);
});

test('quadro: pedidos em aberto em Andando (mais antigo primeiro), feitos de hoje em Concluído hoje; feito de ontem some', () => {
  const ps = [
    P({ id: 'a', ts: iso(H(16, 10)), estado: 'andamento' }),
    P({ id: 'b', ts: iso(H(16, 9)), estado: 'enviado' }),
    P({ id: 'c', ts: iso(H(15, 9)), estado: 'recebido' }),
    P({ id: 'd', ts: iso(H(16, 8)), estado: 'feito', estadoTs: iso(H(16, 11)) }),
    P({ id: 'e', ts: iso(H(16, 7)), estado: 'feito', estadoTs: iso(H(16, 12)) }),
    P({ id: 'f', ts: iso(H(15, 7)), estado: 'feito', estadoTs: iso(H(15, 8)) }),
  ];
  const q = pedidosDoQuadro(ps, AGORA);
  assert.deepEqual(q.andando.map((p) => p.id), ['c', 'b', 'a']);
  assert.deepEqual(q.concluido.map((p) => p.id), ['e', 'd']);
  assert.deepEqual(pedidosDoQuadro(undefined, AGORA), { andando: [], concluido: [] });
});
