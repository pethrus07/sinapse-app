import type { Page } from '@playwright/test'

/** Abre uma aba de página: clica se está à vista; senão abre o "Mais ▾" (UI/UX L5) e escolhe ali. */
export async function abrirAba(page: Page, nome: string) {
  const aba = page.getByRole('tab', { name: nome, exact: true })
  if (await aba.count()) return aba.first().click()
  await page.locator('.abas-mais > summary').click()
  await page.getByRole('menuitem', { name: nome, exact: true }).click()
}
