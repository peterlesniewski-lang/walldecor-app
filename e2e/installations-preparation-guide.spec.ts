import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'

test('public guide works on a phone, remembers checks and prints the full instructions', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 })
  const response = await page.goto('/przygotowanie-sciany')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['x-robots-tag']).toContain('noindex')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Jak przygotować ścianę przed tapetowaniem?')
  const steps = page.getByRole('checkbox')
  await expect(steps).toHaveCount(7)
  const primer = page.getByRole('checkbox', { name: 'Gruntowanie pod tapetę' })
  await page.getByRole('button', { name: 'Rozwiń wszystkie' }).click()
  await expect(page.locator('#prep-primer li')).toHaveCount(3)
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await primer.check()
  await expect(page.getByText(/1 z 7/)).toBeVisible()
  await page.reload()
  await expect(primer).toBeChecked()
  await page.getByRole('button', { name: 'Wyczyść listę' }).click()
  await expect(primer).not.toBeChecked()
  await page.getByRole('button', { name: 'Cofnij' }).click()
  await expect(primer).toBeChecked()
  for (const item of await steps.all()) await item.check()
  await expect(page.getByText(/Wszystkie punkty na liście/)).toBeVisible()
  const pdfPath = await page.getByRole('link', { name: 'Pobierz oryginalny PDF' }).getAttribute('href')
  const pdf = await page.request.get(pdfPath!)
  expect(pdf.headers()['content-type']).toContain('application/pdf')
  expect(createHash('sha256').update(await pdf.body()).digest('hex')).toBe('793e75b2eccc9ebb549bb90752795eb824dee727a666a6dd63970b36f2b1ae4a')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#prep-primer li').last()).toBeVisible()
  await expect(page.locator('#prep-access p')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Drukuj listę' })).toBeHidden()
})

test('a blocked storage area still allows a checklist in memory', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('disabled') } })
  })
  await page.goto('/przygotowanie-sciany')
  await expect(page.getByText(/Lista jest dostępna do zamknięcia strony/)).toBeVisible()
  await page.getByRole('checkbox').first().check()
  await expect(page.getByText(/1 z 7/)).toBeVisible()
})
