import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarQuadro, gravarCena, lerCena, listarQuadros, notaDoQuadro, PASTA_QUADROS } from './quadros.mjs';

const EL = (id) => ({ id, type: 'rectangle', x: 0, y: 0, width: 10, height: 10 });

function vault() {
  const v = mkdtempSync(join(tmpdir(), 'quadros-'));
  const p = join(v, PASTA_QUADROS);
  mkdirSync(p, { recursive: true });
  writeFileSync(join(p, 'quadro-a.md'), notaDoQuadro({ titulo: 'Quadro A', hoje: '2026-11-29', periodo: 'dez → abr' }));
  writeFileSync(join(p, 'quadro-a.excalidraw'), JSON.stringify({ type: 'excalidraw', elements: [EL('r1')], appState: {}, files: {} }));
  writeFileSync(join(p, 'quadro-velho.md'), notaDoQuadro({ titulo: 'Quadro velho', hoje: '2026-07-16', status: 'arquivado' }));
  return v;
}

test('lista os em uso primeiro, com título da nota e se há desenho', () => {
  const l = listarQuadros(vault());
  assert.deepEqual(l.map((q) => q.id), ['quadro-a', 'quadro-velho']);
  assert.equal(l[0].titulo, 'Quadro A');
  assert.equal(l[0].periodo, 'dez → abr');
  assert.equal(l[0].temCena, true);
  assert.equal(l[1].temCena, false);
});

test('grava a cena, tira apagados e trava pela versão lida', () => {
  const v = vault();
  const { versao } = lerCena(v, 'quadro-a');
  const r = gravarCena(v, 'quadro-a', { elements: [EL('r1'), { ...EL('r2'), isDeleted: true }, EL('r3')] }, versao);
  const salvo = JSON.parse(readFileSync(join(v, PASTA_QUADROS, 'quadro-a.excalidraw'), 'utf8'));
  assert.deepEqual(salvo.elements.map((e) => e.id), ['r1', 'r3']);
  assert.throws(() => gravarCena(v, 'quadro-a', { elements: [EL('r9')] }, versao), (e) => e.code === 409);
  assert.doesNotThrow(() => gravarCena(v, 'quadro-a', { elements: [EL('r9')] }, r.versao));
});

test('nunca grava quadro vazio por cima de quadro com conteúdo, salvo pedido explícito', () => {
  const v = vault();
  const { versao } = lerCena(v, 'quadro-a');
  assert.throws(() => gravarCena(v, 'quadro-a', { elements: [] }, versao), (e) => e.code === 409 && /vazio/.test(e.message));
  assert.throws(() => gravarCena(v, 'quadro-a', { elements: [{ ...EL('r1'), isDeleted: true }] }, versao), /vazio/);
  assert.equal(lerCena(v, 'quadro-a').cena.elements.length, 1);
  assert.doesNotThrow(() => gravarCena(v, 'quadro-a', { elements: [], apagarTudo: true }, versao));
});

test('recusa cena inválida, id que escapa da pasta e quadro inexistente', () => {
  const v = vault();
  assert.throws(() => gravarCena(v, 'quadro-a', { elements: 'x' }), /cena inválida/);
  assert.throws(() => gravarCena(v, 'quadro-a', { elements: [{ id: 1 }] }), /sem id ou tipo/);
  assert.throws(() => gravarCena(v, '../x', { elements: [] }), /inválido/);
  assert.throws(() => gravarCena(v, 'nao-existe', { elements: [] }), (e) => e.code === 404);
  assert.throws(() => lerCena(v, 'quadro-velho'), (e) => e.code === 404);
});

test('desenho quebrado no disco responde 409', () => {
  const v = vault();
  writeFileSync(join(v, PASTA_QUADROS, 'quadro-a.excalidraw'), '{ quebrado');
  assert.throws(() => lerCena(v, 'quadro-a'), (e) => e.code === 409);
});

test('cria quadro em branco e cópia de outro, sem repetir id', () => {
  const v = vault();
  assert.equal(criarQuadro(v, 'Planejamento 2027', null, '2026-11-29').id, 'quadro-planejamento-2027');
  const b = criarQuadro(v, 'Planejamento 2027', 'quadro-a', '2026-11-29');
  assert.equal(b.id, 'quadro-planejamento-2027-2');
  assert.equal(lerCena(v, b.id).cena.elements.length, 1);
  assert.throws(() => criarQuadro(v, '   ', null, '2026-11-29'), /título/);
});
