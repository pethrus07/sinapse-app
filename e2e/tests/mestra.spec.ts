import { test, expect } from '@playwright/test'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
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
let idPedidoB = '' // o pedido da sessão B que o teste de responder responde (e o último teste fecha)
const SESS = (l: string) => `${l.repeat(8)}-0000-4000-8000-000000000000`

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
    // F: o Pedro respondeu há 45 min e a sessão não fechou -> volta a "Esperando você" (resposta não executada)
    {
      ts: ts(50), sessao: SESS('f'), conta: 'principal', titulo: 'Sessão falsa F', frente: a.id, tipo: 'espera-ok', estado: 'esperando', origem: 'relato',
      agora: 'esperando o falso', precisa: [{ id: 'ven111', texto: 'pedido vencido falso' }],
    },
    // G: respondido há 30 min e fechado com --resolvido há 6 min -> "feito hoje" com a resposta
    {
      ts: ts(35), sessao: SESS('9'), conta: 'principal', titulo: 'Sessão falsa G', frente: b.id, tipo: 'espera-ok', estado: 'esperando', origem: 'relato',
      agora: 'seguindo o falso', precisa: [{ id: 'fei222', texto: 'pedido feito falso' }],
    },
    { ts: ts(6), sessao: '', conta: '', frente: '', tipo: 'resolvido', resolve: ['fei222'], origem: 'relato' },
  ]
  const respostas = [
    { ts: ts(45), pedido_id: 'ven111', sessao: SESS('f'), sessao_nome: 'Sessão falsa F', conta: 'principal', frente: a.id, pergunta: 'pedido vencido falso', resposta: 'manda o falso', entregue: true, entregue_ts: ts(44) },
    { ts: ts(30), pedido_id: 'fei222', sessao: SESS('9'), sessao_nome: 'Sessão falsa G', conta: 'principal', frente: b.id, pergunta: 'pedido feito falso', resposta: 'Sim, falso', entregue: true, entregue_ts: ts(29) },
  ]
  mkdirSync(join(TMP, 'estado', 'mestra'), { recursive: true })
  writeFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), ev.map((e) => JSON.stringify(e)).join('\n') + '\n{quebrado\n')
  writeFileSync(join(TMP, 'estado', 'mestra', 'respostas.jsonl'), respostas.map((r) => JSON.stringify(r)).join('\n') + '\n')
  writeFileSync(
    join(TMP, 'mestra-agentes.json'),
    JSON.stringify({ principal: [{ pid: 1, sessionId: 'bbbbbbbb-0000-4000-8000-000000000000', name: 'Sessão falsa B', status: 'waiting', waitingFor: 'input needed' }, { pid: 2, sessionId: 'eeeeeeee-0000-4000-8000-000000000000', name: 'Sessão falsa E', status: 'busy' }], conta2: [] }),
  )
})

test('API: eventos de 7 dias, vivas falsas e painel de uma olhada', async ({ request }) => {
  const r = await request.get('/api/mestra')
  expect(r.ok()).toBeTruthy()
  const j = await r.json()
  expect(j.eventos).toHaveLength(10) // o de 9 dias e a linha quebrada ficam fora
  expect(j.vivas).toHaveLength(2)
  expect(j.mapa.frentes.length).toBe(frentes.length)
  // mais antigo primeiro; o respondido há 45 min sem fechar volta a esperar, com a resposta
  expect(j.painel.esperando.map((p: any) => [p.texto, p.situacao])).toEqual([['pedido vencido falso', 'vencido'], ['OK falso para enviar?', 'aberto'], ['pedido antigo falso', 'aberto']])
  expect(j.painel.esperando[0].resposta).toMatchObject({ texto: 'manda o falso', entregue: true })
  expect(j.painel.respondidos).toEqual([])
  const porId = Object.fromEntries(j.painel.sessoes.map((s: any) => [s.sessao.slice(0, 8), s]))
  expect(porId[uuidDona.slice(0, 8)].estado).toBe('esperando')
  expect(porId[uuidDona.slice(0, 8)].feitoHoje).toHaveLength(2)
  expect(porId.dddddddd.discreta).toBe(true)
  expect(porId.dddddddd.estado).toBe('concluida') // parada há 2 h sem pedido: terminou o que tinha
  expect(porId.ffffffff).toMatchObject({ estado: 'esperando', selo: 'nao-executada' })
  expect(porId['99999999'].estado).toBe('concluida') // respondido e fechado, parada há mais de 30 min
  expect(porId['99999999'].feitoHoje).toEqual([expect.objectContaining({ texto: 'pedido feito falso', resposta: 'Sim, falso' })])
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
  expect((await r.json()).painel.esperando.filter((p: any) => p.situacao !== 'vencido').every((p: any) => !p.resposta)).toBe(true) // nada gravado
})

