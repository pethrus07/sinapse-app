import { test, expect } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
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
    // aberta e trabalhando (busy) desde 40 min atrás: coluna Andando, bloco até o agora na Linha do dia
    { ts: ts(40), sessao: 'eeeeeeee-0000-4000-8000-000000000000', conta: 'principal', titulo: 'Sessão falsa E', frente: b.id, tipo: 'inicio', origem: 'hook' },
  ]
  mkdirSync(join(TMP, 'estado', 'mestra'), { recursive: true })
  writeFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), ev.map((e) => JSON.stringify(e)).join('\n') + '\n{quebrado\n')
  writeFileSync(
    join(TMP, 'mestra-agentes.json'),
    JSON.stringify({ principal: [{ pid: 1, sessionId: 'bbbbbbbb-0000-4000-8000-000000000000', name: 'Sessão falsa B', status: 'waiting', waitingFor: 'input needed' }, { pid: 2, sessionId: 'eeeeeeee-0000-4000-8000-000000000000', name: 'Sessão falsa E', status: 'busy' }], conta2: [] }),
  )
})

test('API: eventos de 7 dias, vivas falsas e painel de uma olhada', async ({ request }) => {
  const r = await request.get('/api/mestra')
  expect(r.ok()).toBeTruthy()
  const j = await r.json()
  expect(j.eventos).toHaveLength(7) // o de 9 dias e a linha quebrada ficam fora
  expect(j.vivas).toHaveLength(2)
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

test('API: responder valida id, pedido aberto, resposta e só aceita JSON de origem local', async ({ request }) => {
  expect((await request.post('/api/mestra/responder', { data: { id: '../x', resposta: 'Sim' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/responder', { data: { id: 'zzz999', resposta: 'Sim' } })).status()).toBe(404) // id que não está aberto
  expect((await request.post('/api/mestra/responder', { data: { id: 'abc123', resposta: '   ' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/responder', { data: { id: 'abc123', resposta: 'x'.repeat(501) } })).status()).toBe(400)
  expect((await request.post('/api/mestra/responder', { data: { id: 'abc123' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/responder', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ id: 'abc123', resposta: 'Sim' }) })
  expect(texto.status()).toBe(403)
  const r = await request.get('/api/mestra')
  expect((await r.json()).painel.esperando.every((p: any) => !p.resposta)).toBe(true) // nada gravado
})

test('API: abrir valida a entrada e só aceita JSON de origem local', async ({ request }) => {
  expect((await request.post('/api/mestra/abrir', { data: { frente: '../x' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: 'nao-existe-aqui' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: frentes[0].id, sessao: 'zz; rm' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/abrir', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ frente: frentes[0].id }) })
  expect(texto.status()).toBe(403)
})


test('Quadro (padrão): três colunas, blocos curtos, gaveta com pedidos, abrir simulado e resolver', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/mestra') && r.ok())
  await page.goto('/#/frentes/sessoes')
  await resp
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2 coisas esperam você')
  await expect(page.getByRole('tab', { name: 'Sessões' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Quadro' })).toHaveAttribute('aria-selected', 'true')

  const colEsp = page.getByTestId('mv-coluna-esperando')
  const colAnd = page.getByTestId('mv-coluna-andando')
  const colPar = page.getByTestId('mv-coluna-parado')
  await expect(colEsp.getByTestId('mv-bloco')).toHaveCount(2)
  await expect(colAnd.getByTestId('mv-bloco')).toHaveCount(1)
  await expect(colAnd).toContainText('Sessão falsa E')
  await expect(colPar.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa D' })).toHaveCount(1)
  // o bloco mostra só frente, nome e o número de pedidos: nada do texto do pedido nem do "agora"
  const blocoA = colEsp.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa A' })
  await expect(blocoA.locator('.mv-numero')).toHaveText('1')
  await expect(page.getByTestId('mv-quadro')).not.toContainText('OK falso para enviar?')
  await expect(page.getByTestId('mv-quadro')).not.toContainText('rascunho falso pronto')
  // blocos da mesma frente têm a mesma cor; frentes diferentes, cores diferentes
  const corDe = (l: any) => l.evaluate((el: HTMLElement) => el.style.getPropertyValue('--mv-frente'))
  const corA = await corDe(blocoA)
  const corB = await corDe(colEsp.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa B' }))
  const corE = await corDe(colAnd.getByTestId('mv-bloco').first())
  expect(corA).not.toBe(corB)
  expect(corB).toBe(corE)
  await page.screenshot({ path: `${SHOTS}/19-mestra-quadro.png`, fullPage: true })

  // gaveta: pedidos com as ações e o "agora" de uma linha
  await blocoA.click()
  const gaveta = page.getByTestId('mestra-gaveta')
  await expect(gaveta).toBeVisible()
  await expect(gaveta.getByTestId('espera-ok')).toHaveCount(1)
  await expect(gaveta.getByTestId('espera-ok')).toContainText('OK falso para enviar?')
  await expect(gaveta.getByTestId('mv-agora-linha')).toHaveText('rascunho falso pronto')
  await page.screenshot({ path: `${SHOTS}/20-mestra-gaveta.png` })

  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/abrir'))
  await gaveta.getByTestId('espera-ok').getByRole('button', { name: 'Abrir sessão' }).click()
  const j = await (await post).json()
  expect(j.simulado).toBe(true)
  expect(j.sessao).toBe(uuidDona)
  expect(j.conta).toBe('conta2') // a conta do último evento da sessão
  expect(j.uri).toBe(`vscode://anthropic.claude-code/open?session=${uuidDona}`)
  expect(j.args).toContain('--user-data-dir')
  await expect(page.getByTestId('mestra-aviso')).toContainText('Simulado')

  // "Já resolvi" grava o resolvido; o pedido sai e a sessão deixa a coluna "Esperando você"
  await gaveta.getByRole('button', { name: 'Já resolvi' }).click()
  await expect(gaveta.getByTestId('espera-ok')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 coisa espera você')
  const inbox = readFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), 'utf8')
  expect(inbox).toContain('"resolve":["abc123"]')
  await page.keyboard.press('Escape')
  await expect(gaveta).toHaveCount(0)
  await expect(colEsp.getByTestId('mv-bloco')).toHaveCount(1)

  // o retrato por frente segue no Mais
  await page.locator('.fr-mais > summary').click()
  await expect(page.getByTestId('mestra-frente').first()).toBeVisible()

  // volta para as vagas e de novo para Sessões pelo hash
  await page.getByRole('tab', { name: 'Vagas' }).click()
  await expect(page).toHaveURL(/#\/frentes$/)
  await page.getByRole('tab', { name: 'Sessões' }).click()
  await expect(page.getByTestId('mv-quadro')).toBeVisible()
  expect(erros).toEqual([])
})

test('Responder pela gaveta: Sim, texto com Enter, estado "respondido" e a CLI da mestra', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  const arq = join(TMP, 'estado', 'mestra', 'respostas.jsonl')
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [join(process.cwd(), '..', 'scripts', 'mestra', 'respostas.mjs'), ...args], {
      env: { ...process.env, SINAPSE_ESTADO: join(TMP, 'estado') },
      encoding: 'utf8',
    })
  await page.goto('/#/frentes/sessoes')
  await page.getByTestId('mv-coluna-esperando').getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa B' }).click()
  const gaveta = page.getByTestId('mestra-gaveta')
  const pedido = gaveta.getByTestId('espera-ok')
  await expect(pedido).toHaveCount(1)
  await expect(pedido).toContainText('pedido antigo falso')
  for (const r of ['Sim', 'Não', 'manda', 'espera', 'depois da call']) await expect(pedido.getByRole('button', { name: r, exact: true })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/26-mestra-responder.png` })

  // um toque no Sim: grava a linha e o pedido fica "respondido · aguardando a sessão" (não some)
  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/responder'))
  await pedido.getByRole('button', { name: 'Sim', exact: true }).click()
  expect((await post).status()).toBe(200)
  await expect(pedido).toHaveAttribute('data-respondido', 'sim')
  await expect(pedido.getByTestId('mv-resposta')).toContainText('respondido · aguardando a sessão')
  await expect(pedido.getByTestId('mv-resposta')).toContainText('Sim')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 coisa espera você')
  let linhas = readFileSync(arq, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  expect(linhas).toHaveLength(1)
  const id = linhas[0].pedido_id
  expect(linhas[0]).toMatchObject({ sessao: 'bbbbbbbb-0000-4000-8000-000000000000', sessao_nome: 'Sessão falsa B', frente: frentes.filter((f) => f.dona)[1].id, pergunta: 'pedido antigo falso', resposta: 'Sim', entregue: false })

  // corrigir com texto livre e Enter
  await pedido.getByRole('button', { name: 'Corrigir' }).click()
  await pedido.getByLabel('Sua resposta').fill('faz só a parte falsa e me mostra')
  await pedido.getByLabel('Sua resposta').press('Enter')
  await expect(pedido.getByTestId('mv-resposta')).toContainText('faz só a parte falsa e me mostra')
  linhas = readFileSync(arq, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  expect(linhas.map((l) => l.resposta)).toEqual(['Sim', 'faz só a parte falsa e me mostra'])
  await page.screenshot({ path: `${SHOTS}/27-mestra-respondido.png` })

  // a mestra lê as pendentes e marca entregue; o pedido segue até a sessão fechar com --resolvido
  expect(JSON.parse(cli('--pendentes')).map((r: any) => r.pedido_id)).toEqual([id, id])
  expect(cli('--entregue', id)).toContain('entregue: 2 respostas')
  expect(JSON.parse(cli('--pendentes'))).toEqual([])
  await page.reload()
  await page.getByTestId('mv-coluna-esperando').getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa B' }).click()
  await expect(gaveta.getByTestId('mv-resposta')).toContainText('respondido · entregue à sessão')
  expect(erros).toEqual([])
})

test('Mapa: você no centro, frentes em volta com cor de estado, apagadas, posição estável e gaveta', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/frentes/sessoes')
  await page.getByRole('tab', { name: 'Mapa' }).click()
  await expect(page).toHaveURL(/#\/frentes\/sessoes\/mapa$/)
  const nos = page.getByTestId('mv-no')
  await expect(nos.first()).toBeVisible()
  const reais = frentes.filter((f) => f.id !== 'sem-frente').length
  expect(await nos.count()).toBeGreaterThanOrEqual(reais)
  await expect(page.getByTestId('mv-centro')).toContainText(/^[12]/) // 1 depois do "Já resolvi" do Quadro
  const [, b] = frentes.filter((f) => f.dona)
  const noB = page.locator(`[data-testid="mv-no"][aria-label^="${b.nome}:"]`)
  await expect(noB).toHaveAttribute('data-estado', 'esperando')
  await expect(page.locator('[data-estado="apagada"]').first()).toBeVisible()
  // nenhum rótulo sai da caixa nem encosta em outro
  const caixas = await page.locator('.mv-no-rot').evaluateAll((els) => els.map((e) => (e as SVGGraphicsElement).getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })))
  const svg = await page.locator('.mv-mapa svg').boundingBox()
  for (const r of caixas) {
    expect(r.x).toBeGreaterThanOrEqual(svg!.x - 0.5)
    expect(r.x + r.w).toBeLessThanOrEqual(svg!.x + svg!.width + 0.5)
  }
  for (let i = 0; i < caixas.length; i++)
    for (let k = i + 1; k < caixas.length; k++) {
      const a = caixas[i], c = caixas[k]
      const cruza = a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h
      expect(cruza, `rótulos ${i} e ${k} se sobrepõem`).toBe(false)
    }
  // posição estável: depois de atualizar (foco na janela), os nós ficam no mesmo lugar
  const antes = await page.locator('.mv-no-circ').evaluateAll((els) => els.map((e) => `${e.getAttribute('cx')},${e.getAttribute('cy')}`))
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/mestra') && r.ok())
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await resp
  await page.waitForTimeout(200)
  const depois = await page.locator('.mv-no-circ').evaluateAll((els) => els.map((e) => `${e.getAttribute('cx')},${e.getAttribute('cy')}`))
  expect(depois).toEqual(antes)
  await page.screenshot({ path: `${SHOTS}/21-mestra-mapa.png`, fullPage: true })

  await noB.click()
  const gaveta = page.getByTestId('mestra-gaveta')
  await expect(gaveta).toBeVisible()
  await expect(gaveta.getByTestId('espera-ok')).toContainText('pedido antigo falso')
  await expect(gaveta.locator('.mv-agora-item')).toHaveCount(3) // B, D e E são da mesma frente
  await page.screenshot({ path: `${SHOTS}/22-mestra-mapa-gaveta.png` })
  await gaveta.getByRole('button', { name: 'Fechar' }).click()
  await expect(gaveta).toHaveCount(0)
  expect(erros).toEqual([])
})

test('Linha do dia: uma faixa por sessão, blocos, losango da espera e a marca do agora', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/frentes/sessoes/linha')
  await expect(page.getByRole('tab', { name: 'Linha do dia' })).toHaveAttribute('aria-selected', 'true')
  const faixas = page.getByTestId('mv-faixa')
  await expect(faixas.first()).toBeVisible()
  const n = await faixas.count()
  expect(n).toBeGreaterThanOrEqual(3)
  await expect(page.getByTestId('mv-agora')).toHaveCount(1)
  await expect(page.getByTestId('mv-losango').first()).toBeVisible()
  // a sessão E está andando: tem bloco que chega até a marca do agora
  const faixaE = faixas.filter({ has: page.locator('title', { hasText: 'Sessão falsa E' }) })
  await expect(faixaE.locator('rect[rx="4"]')).toHaveCount(1)
  const bloco = await faixaE.locator('rect[rx="4"]').boundingBox()
  const agora = await page.getByTestId('mv-agora').locator('line').boundingBox()
  expect(Math.abs(bloco!.x + bloco!.width - agora!.x)).toBeLessThan(4)
  await page.screenshot({ path: `${SHOTS}/23-mestra-linha.png`, fullPage: true })
  await faixaE.click()
  await expect(page.getByTestId('mestra-gaveta')).toContainText('Sessão falsa E')
  expect(erros).toEqual([])
})

for (const vista of ['quadro', 'mapa', 'linha'] as const) {
  test(`celular: ${vista} cabe sem rolar de lado`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/#/frentes/sessoes' + (vista === 'quadro' ? '' : '/' + vista))
    const alvo = vista === 'quadro' ? 'mv-quadro' : vista === 'mapa' ? 'mv-mapa' : 'mv-linha'
    await expect(page.getByTestId(alvo)).toBeVisible()
    await expect(page.locator(`[data-testid="${alvo}"] svg, [data-testid="${alvo}"] .mv-bloco`).first()).toBeVisible()
    const largura = await page.locator('.pad-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(largura).toBeLessThanOrEqual(1)
    if (vista === 'quadro') {
      // colunas empilhadas
      const [a, b] = await Promise.all(['esperando', 'andando'].map((c) => page.getByTestId(`mv-coluna-${c}`).boundingBox()))
      expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1)
    }
    if (vista === 'mapa') {
      const svg = await page.locator('.mv-mapa svg').boundingBox()
      for (const r of await page.locator('.mv-no-rot').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
        expect(r.x).toBeGreaterThanOrEqual(svg!.x - 0.5)
        expect(r.x + r.width).toBeLessThanOrEqual(svg!.x + svg!.width + 0.5)
      }
    }
    await page.screenshot({ path: `${SHOTS}/24-mestra-celular-${vista}.png`, fullPage: true })
    if (vista === 'quadro') {
      await page.getByTestId('mv-bloco').first().click()
      await expect(page.getByTestId('mestra-gaveta')).toBeVisible()
      const g = await page.getByTestId('mestra-gaveta').boundingBox()
      expect(g!.width).toBeLessThanOrEqual(390)
      await page.screenshot({ path: `${SHOTS}/25-mestra-celular-gaveta.png` })
    }
  })
}
