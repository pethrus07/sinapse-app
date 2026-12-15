import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Aba Sessões de #/frentes (sessão mestra). Roda na CÓPIA do vault (playwright.config.ts): o mapa é o
// MESTRA.md da cópia, os eventos são FALSOS e moram em SINAPSE_ESTADO (pasta temporária), as sessões
// vivas vêm de um arquivo falso (SINAPSE_MESTRA_AGENTES: `claude agents` nunca roda) e o abrir só
// simula (SINAPSE_MESTRA_SIMULAR=1: o VS Code nunca é chamado).

const TMP = process.env.SINAPSE_E2E_TMP!
const VAULT = process.env.SINAPSE_E2E_VAULT!
const SHOTS = 'shots'
mkdirSync(SHOTS, { recursive: true })

type Frente = { id: string; nome: string; dona?: string }
let frentes: Frente[] = []
let uuidDona = ''

test.beforeAll(() => {
  const md = readFileSync(join(VAULT, '99-MOCS', 'MESTRA.md'), 'utf8')
  const bloco = /```mestra\s*\r?\n([\s\S]*?)```/.exec(md)
  expect(bloco, 'MESTRA.md da cópia tem o bloco ```mestra').toBeTruthy()
  frentes = JSON.parse(bloco![1]).frentes
  const comDona = frentes.filter((f) => f.dona)
  expect(comDona.length).toBeGreaterThan(1)
  const [a, b] = comDona

  // pool falso: só a dona da primeira frente existe
  uuidDona = `${a.dona}-0000-4000-8000-000000000000`
  mkdirSync(join(TMP, 'pool'), { recursive: true })
  writeFileSync(join(TMP, 'pool', uuidDona + '.jsonl'), '')

  const agora = Date.now()
  const ts = (min: number) => new Date(agora - min * 60000).toISOString()
  const ev = [
    { ts: ts(30), sessao: uuidDona, conta: 'conta2', titulo: 'Sessão falsa A', frente: a.id, tipo: 'inicio', origem: 'hook' },
    { ts: ts(20), sessao: uuidDona, conta: 'conta2', frente: a.id, tipo: 'espera-ok', texto: 'rascunho falso pronto', pede: 'OK falso para enviar', origem: 'relato' },
    { ts: ts(19), sessao: uuidDona, conta: 'conta2', titulo: 'Sessão falsa A', frente: a.id, tipo: 'parou', texto: 'fala falsa', origem: 'hook' },
    { ts: ts(10), sessao: 'bbbbbbbb-0000-4000-8000-000000000000', conta: 'principal', frente: b.id, tipo: 'travou', texto: 'travou de mentira', origem: 'relato' },
    { ts: ts(60 * 24 * 9), sessao: 'cccccccc-0000-4000-8000-000000000000', frente: b.id, tipo: 'fim', origem: 'hook' }, // fora dos 7 dias
  ]
  mkdirSync(join(TMP, 'estado', 'mestra'), { recursive: true })
  writeFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), ev.map((e) => JSON.stringify(e)).join('\n') + '\n{quebrado\n')
  writeFileSync(
    join(TMP, 'mestra-agentes.json'),
    JSON.stringify({ principal: [{ pid: 1, sessionId: 'bbbbbbbb-0000-4000-8000-000000000000', name: 'Sessão falsa B', status: 'waiting', waitingFor: 'input needed' }], conta2: [] }),
  )
})

test('API: eventos de 7 dias, vivas falsas e retrato por frente', async ({ request }) => {
  const r = await request.get('/api/mestra')
  expect(r.ok()).toBeTruthy()
  const j = await r.json()
  expect(j.eventos).toHaveLength(4) // o de 9 dias e a linha quebrada ficam fora
  expect(j.vivas).toHaveLength(1)
  expect(j.frentes[0].esperaOk).toHaveLength(1) // quem espera o Pedro vem primeiro
  expect(j.mapa.frentes.length).toBe(frentes.length)
})

test('API: abrir valida a entrada e só aceita JSON de origem local', async ({ request }) => {
  expect((await request.post('/api/mestra/abrir', { data: { frente: '../x' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: 'nao-existe-aqui' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: frentes[0].id, sessao: 'zz; rm' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/abrir', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ frente: frentes[0].id }) })
  expect(texto.status()).toBe(403)
})

test('aba Sessões: espera-OK em destaque, travou, Mais e abrir simulado', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/mestra') && r.ok())
  await page.goto('/#/frentes/sessoes')
  await resp
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 sessão espera seu OK')
  await expect(page.getByRole('tab', { name: 'Sessões' })).toHaveAttribute('aria-selected', 'true')

  const card = page.getByTestId('espera-ok')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('OK falso para enviar')
  await expect(card).toContainText('Sessão falsa A')
  await expect(page.getByTestId('mestra-frente').filter({ hasText: 'travou de mentira' })).toHaveCount(1)
  await expect(page.locator('.fr-mais summary')).toContainText('sem movimento')
  await page.screenshot({ path: `${SHOTS}/19-mestra-sessoes.png`, fullPage: true })

  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/abrir'))
  await card.getByRole('button', { name: 'Abrir no VS Code' }).click()
  const j = await (await post).json()
  expect(j.simulado).toBe(true)
  expect(j.sessao).toBe(uuidDona)
  expect(j.conta).toBe('conta2') // a conta do último evento da sessão
  expect(j.uri).toBe(`vscode://anthropic.claude-code/open?session=${uuidDona}`)
  expect(j.args).toContain('--user-data-dir')
  await expect(page.getByTestId('mestra-aviso')).toContainText('Simulado')

  // a sessão da frente com movimento abre por "Mais · N sessões"
  const linha = page.getByTestId('mestra-frente').filter({ hasText: 'travou de mentira' })
  await linha.locator('.ms-sessoes summary').click()
  await expect(linha.locator('.ms-sessao')).toContainText('Sessão falsa B')
  await page.screenshot({ path: `${SHOTS}/20-mestra-sessoes-mais.png`, fullPage: true })

  // volta para as vagas e de novo para Sessões pelo hash
  await page.getByRole('tab', { name: 'Vagas' }).click()
  await expect(page).toHaveURL(/#\/frentes$/)
  await expect(page.getByRole('tab', { name: 'Vagas' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Sessões' }).click()
  await expect(page.getByTestId('espera-ok')).toHaveCount(1)
  expect(erros).toEqual([])
})

test('celular: a aba cabe sem rolar de lado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/frentes/sessoes')
  await expect(page.getByTestId('espera-ok')).toHaveCount(1)
  const largura = await page.locator('.pad-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(largura).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `${SHOTS}/21-mestra-celular.png`, fullPage: true })
})
