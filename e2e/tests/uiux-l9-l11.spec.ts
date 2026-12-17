import { test, expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'

// UI/UX L9 (Planejamento) e L11 (Grafo e Skill Tree), 16/12/2026. Roda na cópia do vault, como a suíte
// inteira; a lousa não é tocada (nada grava). Prints em shots/uiux-l9-l11/<tamanho>-<tela>.png.
const SHOTS = 'shots/uiux-l9-l11'
mkdirSync(SHOTS, { recursive: true })

const TAMANHOS = [
  { nome: 'xps', width: 1382, height: 864 },
  { nome: '1366', width: 1366, height: 768 },
  { nome: '1920', width: 1920, height: 1080 },
  { nome: 'uw', width: 2560, height: 1080 },
  { nome: 'cel', width: 390, height: 844 },
]

function coletarErros(page: Page): string[] {
  const erros: string[] = []
  page.on('pageerror', (e) => erros.push('pageerror: ' + String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') erros.push('console.error: ' + m.text())
  })
  return erros
}

// conta os pedidos de quadro (requestAnimationFrame) desde antes dos módulos carregarem
async function contarQuadros(page: Page) {
  await page.addInitScript(() => {
    ;(window as any).__raf = 0
    const orig = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (f: FrameRequestCallback) => {
      ;(window as any).__raf++
      return orig(f)
    }
  })
}
const quadros = (page: Page) => page.evaluate(() => (window as any).__raf as number)

async function semTransbordo(page: Page) {
  const largo = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(largo).toBeLessThanOrEqual(0)
}

for (const t of TAMANHOS) {
  test.describe(`${t.nome} ${t.width}x${t.height}`, () => {
    test.use({ viewport: { width: t.width, height: t.height }, hasTouch: t.nome === 'cel' })

    test('Planejamento: lousa escura, seletor compacto, cabeçalho padrão', async ({ page }) => {
      const erros = coletarErros(page)
      await page.goto('/#/planejamento')
      await expect(page.locator('.planejamento .eyebrow-mono')).toHaveText('Planejamento')
      const seletor = page.getByLabel('Quadro aberto')
      await expect(seletor).toBeAttached()
      expect(await seletor.locator('option').count()).toBeGreaterThan(0)
      // os cartões dos quadros saíram: só o seletor
      await expect(page.locator('.plan-aba')).toHaveCount(0)
      await expect(page.locator('.plan-tela .excalidraw')).toBeVisible({ timeout: 20_000 })
      await expect(page.locator('.plan-tela .excalidraw')).toHaveClass(/theme--dark/)
      await expect(page.getByText('Loading scene')).toHaveCount(0)
      // a lousa ocupa a maior parte da altura
      const caixa = await page.locator('.plan-tela').boundingBox()
      expect(caixa!.height).toBeGreaterThan(t.height * (t.nome === 'cel' ? 0.6 : 0.65))
      await page.waitForTimeout(1500)
      await semTransbordo(page)
      await page.screenshot({ path: `${SHOTS}/${t.nome}-planejamento.png` })
      await page.locator('.planejamento .cab-mais > summary').click()
      await expect(page.locator('.plan-arquivo')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Duplicar este quadro' })).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/${t.nome}-planejamento-mais.png` })
      expect(erros, erros.join('\n')).toEqual([])
    })

    test('Grafo: legenda recolhida e barra do tempo dentro da tela', async ({ page }) => {
      const erros = coletarErros(page)
      await page.goto('/#/grafo')
      await expect(page.locator('.graph-legenda')).toHaveClass(/fechada/)
      await expect(page.locator('.gl-area')).toHaveCount(0)
      const barra = await page.locator('.graph-tempo').boundingBox()
      expect(barra!.x).toBeGreaterThanOrEqual(0)
      expect(barra!.x + barra!.width).toBeLessThanOrEqual(t.width)
      await page.waitForTimeout(800)
      await semTransbordo(page)
      await page.screenshot({ path: `${SHOTS}/${t.nome}-grafo.png` })
      await page.locator('.gl-topo').click()
      await expect(page.locator('.gl-area').first()).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/${t.nome}-grafo-legenda.png` })
      expect(erros, erros.join('\n')).toEqual([])
    })

    test('Skill Tree: nomes dos domínios sem colisão, legenda em Mais opções', async ({ page }) => {
      const erros = coletarErros(page)
      await page.goto('/#/skills')
      await expect(page.getByRole('heading', { name: 'O que você já domina' })).toBeVisible()
      await expect(page.locator('.skill-wrap > .skill-legend')).toHaveCount(0)
      await page.waitForTimeout(900) // o enquadramento inicial anima 550 ms
      const caixas = await page.locator('.sk-dom-nome').evaluateAll((els) =>
        els.map((e) => {
          const r = e.getBoundingClientRect()
          return [r.left, r.top, r.right, r.bottom, e.textContent]
        }),
      )
      expect(caixas.length).toBeGreaterThan(3)
      const batidas: string[] = []
      for (let i = 0; i < caixas.length; i++)
        for (let j = i + 1; j < caixas.length; j++) {
          const [a, b] = [caixas[i] as any[], caixas[j] as any[]]
          if (a[0] < b[2] - 1 && a[2] > b[0] + 1 && a[1] < b[3] - 1 && a[3] > b[1] + 1) batidas.push(`${a[4]} × ${b[4]}`)
        }
      expect(batidas, batidas.join('\n')).toEqual([])
      await semTransbordo(page)
      await page.screenshot({ path: `${SHOTS}/${t.nome}-skills.png` })
      await page.locator('.skill-head .cab-mais > summary').click()
      await expect(page.locator('.cab-mais-corpo .skill-legend')).toBeVisible()
      await page.screenshot({ path: `${SHOTS}/${t.nome}-skills-mais.png` })
      expect(erros, erros.join('\n')).toEqual([])
    })
  })
}

test.describe('CPU parada com a tela parada', () => {
  test.use({ viewport: { width: 1382, height: 864 } })

  test('Grafo: a simulação termina antes de desenhar (nenhum quadro pedido parado)', async ({ page }) => {
    await contarQuadros(page)
    await page.goto('/#/grafo')
    await expect(page.locator('.graph-tempo')).toBeVisible()
    await page.waitForTimeout(1500)
    const a = await quadros(page)
    await page.waitForTimeout(3000)
    expect((await quadros(page)) - a).toBe(0)
  })

  test('Planejamento: a lousa parada não pede quadro ao navegador', async ({ page }) => {
    await contarQuadros(page)
    await page.goto('/#/planejamento')
    await expect(page.locator('.plan-tela .excalidraw')).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(3000)
    const a = await quadros(page)
    await page.waitForTimeout(3000)
    // antes do calço: ~180 em 3 s (laço do laser do Excalidraw 0.17 a 60 por segundo)
    expect((await quadros(page)) - a).toBeLessThan(10)
  })
})