test('API: abrir valida a entrada e só aceita JSON de origem local', async ({ request }) => {
  expect((await request.post('/api/mestra/abrir', { data: { frente: '../x' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: 'nao-existe-aqui' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/abrir', { data: { frente: frentes[0].id, sessao: 'zz; rm' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/abrir', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ frente: frentes[0].id }) })
  expect(texto.status()).toBe(403)
})


test('Quadro (padrão): cinco colunas (Concluído hoje recolhida), blocos curtos, gaveta com pedidos, abrir simulado e resolver', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/mestra') && r.ok())
  await page.goto('/#/frentes/sessoes')
  await resp
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3 pedidos esperam você')
  await expect(page.getByRole('tab', { name: 'Sessões' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Quadro' })).toHaveAttribute('aria-selected', 'true')

  const colEsp = page.getByTestId('mv-coluna-esperando')
  const colAnd = page.getByTestId('mv-coluna-andando')
  const colPar = page.getByTestId('mv-coluna-parado')
  const colCon = page.getByTestId('mv-coluna-concluido')
  // as colunas na ordem do kanban
  expect(await page.locator('[data-testid^="mv-coluna-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))).toEqual(
    ['esperando', 'andando', 'aguardando', 'parado', 'concluido'].map((c) => 'mv-coluna-' + c),
  )
  await expect(colEsp.locator('.mv-col-titulo')).toContainText('Sua ação')
  await expect(colEsp.getByTestId('mv-bloco')).toHaveCount(3)
  await expect(colAnd.getByTestId('mv-bloco')).toHaveCount(1)
  await expect(colAnd).toContainText('Sessão falsa E')
  // D parou há 2 h sem pedido e G fechou o pedido: terminaram, saem de Parado para Concluído hoje (recolhida por padrão)
  await expect(colPar.getByTestId('mv-bloco')).toHaveCount(0)
  await expect(colCon).toHaveAttribute('data-aberta', 'nao')
  await expect(colCon.getByTestId('mv-concluido')).toHaveCount(0)
  await expect(colCon.getByTestId('mv-concluido-alternar')).toHaveText(/^Concluído hoje · \d+$/)
  await expect(page.locator('.mv-head .fr-leitura')).toHaveText(/^em \d+ frentes? · 1 andando · \d+ concluídos hoje$/)
  // resposta não executada em 30 min: volta para Esperando, por último, com selo e âmbar mais fraco
  const blocoF = colEsp.getByTestId('mv-bloco').last()
  await expect(blocoF).toContainText('Sessão falsa F')
  await expect(blocoF).toHaveAttribute('data-selo', 'nao-executada')
  await expect(blocoF.getByTestId('mv-selo')).toHaveText('sua resposta ainda não foi executada')
  expect(await blocoF.locator('.mv-numero').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(168, 136, 92)')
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
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('2 pedidos esperam você')
  const inbox = readFileSync(join(TMP, 'estado', 'mestra', 'eventos.jsonl'), 'utf8')
  expect(inbox).toContain('"resolve":["abc123"]')
  await page.keyboard.press('Escape')
  await expect(gaveta).toHaveCount(0)
  await expect(colEsp.getByTestId('mv-bloco')).toHaveCount(2)

  // gaveta da F: a resposta vencida, quando, entregue e há quanto tempo
  await blocoF.click()
  const pedF = gaveta.getByTestId('espera-ok')
  await expect(pedF).toHaveAttribute('data-situacao', 'vencido')
  await expect(pedF.getByTestId('mv-resposta')).toContainText('sua resposta ainda não foi executada')
  await expect(pedF.getByTestId('mv-resposta')).toContainText('manda o falso')
  await expect(pedF.getByTestId('mv-resposta-meta')).toHaveText(/^respondido às \d\d:\d\d · há 4\d min · entregue à sessão às \d\d:\d\d$/)
  await page.screenshot({ path: `${SHOTS}/28-mestra-vencido.png` })
  await page.keyboard.press('Escape')

  // Concluído hoje abre com um clique (a escolha fica no localStorage e volta depois de recarregar)
  await colCon.getByTestId('mv-concluido-alternar').click()
  await expect(colCon).toHaveAttribute('data-aberta', 'sim')
  expect(await page.evaluate(() => localStorage.getItem('sinapse.mestra.concluidoAberto'))).toBe('1')
  await expect(colCon.getByTestId('mv-concluido').filter({ hasText: 'fala antiga falsa' })).toHaveCount(1) // D: sessão concluída sem item
  await expect(colCon.getByTestId('mv-concluido').filter({ hasText: 'li o pacote falso' })).toHaveCount(1)
  await page.reload()
  await expect(colCon).toHaveAttribute('data-aberta', 'sim')
  await page.screenshot({ path: `${SHOTS}/47-mestra-quadro-concluido-aberto.png`, fullPage: true })

  // gaveta da G (pelo item dela no Concluído hoje): o pedido fechado entra no "feito hoje" com a hora e a resposta dada
  const itemG = colCon.getByTestId('mv-concluido').filter({ hasText: 'pedido feito falso' })
  await expect(itemG).toContainText('você: Sim, falso')
  await itemG.click()
  await expect(gaveta.getByTestId('espera-ok')).toHaveCount(0)
  const feito = gaveta.getByTestId('mv-feito')
  await expect(feito).toHaveCount(1)
  await expect(feito).toContainText('pedido feito falso')
  await expect(feito).toContainText(/^\d\d:\d\d/)
  await expect(feito).toContainText('você respondeu "Sim, falso" às')
  await page.screenshot({ path: `${SHOTS}/29-mestra-feito-hoje.png` })
  await page.keyboard.press('Escape')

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

  // um toque no Sim: grava a linha; o pedido não some da gaveta, mas deixa de esperar você e o bloco
  // muda na hora de "Esperando você" para "Andando", com o selo "fazendo o que você pediu"
  const blocoB = (col: string) => page.getByTestId(`mv-coluna-${col}`).getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa B' })
  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/responder'))
  await pedido.getByRole('button', { name: 'Sim', exact: true }).click()
  expect((await post).status()).toBe(200)
  await expect(pedido).toHaveAttribute('data-respondido', 'sim')
  await expect(pedido).toHaveAttribute('data-situacao', 'respondido')
  await expect(gaveta.getByRole('region', { name: 'Fazendo o que você pediu' }).getByTestId('espera-ok')).toHaveCount(1)
  await expect(pedido.getByTestId('mv-resposta')).toContainText('fazendo o que você pediu')
  await expect(pedido.getByTestId('mv-resposta')).toContainText('Sim')
  await expect(pedido.getByTestId('mv-resposta-meta')).toHaveText(/^respondido às \d\d:\d\d · agora · ainda não entregue à sessão$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 pedido espera você') // só a F (vencida)
  await expect(blocoB('esperando')).toHaveCount(0)
  await expect(blocoB('andando')).toHaveCount(1)
  await expect(blocoB('andando')).toHaveAttribute('data-selo', 'fazendo')
  await expect(blocoB('andando').getByTestId('mv-selo')).toHaveText('fazendo o que você pediu')
  await page.screenshot({ path: `${SHOTS}/27-mestra-respondido.png` })
  await page.keyboard.press('Escape')
  await page.screenshot({ path: `${SHOTS}/30-mestra-quadro-respondido.png`, fullPage: true })
  await blocoB('andando').click()
  let linhas = readFileSync(arq, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.sessao === SESS('b'))
  expect(linhas).toHaveLength(1)
  const id = linhas[0].pedido_id
  idPedidoB = id
  expect(linhas[0]).toMatchObject({ sessao: 'bbbbbbbb-0000-4000-8000-000000000000', sessao_nome: 'Sessão falsa B', frente: frentes.filter((f) => f.dona)[1].id, pergunta: 'pedido antigo falso', resposta: 'Sim', entregue: false })

  // corrigir com texto livre e Enter
  await pedido.getByRole('button', { name: 'Corrigir' }).click()
  await pedido.getByLabel('Sua resposta').fill('faz só a parte falsa e me mostra')
  await pedido.getByLabel('Sua resposta').press('Enter')
  await expect(pedido.getByTestId('mv-resposta')).toContainText('faz só a parte falsa e me mostra')
  linhas = readFileSync(arq, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((l) => l.sessao === SESS('b'))
  expect(linhas.map((l) => l.resposta)).toEqual(['Sim', 'faz só a parte falsa e me mostra'])

  // a mestra lê as pendentes e marca entregue; o pedido segue até a sessão fechar com --resolvido
  expect(JSON.parse(cli('--pendentes')).map((r: any) => r.pedido_id)).toEqual([id, id])
  expect(cli('--entregue', id)).toContain('entregue: 2 respostas')
  expect(JSON.parse(cli('--pendentes'))).toEqual([])
  await page.reload()
  await blocoB('andando').click() // entregue: segue andando até a sessão fechar
  await expect(gaveta.getByTestId('mv-resposta-meta')).toHaveText(/ · entregue à sessão às \d\d:\d\d$/)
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
  await expect(page.getByTestId('mv-centro')).toContainText(/^1/) // só a F: o "Já resolvi" fechou a A e a B foi respondida
  const [a, b] = frentes.filter((f) => f.dona)
  const noA = page.locator(`[data-testid="mv-no"][aria-label^="${a.nome}:"]`)
  const noB = page.locator(`[data-testid="mv-no"][aria-label^="${b.nome}:"]`)
  await expect(noA).toHaveAttribute('data-estado', 'esperando')
  await expect(noA).toHaveAttribute('data-vencido', 'sim') // só resposta vencida: âmbar mais fraco
  await expect(noB).toHaveAttribute('data-estado', 'andando') // o pedido respondido não pinta o nó de âmbar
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
  await expect(gaveta.getByTestId('espera-ok')).toHaveAttribute('data-situacao', 'respondido')
  await expect(gaveta.locator('.mv-agora-item')).toHaveCount(4) // B, D, E e G são da mesma frente
  await expect(gaveta.getByTestId('mv-feito').filter({ hasText: 'pedido feito falso' })).toHaveCount(1)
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
  // marca de "você respondeu": B (agora), F (vencida) e G (já feita)
  await expect(page.getByTestId('mv-respondido')).toHaveCount(3)
  const faixaG = faixas.filter({ has: page.locator('title', { hasText: 'Sessão falsa G' }) })
  await expect(faixaG.getByTestId('mv-respondido')).toHaveCount(1)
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

test('A sessão fecha com --resolvido: o respondido sai de Andando e entra no "feito hoje" com a resposta', async ({ page }) => {
  expect(idPedidoB).not.toBe('')
  execFileSync(process.execPath, [join(process.cwd(), '..', 'scripts', 'mestra', 'relatar.mjs'), '--resolvido', idPedidoB, '--sem-aviso'], {
    env: { ...process.env, SINAPSE_ESTADO: join(TMP, 'estado'), SINAPSE_MESTRA_SEM_POST: '1', SINAPSE_MESTRA_SEM_AVISO: '1' },
    encoding: 'utf8',
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/frentes/sessoes')
  const bloco = (col: string) => page.getByTestId(`mv-coluna-${col}`).getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa B' })
  await expect(bloco('parado')).toHaveCount(1) // viva e parada: regra normal
  await expect(bloco('andando')).toHaveCount(0)
  await expect(bloco('parado')).not.toHaveAttribute('data-selo', /./)
  await bloco('parado').click()
  const gaveta = page.getByTestId('mestra-gaveta')
  await expect(gaveta.getByTestId('espera-ok')).toHaveCount(0)
  const feito = gaveta.getByTestId('mv-feito').filter({ hasText: 'pedido antigo falso' })
  await expect(feito).toHaveCount(1)
  await expect(feito).toContainText('você respondeu "faz só a parte falsa e me mostra" às')
})

test('Frente fixa: relato pela frente errada é recusado; pedido da mestra aparece no bloco da frente, com o selo, a sessão que pediu e a fonte', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  const [a, b] = frentes.filter((f) => f.dona)
  const mestraFalsa = `${b.dona}-0000-4000-8000-000000000000` // sessão dona da frente B no mapa: faz o papel da mestra
  const arq = join(TMP, 'estado', 'mestra', 'eventos.jsonl')
  const relatar = (...args: string[]) => {
    try {
      const out = execFileSync(process.execPath, [join(process.cwd(), '..', 'scripts', 'mestra', 'relatar.mjs'), ...args, '--nome', 'Central falsa · Mestra falsa', '--sem-aviso'], {
        env: {
          ...process.env, VAULT_PATH: VAULT, SINAPSE_ESTADO: join(TMP, 'estado'), SINAPSE_MESTRA_SEM_POST: '1', SINAPSE_MESTRA_SEM_AVISO: '1',
          SINAPSE_MESTRA_AGENTES: join(TMP, 'mestra-agentes.json'), CLAUDE_CODE_SESSION_ID: mestraFalsa,
        },
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      })
      return { status: 0, out, err: '' }
    } catch (e: any) {
      return { status: e.status as number, out: String(e.stdout || ''), err: String(e.stderr || '') }
    }
  }
  // a sessão da frente B tenta relatar pela frente A: recusado, e nada é gravado
  const antes = readFileSync(arq, 'utf8')
  const recusa = relatar('--frente', a.id, '--precisa', 'Pedido da frente errada falso?')
  expect(recusa.status).toBe(1)
  expect(recusa.err).toContain(`este pedido é da frente "${a.id}", mas esta sessão é da frente "${b.id}"`)
  expect(recusa.err).toContain(`Peça à sessão dona da frente ${a.id} (${a.dona})`)
  expect(recusa.err).toContain(`--para-frente ${a.id} --origem mestra`)
  expect(readFileSync(arq, 'utf8')).toBe(antes)
  // --para-frente sem a fonte também é recusado
  expect(relatar('--para-frente', a.id, '--origem', 'mestra', '--precisa', 'Sem fonte falso?').err).toContain('exige --fonte')
  expect(readFileSync(arq, 'utf8')).toBe(antes)

  // o que é da própria frente passa; o pedido em nome da frente A passa com a origem e a fonte
  expect(relatar('--frente', b.id, '--agora', 'distribuindo o falso', '--feito', 'li a ata falsa').status).toBe(0)
  const aberto = relatar('--para-frente', a.id, '--origem', 'mestra', '--fonte', 'CARD-FALSO-9', '--precisa', 'Pedido da frente A aberto pela mestra falsa?')
  expect(aberto.status).toBe(0)
  expect(aberto.out).toContain(`pedido aberto pela mestra na frente [${a.id}]`)
  // relato do jeito antigo (a mestra com --frente da outra frente, sem a origem): o painel também o leva para a frente dele
  appendFileSync(
    arq,
    JSON.stringify({
      ts: new Date(Date.now() - 2 * 60000).toISOString(), sessao: mestraFalsa, conta: 'principal', titulo: 'Central falsa · Mestra falsa', frente: a.id, tipo: 'espera-ok',
      estado: 'esperando', agora: 'texto da frente A que não é da mestra', feito: ['feito da frente A'], precisa: [{ id: 'leg999', texto: 'Pedido antigo da frente A falso?' }], texto: 'x', pede: 'x', ref: '', origem: 'relato',
    }) + '\n',
  )

  const j = await (await page.request.get('/api/mestra')).json()
  const ped = j.painel.esperando.filter((p: any) => p.frente === a.id && p.pelaMestra)
  expect(ped.map((p: any) => [p.texto, p.sessao, p.bloco, p.fonte]).sort()).toEqual(
    [['Pedido antigo da frente A falso?', mestraFalsa, uuidDona, ''], ['Pedido da frente A aberto pela mestra falsa?', mestraFalsa, uuidDona, 'CARD-FALSO-9']].sort(),
  )
  const cartaoMestra = j.painel.sessoes.find((s: any) => s.sessao === mestraFalsa)
  expect(cartaoMestra.frente).toBe(b.id) // a frente da sessão é a do mapa, mesmo com o relato de outra frente
  expect(cartaoMestra.agora).toBe('distribuindo o falso')
  expect(cartaoMestra.feitoHoje.map((x: any) => x.texto)).toEqual(['li a ata falsa'])

  await page.goto('/#/frentes/sessoes')
  const colEsp = page.getByTestId('mv-coluna-esperando')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3 pedidos esperam você') // F vencida + os dois da frente A
  const blocoA = colEsp.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa A' })
  await expect(blocoA).toHaveCount(1)
  await expect(blocoA.locator('.mv-numero')).toHaveText('2')
  await expect(blocoA.getByTestId('mv-pela-mestra')).toHaveText('pela mestra')
  // o bloco da mestra falsa é da frente B e NÃO leva pedido nem selo
  const blocoMestra = page.getByTestId('mv-quadro').getByTestId('mv-bloco').filter({ hasText: 'Mestra falsa' })
  await expect(blocoMestra).toHaveCount(1)
  await expect(blocoMestra.getByTestId('mv-pela-mestra')).toHaveCount(0)
  await expect(blocoMestra.locator('.mv-numero')).toHaveCount(0)
  await expect(colEsp.getByTestId('mv-bloco').filter({ hasText: 'Mestra falsa' })).toHaveCount(0)
  await expect(blocoMestra.locator('.mv-bloco-frente')).not.toHaveText(new RegExp('^' + a.nome.split(/\s[(·—–]/)[0].slice(0, 8)))
  await page.screenshot({ path: `${SHOTS}/31-mestra-frente-fixa-quadro.png`, fullPage: true })

  // gaveta da frente A: frente, quem pediu (com o selo) e de onde veio
  await blocoA.click()
  const gaveta = page.getByTestId('mestra-gaveta')
  const ped1 = gaveta.getByTestId('espera-ok').filter({ hasText: 'Pedido da frente A aberto pela mestra falsa?' })
  await expect(gaveta.getByTestId('espera-ok')).toHaveCount(2)
  await expect(ped1.getByTestId('mv-origem-frente')).toHaveText(a.nome)
  await expect(ped1.getByTestId('mv-origem-sessao')).toContainText('Mestra falsa')
  await expect(ped1.getByTestId('mv-origem-mestra')).toHaveText('pela mestra')
  await expect(ped1.getByTestId('mv-origem-fonte')).toHaveText('CARD-FALSO-9')
  const ped2 = gaveta.getByTestId('espera-ok').filter({ hasText: 'Pedido antigo da frente A falso?' })
  await expect(ped2.getByTestId('mv-origem-fonte')).toHaveText('não informada')
  await page.screenshot({ path: `${SHOTS}/32-mestra-frente-fixa-gaveta.png` })
  // "Abrir sessão" abre a sessão da FRENTE (a dona), não a da mestra que pediu
  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/abrir'))
  await ped1.getByRole('button', { name: 'Abrir sessão' }).click()
  expect((await (await post).json()).sessao).toBe(uuidDona)
  await page.keyboard.press('Escape')

  // gaveta da mestra: sem os pedidos da frente A, com o "agora" e o feito dela
  await blocoMestra.click()
  await expect(gaveta.getByTestId('espera-ok')).toHaveCount(0)
  await expect(gaveta.getByTestId('mv-agora-linha')).toHaveText('distribuindo o falso')
  await expect(gaveta).not.toContainText('texto da frente A que não é da mestra')
  await expect(gaveta.getByTestId('mv-feito')).toHaveCount(1)
  await page.screenshot({ path: `${SHOTS}/33-mestra-frente-fixa-gaveta-mestra.png` })
  await page.keyboard.press('Escape')

  // mapa: o nó da frente A leva os pedidos; o nó da B não fica âmbar por causa deles
  await page.getByRole('tab', { name: 'Mapa' }).click()
  await expect(page.locator(`[data-testid="mv-no"][aria-label^="${a.nome}:"]`)).toHaveAttribute('data-estado', 'esperando')
  await expect(page.locator(`[data-testid="mv-no"][aria-label^="${a.nome}:"]`)).toHaveAttribute('aria-label', /, 3 pedidos$/)
  await expect(page.locator(`[data-testid="mv-no"][aria-label^="${b.nome}:"]`)).not.toHaveAttribute('data-estado', 'esperando')
  await page.screenshot({ path: `${SHOTS}/34-mestra-frente-fixa-mapa.png`, fullPage: true })

  // linha do dia: o pedido pela mestra vira losango na faixa da frente A; a faixa da mestra não ganha losango
  await page.getByRole('tab', { name: 'Linha do dia' }).click()
  const faixaA = page.getByTestId('mv-faixa').filter({ has: page.locator('title', { hasText: 'Sessão falsa A' }) })
  const faixaMestra = page.getByTestId('mv-faixa').filter({ has: page.locator('title', { hasText: 'Mestra falsa' }) })
  await expect(faixaA.getByTestId('mv-losango')).toHaveCount(3) // o de antes (resolvido) + os dois pedidos da mestra
  await expect(faixaMestra).toHaveCount(1)
  await expect(faixaMestra.getByTestId('mv-losango')).toHaveCount(0)
  await page.screenshot({ path: `${SHOTS}/35-mestra-frente-fixa-linha.png`, fullPage: true })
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

/* ---------- Pedir à mestra (botão + gaveta), pedido de envio com texto e permissão pedida na aba (16/12/2026) ---------- */

const SCRIPTS = () => join(process.cwd(), '..', 'scripts', 'mestra')
const ESTADO = () => join(TMP, 'estado')
const ambiente = (extra: Record<string, string> = {}) => ({
  ...process.env, VAULT_PATH: VAULT, SINAPSE_ESTADO: ESTADO(), SINAPSE_MESTRA_SEM_POST: '1', SINAPSE_MESTRA_SEM_AVISO: '1',
  SINAPSE_MESTRA_AGENTES: join(TMP, 'mestra-agentes.json'), ...extra,
})
const rodar = (script: string, args: string[], extra: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, [join(SCRIPTS(), script), ...args], { env: ambiente(extra), encoding: 'utf8' })
  return { status: r.status as number, out: String(r.stdout || ''), err: String(r.stderr || '') }
}
const lerJsonl = (arq: string) => readFileSync(arq, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
const atualizarTela = (page: any) => page.evaluate(() => window.dispatchEvent(new Event('focus')))
let idPrimeiroPedido = ''

test('API: pedido do Pedro valida texto, frente, link e só aceita JSON de origem local; GET /api/mestra traz os pedidos', async ({ request }) => {
  const arq = join(ESTADO(), 'mestra', 'pedidos-pedro.jsonl')
  expect((await request.post('/api/mestra/pedido', { data: { texto: '   ' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/pedido', { data: {} })).status()).toBe(400)
  expect((await request.post('/api/mestra/pedido', { data: { texto: 'x'.repeat(2001) } })).status()).toBe(400)
  expect((await request.post('/api/mestra/pedido', { data: { texto: 'ok', frente: 'nao-existe-aqui' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/pedido', { data: { texto: 'ok', frente: '../x' } })).status()).toBe(400)
  expect((await request.post('/api/mestra/pedido', { data: { texto: 'ok', link: 'javascript:alert(1)' } })).status()).toBe(400)
  const texto = await request.post('/api/mestra/pedido', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify({ texto: 'ok' }) })
  expect(texto.status()).toBe(403)
  expect(existsSync(arq)).toBe(false) // nenhuma recusa gravou nada
  const r = await request.post('/api/mestra/pedido', { data: { texto: 'Pedido falso de API\ncom duas linhas', frente: frentes[0].id, link: 'https://exemplo.test/card/1' } })
  expect(r.status()).toBe(200)
  const j = await r.json()
  expect(j.pedido).toMatchObject({ texto: 'Pedido falso de API\ncom duas linhas', frente: frentes[0].id, link: 'https://exemplo.test/card/1', estado: 'enviado' })
  expect(j.pedido.id).toMatch(/^[0-9a-z]{6}$/)
  idPrimeiroPedido = j.pedido.id
  const g = await (await request.get('/api/mestra')).json()
  expect(g.pedidos).toHaveLength(1)
  expect(g.pedidos[0]).toMatchObject({ id: idPrimeiroPedido, estado: 'enviado', frente: frentes[0].id })
  expect(lerJsonl(arq)).toHaveLength(1)
})

test('Pedir à mestra: só um botão compacto no topo das três vistas; abre a gaveta, envia com Enter, lista e muda de estado pela CLI', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  const arq = join(ESTADO(), 'mestra', 'pedidos-pedro.jsonl')
  const botao = page.getByTestId('pedir-mestra-botao')
  const gaveta = page.getByTestId('pedir-mestra')

  // as três vistas têm o botão; nenhuma mostra o campo nem a lista antes de abrir
  for (const rota of ['/#/frentes/sessoes', '/#/frentes/sessoes/mapa', '/#/frentes/sessoes/linha']) {
    await page.goto(rota)
    await expect(botao).toBeVisible()
    await expect(botao).toContainText('Pedir à mestra')
    await expect(page.getByRole('textbox', { name: 'Pedir à mestra' })).toHaveCount(0)
    await expect(page.getByTestId('pedidos-pedro')).toHaveCount(0)
    // compacto: poucos pixels de altura e de largura
    const caixa = (await botao.boundingBox())!
    expect(caixa.height).toBeLessThan(60)
    expect(caixa.width).toBeLessThan(260)
  }
  await page.goto('/#/frentes/sessoes')
  // o pedido da API (teste anterior) está em aberto: contador discreto
  await expect(page.getByTestId('pedir-mestra-conta')).toHaveText('1')
  await expect(botao).toHaveAccessibleName('Pedir à mestra, 1 pedido em aberto')
  await page.screenshot({ path: `${SHOTS}/36-mestra-pedir-botao.png` })

  // abre; o cursor já está no campo; a lista fica DENTRO da gaveta
  await botao.click()
  await expect(gaveta).toBeVisible()
  const campo = page.getByRole('textbox', { name: 'Pedir à mestra' })
  await expect(campo).toBeFocused()
  const lista = gaveta.getByTestId('pedidos-pedro')
  await expect(lista.getByTestId('pedido-pedro')).toHaveCount(1)
  await expect(lista.getByTestId('pedido-pedro-texto')).toHaveText('Pedido falso de API com duas linhas')
  await expect(lista.getByTestId('pedido-pedro-estado')).toHaveText('enviado')
  await expect(gaveta.getByRole('combobox', { name: 'Frente do pedido' }).locator('option')).toHaveCount(frentes.length + 1)
  await expect(gaveta.getByRole('combobox', { name: 'Frente do pedido' })).toHaveValue('') // "a mestra decide"
  await expect(gaveta.getByRole('button', { name: 'Pedir', exact: true })).toBeDisabled() // campo vazio

  // Shift+Enter quebra a linha; Enter envia; frente escolhida e link anexado
  await campo.fill('Primeira linha do pedido falso')
  await campo.press('Shift+Enter')
  await campo.pressSequentially('segunda linha')
  expect(await campo.inputValue()).toBe('Primeira linha do pedido falso\nsegunda linha')
  await gaveta.getByRole('combobox', { name: 'Frente do pedido' }).selectOption(frentes[1].id)
  await gaveta.getByRole('button', { name: '+ link' }).click()
  await gaveta.getByRole('textbox', { name: 'Link do pedido' }).fill('https://exemplo.test/pasta/arquivo')
  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/pedido') && r.request().method() === 'POST')
  await campo.press('Enter')
  const enviado = await (await post).json()
  expect(enviado.pedido).toMatchObject({ texto: 'Primeira linha do pedido falso\nsegunda linha', frente: frentes[1].id, link: 'https://exemplo.test/pasta/arquivo', estado: 'enviado' })
  await expect(campo).toHaveValue('')
  await expect(lista.getByTestId('pedido-pedro')).toHaveCount(2)
  const novo = lista.getByTestId('pedido-pedro').first() // o mais novo primeiro
  await expect(novo).toHaveAttribute('data-id', enviado.pedido.id)
  await expect(novo.getByTestId('pedido-pedro-texto')).toHaveText('Primeira linha do pedido falso segunda linha')
  await expect(novo.getByTestId('pedido-pedro-estado')).toHaveText('enviado')
  await expect(novo.getByTestId('pedido-pedro-hora')).toHaveText(/^\d{2}:\d{2}$/)
  await expect(novo).toContainText(frentes[1].nome)
  await expect(novo.getByRole('link', { name: 'exemplo.test/pasta/arquivo' })).toHaveAttribute('href', 'https://exemplo.test/pasta/arquivo')
  await expect(page.getByTestId('pedir-mestra-conta')).toHaveText('2')
  expect(lerJsonl(arq)).toHaveLength(2)
  // pedido sem frente fica "a mestra decide"
  await campo.fill('Pedido sem frente falso')
  await campo.press('Enter')
  await expect(lista.getByTestId('pedido-pedro')).toHaveCount(3)
  await expect(lista.getByTestId('pedido-pedro').first()).toContainText('a mestra decide')
  expect(lerJsonl(arq)[2]).toMatchObject({ texto: 'Pedido sem frente falso', frente: '', estado: 'enviado' })
  // link ruim: a tela avisa e nada vai ao servidor
  await campo.fill('Pedido com link ruim')
  await gaveta.getByRole('button', { name: '+ link' }).click()
  await gaveta.getByRole('textbox', { name: 'Link do pedido' }).fill('exemplo.test sem protocolo')
  await campo.press('Enter')
  await expect(gaveta.getByTestId('pedir-erro')).toContainText('http')
  expect(lerJsonl(arq)).toHaveLength(3)
  await gaveta.getByRole('textbox', { name: 'Link do pedido' }).fill('')
  await campo.fill('')
  await page.screenshot({ path: `${SHOTS}/37-mestra-pedir-gaveta.png` })

  // a mestra muda o estado pela CLI; a tela acompanha
  const id = enviado.pedido.id as string
  const item = lista.locator(`[data-id="${id}"]`)
  expect(rodar('pedido.mjs', ['--recebido', id]).status).toBe(0)
  await atualizarTela(page)
  await expect(item.getByTestId('pedido-pedro-estado')).toHaveText('a mestra recebeu')
  expect(rodar('pedido.mjs', ['--andamento', id, '--texto', 'lendo o pacote falso']).status).toBe(0)
  await atualizarTela(page)
  await expect(item.getByTestId('pedido-pedro-estado')).toHaveText('em andamento')
  await expect(item.getByTestId('pedido-pedro-resposta')).toHaveText('Mestra: lendo o pacote falso')
  await page.screenshot({ path: `${SHOTS}/38-mestra-pedir-estados.png` })
  expect(rodar('pedido.mjs', ['--feito', id, '--texto', 'entregue ao time falso']).status).toBe(0)
  await atualizarTela(page)
  await expect(item.getByTestId('pedido-pedro-estado')).toHaveText('feito')
  await expect(item.getByTestId('pedido-pedro-resposta')).toHaveText('Mestra: entregue ao time falso')
  await expect(page.getByTestId('pedir-mestra-conta')).toHaveText('2') // feito sai da conta
  expect(rodar('pedido.mjs', ['--recebido', id]).status).toBe(1) // o estado não volta

  // fecha com Esc, com clique fora e com ×; o que estava digitado não se perde
  await campo.fill('rascunho que fica')
  await page.keyboard.press('Escape')
  await expect(gaveta).toHaveCount(0)
  await expect(botao).toBeFocused()
  await botao.click()
  await expect(campo).toHaveValue('rascunho que fica')
  await page.mouse.click(40, 450) // fora da gaveta
  await expect(gaveta).toHaveCount(0)
  await botao.click()
  await gaveta.getByTestId('pedir-mestra-fechar').click()
  await expect(gaveta).toHaveCount(0)

  expect(erros).toEqual([])
})

test('Pedido de envio: texto completo na gaveta (destino, rolagem), Sim/Não/Editar, texto editado volta na resposta; sem texto é marcado; permissão não se responde', async ({ page, request }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  await page.setViewportSize({ width: 1440, height: 900 })
  const [, b] = frentes.filter((f) => f.dona)
  const [sEnvio, sSem, sPerm] = [SESS('1'), SESS('2'), SESS('3')]
  const respostasArq = join(ESTADO(), 'mestra', 'respostas.jsonl')

  // a mestra relata pela CLI de verdade: --mensagem (arquivo com fim de linha do Windows) e --para
  const longa = Array.from({ length: 40 }, (_, i) => `Linha ${i + 1} da mensagem falsa para o Fulano, com um pouco mais de texto para ocupar a largura.`).join('\r\n')
  const arqMsg = join(TMP, 'mensagem-falsa.md')
  writeFileSync(arqMsg, `Oi, Fulano!\r\n\r\n${longa}\r\n\r\nAbraço`)
  const relEnvio = rodar('relatar.mjs', ['--frente', b.id, '--sessao', sEnvio, '--nome', 'Central falsa · Sessão falsa H', '--fonte', 'CARD-9', '--precisa', 'Mando ao Fulano?', '--mensagem', arqMsg, '--para', 'Fulano · WhatsApp', '--sem-aviso'])
  expect(relEnvio.status).toBe(0)
  expect(relEnvio.out).toContain('na gaveta')
  expect(relEnvio.err).toBe('')
  const relSem = rodar('relatar.mjs', ['--frente', b.id, '--sessao', sSem, '--nome', 'Central falsa · Sessão falsa I', '--fonte', 'CARD-9', '--precisa', 'Posto no canal?', '--sem-aviso'])
  expect(relSem.status).toBe(0) // avisa, não recusa
  expect(relSem.err).toContain('pedido de envio sem texto')
  expect(relSem.out).toContain('SEM TEXTO')
  const agora = new Date().toISOString()
  appendFileSync(join(ESTADO(), 'mestra', 'eventos.jsonl'), [
    { ts: agora, sessao: sPerm, conta: 'principal', titulo: 'Central falsa · Sessão falsa J', frente: b.id, tipo: 'inicio', origem: 'hook' },
    { ts: agora, sessao: sPerm, conta: 'principal', titulo: 'Central falsa · Sessão falsa J', frente: b.id, tipo: 'espera-ok', texto: 'Claude needs your permission to use Bash', origem: 'hook' },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n')

  await page.goto('/#/frentes/sessoes')
  const colEsp = page.getByTestId('mv-coluna-esperando')
  const gaveta = page.getByTestId('mestra-gaveta')
  const bloco = (nome: string) => colEsp.getByTestId('mv-bloco').filter({ hasText: nome })

  // ---- pedido de envio com o texto ----
  await bloco('Sessão falsa H').click()
  const pedido = gaveta.getByTestId('espera-ok')
  await expect(pedido).toHaveCount(1)
  await expect(pedido.getByTestId('mv-msg-para')).toContainText('Fulano · WhatsApp')
  const corpo = pedido.getByTestId('mv-msg-corpo')
  await expect(corpo).toContainText('Oi, Fulano!')
  await expect(corpo).toContainText('Linha 1 da mensagem falsa')
  await expect(corpo).toContainText('Linha 40 da mensagem falsa') // o texto INTEIRO, não só o começo
  await expect(corpo).toContainText('Abraço')
  const medidas = await corpo.evaluate((el) => ({ alto: el.clientHeight, total: el.scrollHeight, pre: getComputedStyle(el).whiteSpace }))
  expect(medidas.alto).toBeLessThanOrEqual(281)
  expect(medidas.total).toBeGreaterThan(medidas.alto) // rola dentro do bloco
  expect(medidas.pre).toBe('pre-wrap')
  for (const r of ['Sim', 'Não', 'Editar']) await expect(pedido.getByRole('button', { name: r, exact: true })).toBeVisible()
  await expect(pedido.getByTestId('mv-sem-texto')).toHaveCount(0)
  await page.screenshot({ path: `${SHOTS}/39-mestra-envio-mensagem.png` })

  // editar: o campo traz o mesmo texto; o Sim passa a dizer que vai com o texto editado
  await pedido.getByTestId('mv-editar').click()
  const edicao = pedido.getByTestId('mv-msg-edit')
  await expect(edicao).toBeVisible()
  expect(await edicao.inputValue()).toContain('Linha 40 da mensagem falsa')
  expect(await edicao.inputValue()).not.toContain('\r')
  await expect(pedido.getByRole('button', { name: 'Sim', exact: true })).toBeVisible()
  await edicao.fill('Oi, Fulano! Texto ajustado pelo Pedro.\n\nAbraço, falso')
  await expect(pedido.getByRole('button', { name: 'Sim, com o texto editado' })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/40-mestra-envio-editando.png` })
  const post = page.waitForResponse((r) => r.url().endsWith('/api/mestra/responder') && r.request().method() === 'POST')
  await pedido.getByRole('button', { name: 'Sim, com o texto editado' }).click()
  const resp = await (await post).json()
  expect(resp.resposta).toMatchObject({ resposta: 'Sim', texto_editado: 'Oi, Fulano! Texto ajustado pelo Pedro.\n\nAbraço, falso', entregue: false })
  const ultima = lerJsonl(respostasArq).at(-1)
  expect(ultima.texto_editado).toBe('Oi, Fulano! Texto ajustado pelo Pedro.\n\nAbraço, falso')
  expect(ultima.pedido_id).toBe(resp.resposta.pedido_id)
  // respondido: a gaveta guarda o texto aprovado (o editado) e diz que foi editado
  const fazendo = gaveta.getByRole('region', { name: 'Fazendo o que você pediu' })
  await expect(fazendo.getByTestId('mv-msg-corpo')).toHaveText('Oi, Fulano! Texto ajustado pelo Pedro.\n\nAbraço, falso')
  await expect(fazendo).toContainText('Mensagem editada por você')
  await expect(fazendo.getByTestId('mv-resposta')).toContainText('com o texto editado')
  // o que a mestra lê: a linha do vigia ganha [editado] e o texto sai por --texto <id>
  expect(rodar('respostas.mjs', ['--texto', resp.resposta.pedido_id]).out).toBe('Oi, Fulano! Texto ajustado pelo Pedro.\n\nAbraço, falso\n')
  expect(JSON.parse(rodar('respostas.mjs', ['--pendentes']).out).some((r: any) => r.texto_editado)).toBe(true)
  await page.screenshot({ path: `${SHOTS}/41-mestra-envio-aprovado.png` })
  await gaveta.getByRole('button', { name: 'Fechar' }).click()

  // ---- pedido de envio SEM texto: a gaveta marca "texto não anexado" ----
  await page.reload()
  await bloco('Sessão falsa I').click()
  const semTexto = gaveta.getByTestId('espera-ok')
  await expect(semTexto.getByTestId('mv-sem-texto')).toHaveText(/texto não anexado/)
  await expect(semTexto.getByTestId('mv-msg')).toHaveCount(0)
  await expect(semTexto.getByRole('button', { name: 'Sim', exact: true })).toBeVisible() // a decisão continua com ele
  await page.screenshot({ path: `${SHOTS}/42-mestra-envio-sem-texto.png` })
  await gaveta.getByRole('button', { name: 'Fechar' }).click()

  // ---- permissão do Claude Code: "Permissão pedida na aba", sem resposta aqui ----
  const blocoPerm = bloco('Sessão falsa J')
  await expect(blocoPerm.getByTestId('mv-permissao')).toHaveText('Permissão pedida na aba · Bash')
  await page.screenshot({ path: `${SHOTS}/43-mestra-permissao-quadro.png`, fullPage: true })
  await blocoPerm.click()
  const perm = gaveta.getByTestId('espera-ok')
  await expect(perm).toHaveCount(1)
  await expect(perm).toHaveAttribute('data-permissao', 'sim')
  await expect(perm.getByTestId('mv-permissao-titulo')).toHaveText('Permissão pedida na aba')
  await expect(perm.getByTestId('mv-permissao-ferramenta')).toContainText('Bash')
  await expect(perm.getByTestId('mv-permissao-dica')).toHaveText('Aprove na própria aba.')
  await expect(perm.getByRole('button')).toHaveCount(1) // só o "Abrir sessão"
  await expect(perm.getByRole('button', { name: 'Abrir sessão' })).toBeVisible()
  for (const r of ['Sim', 'Não', 'Editar', 'manda']) await expect(perm.getByRole('button', { name: r, exact: true })).toHaveCount(0)
  await expect(perm.getByLabel('Sua resposta')).toHaveCount(0)
  await expect(perm.getByRole('button', { name: 'Já resolvi' })).toHaveCount(0)
  await page.screenshot({ path: `${SHOTS}/44-mestra-permissao-gaveta.png` })
  // o servidor também recusa
  const g = await (await request.get('/api/mestra')).json()
  const pPerm = g.painel.esperando.find((p: any) => p.permissao)
  expect(pPerm).toMatchObject({ ferramenta: 'Bash', origem: 'hook', permissao: true })
  const recusa = await request.post('/api/mestra/responder', { data: { id: pPerm.id, resposta: 'Sim' } })
  expect(recusa.status()).toBe(400)
  expect((await recusa.json()).error).toContain('aba da sessão')
  expect(lerJsonl(respostasArq).some((r) => r.pedido_id === pPerm.id)).toBe(false)
  // texto_editado em pedido sem mensagem também é recusado
  const idSem = g.painel.esperando.find((p: any) => p.semTexto).id
  const recusa2 = await request.post('/api/mestra/responder', { data: { id: idSem, resposta: 'Sim', texto_editado: 'qualquer coisa' } })
  expect(recusa2.status()).toBe(400)
  expect((await recusa2.json()).error).toContain('não tem mensagem')
  expect(erros).toEqual([])
})

test('celular: o botão Pedir à mestra é compacto e a gaveta abre sem rolar de lado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/frentes/sessoes')
  const botao = page.getByTestId('pedir-mestra-botao')
  await expect(botao).toBeVisible()
  const caixa = (await botao.boundingBox())!
  expect(caixa.width).toBeLessThan(260)
  expect(caixa.height).toBeLessThan(60)
  expect(await page.locator('.pad-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `${SHOTS}/45-mestra-pedir-celular-botao.png`, fullPage: true })
  await botao.click()
  const gaveta = page.getByTestId('pedir-mestra')
  await expect(gaveta).toBeVisible()
  const g = (await gaveta.boundingBox())!
  expect(g.width).toBeLessThanOrEqual(390)
  expect(await gaveta.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(gaveta.getByTestId('pedidos-pedro').getByTestId('pedido-pedro').first()).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/46-mestra-pedir-celular-gaveta.png` })
})

/* ---------- Kanban (16/12/2026): Aguardando terceiros e Concluído hoje ---------- */

test('Kanban: sessão aguardando terceiros mostra o quê e desde quando; concluída e feitos vão para Concluído hoje (recolhida; abre com 8 + mais N)', async ({ page }) => {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push(String(e)))
  const [a, b] = frentes.filter((f) => f.dona)
  const reais = frentes.filter((f) => f.id !== 'sem-frente' && f.id !== a.id && f.id !== b.id)
  const livre = reais.find((f) => !f.dona) || reais.at(-1)!
  const H = SESS('5') // K: aguardando terceiros
  const I = SESS('4') // L: concluída, com 10 feitos
  let r = rodar('relatar.mjs', ['--frente', livre.id, '--sessao', H, '--nome', 'Sessão falsa K', '--estado', 'aguardando', '--aguarda', 'fornecedor falso mandar o token', '--fonte', 'CARD-FALSO-1', '--agora', 'parada até o token falso'])
  expect(r.status, r.err).toBe(0)
  expect(r.out).toContain('aguarda fornecedor falso mandar o token')
  const recusa = rodar('relatar.mjs', ['--frente', livre.id, '--sessao', H, '--estado', 'aguardando', '--agora', 'sem dizer o quê'])
  expect(recusa.status).toBe(1)
  expect(recusa.err).toContain('exige --aguarda')
  const feitos = Array.from({ length: 10 }, (_, i) => ['--feito', `item falso ${i + 1}`]).flat()
  r = rodar('relatar.mjs', ['--frente', livre.id, '--sessao', I, '--nome', 'Sessão falsa L', '--estado', 'concluida', ...feitos, '--agora', 'mandei o acompanhamento falso'])
  expect(r.status, r.err).toBe(0)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/frentes/sessoes')
  const colAgu = page.getByTestId('mv-coluna-aguardando')
  const colCon = page.getByTestId('mv-coluna-concluido')
  const blocoH = colAgu.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa K' })
  await expect(blocoH).toHaveCount(1)
  await expect(blocoH.getByTestId('mv-aguarda')).toHaveText(/^aguarda fornecedor falso mandar o token · desde \d\d:\d\d$/)
  expect(await blocoH.locator('.mv-aguarda-linha').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(140, 148, 255)')
  await expect(blocoH.locator('svg[aria-label="aguardando terceiros"]')).toHaveCount(1)
  await expect(page.locator('.mv-head .fr-leitura')).toContainText('1 aguardando terceiros')
  // a concluída não fica em Parado nem em Andando: só no Concluído hoje, que vem recolhido
  await expect(page.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa L' })).toHaveCount(0)
  await expect(colCon).toHaveAttribute('data-aberta', 'nao')
  await expect(colCon.getByTestId('mv-concluido')).toHaveCount(0)
  expect((await colCon.boundingBox())!.width).toBeLessThan(80) // faixa estreita
  expect(await page.getByTestId('mv-quadro').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `${SHOTS}/48-mestra-kanban-recolhido.png`, fullPage: true })

  // abre: 8 à vista, o mais recente primeiro, e "mais N" mostra o resto
  await colCon.getByTestId('mv-concluido-alternar').click()
  await expect(colCon).toHaveAttribute('data-aberta', 'sim')
  const total = Number(await colCon.locator('.mv-col-conta').textContent())
  expect(total).toBeGreaterThanOrEqual(11)
  const itens = colCon.getByTestId('mv-concluido')
  await expect(itens).toHaveCount(8)
  await expect(itens.first()).toContainText('item falso')
  await expect(colCon.getByTestId('mv-concluido-mais')).toHaveText(`mais ${total - 8}`)
  expect(await page.getByTestId('mv-quadro').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `${SHOTS}/49-mestra-kanban-concluido.png`, fullPage: true })
  await colCon.getByTestId('mv-concluido-mais').click()
  await expect(itens).toHaveCount(total)
  // recolhe de novo e a escolha fica gravada
  await colCon.getByTestId('mv-concluido-alternar').click()
  await expect(colCon).toHaveAttribute('data-aberta', 'nao')
  expect(await page.evaluate(() => localStorage.getItem('sinapse.mestra.concluidoAberto'))).toBe('0')

  // gaveta da K: o que aguarda, desde quando e de onde veio
  await blocoH.click()
  const gav = page.getByTestId('mv-gav-aguarda')
  await expect(gav).toContainText('aguarda fornecedor falso mandar o token')
  await expect(gav).toContainText(/desde \d\d:\d\d · de onde veio: CARD-FALSO-1/)
  await page.screenshot({ path: `${SHOTS}/50-mestra-gaveta-aguarda.png` })
  await page.keyboard.press('Escape')

  // Mapa: a frente só com K (aguardando) e L (concluída) fica na cor do aguardando
  await page.goto('/#/frentes/sessoes/mapa')
  const no = page.locator(`[data-testid="mv-no"][aria-label^="${livre.nome}:"]`)
  await expect(no).toHaveAttribute('data-estado', 'aguardando')
  expect(await no.locator('.mv-no-circ').getAttribute('fill')).toBe('#8C94FF')
  await page.screenshot({ path: `${SHOTS}/51-mestra-mapa-aguarda.png`, fullPage: true })
  // Linha do dia: a marca de "passou a aguardar terceiros"
  await page.goto('/#/frentes/sessoes/linha')
  const faixaH = page.getByTestId('mv-faixa').filter({ has: page.locator('title', { hasText: 'Sessão falsa K' }) })
  await expect(faixaH.getByTestId('mv-aguardou')).toHaveCount(1)
  await page.screenshot({ path: `${SHOTS}/52-mestra-linha-aguarda.png`, fullPage: true })

  // tela média: as cinco colunas não quebram (cabem ou o quadro rola de lado, nunca abaixo de 180 px)
  await page.setViewportSize({ width: 1100, height: 800 })
  await page.goto('/#/frentes/sessoes')
  await page.evaluate(() => localStorage.setItem('sinapse.mestra.concluidoAberto', '1'))
  await page.reload()
  for (const c of ['esperando', 'andando', 'aguardando', 'parado', 'concluido'])
    expect((await page.getByTestId(`mv-coluna-${c}`).boundingBox())!.width).toBeGreaterThanOrEqual(179)
  expect(await page.locator('.pad-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: `${SHOTS}/53-mestra-kanban-1100.png`, fullPage: true })
  // celular: empilha e o Concluído recolhido vira uma barra
  await page.evaluate(() => localStorage.removeItem('sinapse.mestra.concluidoAberto'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(colCon).toHaveAttribute('data-aberta', 'nao')
  expect(await page.locator('.pad-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await colCon.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${SHOTS}/54-mestra-kanban-celular.png`, fullPage: true })

  // relato novo de trabalho: K sai de Aguardando e L sai de Concluído
  await page.setViewportSize({ width: 1440, height: 900 })
  expect(rodar('relatar.mjs', ['--frente', livre.id, '--sessao', H, '--estado', 'trabalhando', '--agora', 'o token falso chegou']).status).toBe(0)
  expect(rodar('relatar.mjs', ['--frente', livre.id, '--sessao', I, '--estado', 'trabalhando', '--agora', 'tarefa nova falsa']).status).toBe(0)
  await page.reload()
  await expect(colAgu.getByTestId('mv-bloco')).toHaveCount(0)
  const colAnd = page.getByTestId('mv-coluna-andando')
  await expect(colAnd.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa K' })).toHaveCount(1)
  await expect(colAnd.getByTestId('mv-bloco').filter({ hasText: 'Sessão falsa L' })).toHaveCount(1)
  expect(erros).toEqual([])
})
