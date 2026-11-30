// Desenha quadros da aba Planejamento como cenas do Excalidraw (29/11/2026), a partir de uma descrição
// em JSON que mora no VAULT (privado): o conteúdo do quadro é do Pedro e não entra neste repositório
// (público). Padrão: <vault>/99-MOCS/quadros/partida/quadros-de-partida.json. Formato em docs/quadros-formato.md.
// Cada painel é um grupo (arrastar leva o conteúdo junto). Traço reto (roughness 0), as quatro cores do
// quadro físico (preto fixo, azul trabalho, verde abrir, vermelho prazo). Depois de criado, o quadro é do
// Pedro: este script NUNCA sobrescreve um que já existe (só cria o que falta).
//   node scripts/quadros/gerar-quadros-iniciais.mjs [--vault CAMINHO] [--spec ARQUIVO.json] [--simular]
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { notaDoQuadro, PASTA_QUADROS } from './quadros.mjs';

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const VAULT = resolve(arg('--vault') || process.env.VAULT_PATH || join(import.meta.dirname, '../../../sinapse'));
const SIMULAR = process.argv.includes('--simular');
const SPEC = resolve(arg('--spec') || join(VAULT, '99-MOCS/quadros/partida/quadros-de-partida.json'));

const COR = { preto: '#1b1b1b', azul: '#1d4ed8', verde: '#15803d', vermelho: '#c62828', cinza: '#6b7280' };
const LARG = { 1: 0.6, 2: 0.58 };
let semente = 1;
const id = () => crypto.randomBytes(8).toString('hex');
const base = (x) => ({
  angle: 0, strokeColor: COR.preto, backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, strokeStyle: 'solid',
  roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: semente++, version: 1,
  versionNonce: semente * 7919, isDeleted: false, boundElements: [], updated: 1, link: null, locked: false, ...x,
});

function texto(els, x, y, t, { tam = 20, cor = 'preto', fam = 2, alinhar = 'left', grupo, largura } = {}) {
  const w = largura || Math.ceil(t.length * tam * LARG[fam]) + 6;
  const xx = alinhar === 'right' ? x - w : alinhar === 'center' ? x - w / 2 : x;
  els.push(base({ id: id(), type: 'text', x: xx, y, width: w, height: tam * 1.25, text: t, originalText: t, fontSize: tam,
    fontFamily: fam, textAlign: alinhar, verticalAlign: 'top', containerId: null, lineHeight: 1.25, strokeColor: COR[cor],
    autoResize: true, groupIds: grupo ? [grupo] : [] }));
}
function caixa(els, x, y, w, h, { cor = 'preto', fundo = '#ffffff', esp = 2, tracejado = false, redondo = true, grupo } = {}) {
  els.push(base({ id: id(), type: 'rectangle', x, y, width: w, height: h, strokeColor: COR[cor], backgroundColor: fundo,
    strokeWidth: esp, strokeStyle: tracejado ? 'dashed' : 'solid', roundness: redondo ? { type: 3 } : null, groupIds: grupo ? [grupo] : [] }));
}
function linha(els, x1, y1, x2, y2, { cor = 'preto', esp = 2, tracejado = false, grupo } = {}) {
  els.push(base({ id: id(), type: 'line', x: x1, y: y1, width: Math.abs(x2 - x1), height: Math.abs(y2 - y1),
    points: [[0, 0], [x2 - x1, y2 - y1]], strokeColor: COR[cor], strokeWidth: esp, strokeStyle: tracejado ? 'dashed' : 'solid',
    lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null, groupIds: grupo ? [grupo] : [] }));
}
const marca = (els, x, y, lado, cor, grupo) => caixa(els, x, y, lado, lado, { cor, esp: 2, redondo: false, grupo });

