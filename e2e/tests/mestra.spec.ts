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
    { ts: ts(30), sessao: uuidDona, conta: 'conta2', titulo: 'Central falsa · Sessão falsa A', frente: a.id, tipo: 'inicio', origem: 'hook' },
    // formato novo: agora, feito (um passa de 120 e guarda o inteiro), precisa com id
    {
      ts: ts(20), sessao: uuidDona, conta: 'conta2', frente: a.id, tipo: 'espera-ok', estado: 'esperando', origem: 'relato',
      agora: 'rascunho falso pronto', feito: ['li o pacote falso', 'x'.repeat(119) + '…'], feitoInteiro: ['', 'x'.repeat(200)],
      precisa: [{ id: 'abc123', texto: 'OK falso para enviar?' }], texto: 'rascunho falso pronto', pede: 'OK falso para enviar?',
    },
    { ts: ts(19), sessao: uuidDona, conta: 'conta2', titulo: 'Central falsa · Sessão falsa A', frente: a.id, tipo: 'parou', texto: 'fala falsa', origem: 'hook' },
    // formato antigo, outra frente
    { ts: ts(10), sessao: 'bbbbbbbb-0000-4000-8000-000000000000', conta: 'principal', frente: b.id, tipo: 'travou', texto: 'travou de mentira', origem: 'relato' },
    { ts: ts(9), sessao: 'bbbbbbbb-0000-4000-8000-000000000000', conta: 'principal', frente: b.id, tipo: 'espera-ok', texto: 'pronto', pede: 'pedido antigo falso', origem: 'relato' },
    // só hook, parou há 2 h: discreta, com a última fala como "agora"
    { ts: ts(120), sessao: 'dddddddd-0000-4000-8000-000000000000', conta: 'principal', titulo: 'Sessão falsa D', frente: b.id, tipo: 'parou', texto: 'fala antiga falsa', origem: 'hook' },
    { ts: ts(60 * 24 * 9), sessao: 'cccccccc-0000-4000-8000-000000000000', frente: b.id, tipo: 'fim', origem: 'hook' }, // fora dos 7 dias
  ]
  mkdirSync(join(TMP, 'estado', 'mestra'), { recursive: true })
  writeFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), ev.map((e) => JSON.stringify(e)).join('\n') + '\n{quebrado\n')
  writeFileSync(
    join(TMP, 'mestra-agentes.json'),
    JSON.stringify({ principal: [{ pid: 1, sessionId: 'bbbbbbbb-0000-4000-8000-000000000000', name: 'Sessão falsa B', status: 'waiting', waitingFor: 'input needed' }], conta2: [] }),
  )
})

test('API: eventos de 7 dias, vivas falsas e painel de uma olhada', async ({ request }) => {
  const r = await request.get('/api/mestra')
  expect(r.ok()).toBeTruthy()
  const j = await r.json()
  expect(j.eventos).toHaveLength(6) // o de 9 dias e a linha quebrada ficam fora
  expect(j.vivas).toHaveLength(1)
  expect(j.mapa.frentes.length).toBe(frentes.length)
  expect(j.painel.esperando.map((p: any) => p.texto)).toEqual(['OK falso para enviar?', 'pedido antigo falso']) // mais antigo primeiro
  const porId = Object.fromEntries(j.painel.sessoes.map((s: any) => [s.sessao.slice(0, 8), s]))
  expect(porId[uuidDona.slice(0, 8)].estado).toBe('esperando')
  expect(porId[uuidDona.slice(0, 8)].feitoHoje).toHaveLength(2)
  expect(porId.dddddddd.discreta).toBe(true)
})

test('API: resolver valida o id', async ({ request }) => {
  expect((await request.post('/api/mestra/resolver', { data: { id: '../x' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/resolver', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ id: 'abc123' }) })
  expect(texto.status()).toBe(403)
})

test('API: abrir valida a entrada e só aceita JSON de origem local', async ({ request }) => {
  expect((await request.post('/api/mestra/abrir', { data: { frente: '../x' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: 'nao-existe-aqui' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: frentes[0].id, sessao: 'zz; rm' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/abrir', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ frente: frentes[0].id }) })
  expect(texto.status()).toBe(403)
})

test('aba Sessões: esperando você no topo, cartões curtos, Mais, abrir simulado e resolver', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/mestra') && r.ok())
  await page.goto('/#/frentes/sessoes')
  await resp
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2 coisas esperam você')
  await expect(page.getByRole('tab', { name: 'Sessões' })).toHaveAttribute('aria-selected', 'true')

  const pedidos = page.getByTestId('espera-ok')
  await expect(pedidos).toHaveCount(2)
  await expect(pedidos.first()).toContainText('OK falso para enviar?')
  await expect(pedidos.nth(1)).toContainText('pedido antigo falso')

  const cartaoA = page.getByTestId('mestra-sessao').filter({ hasText: 'Sessão falsa A' })
  await expect(cartaoA).toHaveCount(1)
  await expect(cartaoA).toContainText('esperando você')
  await expect(cartaoA).toContainText('rascunho falso pronto')
  await expect(cartaoA).toContainText('feito hoje: 2')
  // texto longo só no Mais (fechado)
  expect(await cartaoA.locator('details:has(.ms-mais)').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false)
  await expect(page.getByTestId('mestra-discreta').filter({ hasText: 'Sessão falsa D' })).toHaveCount(1)
  // nenhuma linha à vista passa de 120 caracteres
  const linhas = await page.locator('.ms-agora, .ms-pedido-texto').allInnerTexts()
  for (const l of linhas) expect(l.length).toBeLessThanOrEqual(120)
  await page.screenshot({ path: `${SHOTS}/19-mestra-sessoes.png`, fullPage: true })

  // feito hoje e Mais abrem as linhas; o Mais mostra o texto inteiro
  await cartaoA.locator('.ms-det summary', { hasText: 'feito hoje' }).click()
  await expect(cartaoA).toContainText('li o pacote falso')
  await cartaoA.locator('.ms-det summary', { hasText: 'Mais' }).click()
  await expect(cartaoA.locator('.ms-mais')).toContainText('x'.repeat(200))
  await page.screenshot({ path: `${SHOTS}/20-mestra-sessoes-mais.png`, fullPage: true })

  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/abrir'))
  await pedidos.first().getByRole('button', { name: 'Abrir sessão' }).click()
  const j = await (await post).json()
  expect(j.simulado).toBe(true)
  expect(j.sessao).toBe(uuidDona)
  expect(j.conta).toBe('conta2') // a conta do último evento da sessão
  expect(j.uri).toBe(`vscode://anthropic.claude-code/open?session=${uuidDona}`)
  expect(j.args).toContain('--user-data-dir')
  await expect(page.getByTestId('mestra-aviso')).toContainText('Simulado')

  // "Já resolvi" grava o resolvido e o pedido sai da lista
  await pedidos.first().getByRole('button', { name: 'Já resolvi' }).click()
  await expect(pedidos).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 coisa espera você')
  const inbox = readFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), 'utf8')
  expect(inbox).toContain('"resolve":["abc123"]')

  // o retrato por frente segue no Mais
  await page.locator('.fr-mais > summary').click()
  await expect(page.getByTestId('mestra-frente').first()).toBeVisible()

  // volta para as vagas e de novo para Sessões pelo hash
  await page.getByRole('tab', { name: 'Vagas' }).click()
  await expect(page).toHaveURL(/#\/frentes$/)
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