/** Um painel: moldura, título, régua e itens. Itens: [texto, valor?, cor?, corValor?] | {tarefa} | {caixinhas} | {nota} | {sub} | {corte} */
function painel(els, { x, y, w, h, titulo, cor = 'preto', aviso, itens = [], vazio }) {
  const g = id();
  caixa(els, x, y, w, h, { grupo: g });
  texto(els, x + 18, y + 14, titulo, { tam: 28, cor, fam: 1, grupo: g });
  if (aviso) {
    const aw = Math.ceil(aviso.length * 18 * LARG[1]) + 30;
    caixa(els, x + w - aw - 16, y + 14, aw, 36, { cor: 'vermelho', grupo: g });
    texto(els, x + w - aw / 2 - 16, y + 21, aviso, { tam: 18, cor: 'vermelho', fam: 1, alinhar: 'center', grupo: g });
  }
  linha(els, x + 16, y + 60, x + w - 16, y + 60, { cor, esp: 2.5, grupo: g });
  let yy = y + 74;
  for (const it of itens) {
    if (it.corte) { linha(els, x + 16, yy + 6, x + w - 16, yy + 6, { cor: 'vermelho', tracejado: true, grupo: g }); yy += 20; continue; }
    if (it.sub) { texto(els, x + 18, yy, it.sub, { tam: 22, cor: it.cor || 'azul', fam: 1, grupo: g }); yy += 34; continue; }
    if (it.nota) { texto(els, x + 18, yy, it.nota, { tam: 18, cor: it.cor || 'cinza', grupo: g }); yy += 30; continue; }
    if (it.tarefas) {
      const col = it.colunas || 1, cw = (w - 36) / col;
      it.tarefas.forEach((t, i) => {
        const tx = x + 18 + (i % col) * cw, ty = yy + Math.floor(i / col) * 34;
        const cor2 = t.endsWith(' $') ? 'vermelho' : it.cor || 'azul';
        marca(els, tx, ty + 2, 22, cor2, g);
        texto(els, tx + 32, ty, t, { tam: 20, grupo: g });
      });
      yy += Math.ceil(it.tarefas.length / col) * 34 + 6;
      continue;
    }
    if (it.caixinhas) {
      for (let i = 0; i < it.caixinhas; i++) marca(els, x + 18 + i * 36, yy, 24, it.cor || 'preto', g);
      yy += 40;
      continue;
    }
    const [t, valor, c, cv] = it;
    texto(els, x + 18, yy, t, { tam: 22, cor: c || 'preto', grupo: g });
    if (valor) texto(els, x + w - 18, yy, valor, { tam: 22, cor: cv || 'azul', fam: 1, alinhar: 'right', grupo: g });
    yy += 35;
  }
  if (vazio) texto(els, x + w / 2, y + h / 2, vazio, { tam: 24, cor: 'cinza', alinhar: 'center', grupo: g });
}

function topo(els, titulo, sub, norte) {
  texto(els, 40, 34, titulo, { tam: 48, fam: 1 });
  texto(els, 44, 96, sub, { tam: 22, cor: 'cinza' });
  if (norte) {
    caixa(els, 820, 30, 625, 96, { cor: 'vermelho', esp: 3 });
    texto(els, 1132, 48, norte[0], { tam: 28, cor: 'vermelho', fam: 1, alinhar: 'center' });
    texto(els, 1132, 88, norte[1], { tam: 20, alinhar: 'center' });
  }
}

function faixa(els, y, celulas) {
  const x0 = 40, w = 1405, h = 185, cw = w / celulas.length;
  const g = id();
  celulas.forEach(([rot, itens, cor], i) => {
    if (cor === 'vermelho') caixa(els, x0 + i * cw, y, cw, h, { cor: 'vermelho', fundo: '#fdecec', esp: 0.5, redondo: false, grupo: g });
  });
  caixa(els, x0, y, w, h, { esp: 2.5, fundo: 'transparent', grupo: g });
  celulas.forEach(([rot, itens, cor], i) => {
    const x = x0 + i * cw;
    if (i) linha(els, x, y, x, y + h, { grupo: g });
    texto(els, x + 18, y + 14, rot, { tam: 28, cor: cor === 'vermelho' ? 'vermelho' : 'azul', fam: 1, grupo: g });
    itens.forEach((t, j) => texto(els, x + 18, y + 62 + j * 34, t, { tam: 21, cor: cor === 'vermelho' || cor === 'verde' ? cor : 'preto', grupo: g }));
  });
}

/** Monta a cena de um quadro descrito no JSON: { topo, paineis[], faixa? }. */
function desenhar(q) {
  const els = [];
  topo(els, q.topo.titulo, q.topo.sub || '', q.topo.norte || null);
  for (const p of q.paineis || []) painel(els, p);
  if (q.faixa) faixa(els, q.faixa.y ?? 820, q.faixa.celulas);
  return els;
}

if (!existsSync(SPEC)) {
  console.error(`descrição dos quadros não encontrada: ${SPEC}`);
  process.exit(1);
}
const QUADROS = JSON.parse(readFileSync(SPEC, 'utf8')).quadros || [];
const pasta = join(VAULT, PASTA_QUADROS);
if (!SIMULAR) mkdirSync(pasta, { recursive: true });
for (const q of QUADROS) {
  const md = join(pasta, q.id + '.md'), ex = join(pasta, q.id + '.excalidraw');
  if (existsSync(md) || existsSync(ex)) { console.log(`já existe, não toco: ${q.id}`); continue; }
  const elements = desenhar(q);
  const cena = { type: 'excalidraw', version: 2, source: 'sinapse-app/gerar-quadros-iniciais', elements, appState: { viewBackgroundColor: '#fbfbf8', gridSize: null }, files: {} };
  console.log(`${SIMULAR ? '(simulado) ' : ''}${q.id}: ${elements.length} elementos`);
  if (SIMULAR) continue;
  writeFileSync(md, notaDoQuadro({ titulo: q.titulo, hoje: q.criado, status: q.status, periodo: q.periodo, ideia: q.ideia }), 'utf8');
  writeFileSync(ex, JSON.stringify(cena, null, 1), 'utf8');
}
