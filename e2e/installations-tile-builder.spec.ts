import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { expect, test } from '@playwright/test'
import { PrismaClient } from '@/generated/prisma'

const databaseUrl = process.env.E2E_DATABASE_URL
if (!databaseUrl?.startsWith('file:/tmp/walldecor-installations-e2e-')) {
  throw new Error('Test kreatora wymaga izolowanej bazy E2E montaży.')
}
const username = 'tile' + randomUUID().slice(0, 8)
const password = 'E2E-Wallpaper-Builder-2026!'
const name = 'Tapetowanie przy oknach ' + username
let db: PrismaClient

test.beforeAll(async () => {
  db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  await db.user.create({ data: {
    username, name: 'Kreator montaży', email: username + '@example.test', role: 'ADMIN',
    passwordHash: await bcrypt.hash(password, 10), passwordChangedAt: new Date(),
  } })
})
test.afterAll(async () => { await db?.$disconnect() })

test('tapetowanie • przeciąganie bloków, podgląd, zapis, wersjonowanie i edycja na telefonie', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1600, height: 1100 })
  await page.goto('/login')
  await page.fill('input[name="username"]', username)
  await page.fill('input[type="password"]', password)
  await page.click('button[type="submit"]')
  await expect(page).toHaveURL(/\/dashboard/)
  await page.goto('/installations/catalog#kreator')
  const builder = page.locator('#kreator')
  const button = (text: string) => builder.getByRole('button', { name: text, exact: true })
  const layout = builder.getByRole('region', { name: 'Układ pytań' })
  const phone = builder.getByRole('complementary', { name: 'Podgląd klienta' })
  await builder.getByLabel('Nazwa szablonu').fill(name)
  await button('Utwórz formularz tapetowania').click()
  await expect(button('Opublikuj v1')).toBeEnabled()
  await button('Dodaj do formularza · Schody').dragTo(layout.getByRole('button', { name: 'Okna', exact: true }))
  await expect(layout.getByRole('button', { name: 'W górę · Schody' })).toBeDisabled()
  await expect(button('Opublikuj v1')).toBeDisabled()
  await button('Konfiguruj · Okna').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Pytaj o głębokość wnęk').check()
  await modal.getByLabel('Podpis kafelka').fill('Okna balkonowe')
  await modal.getByRole('button', { name: 'Zapisz zmiany' }).click()

  await phone.getByRole('button', { name: 'Tak, zgadza się' }).click()
  await phone.locator('[data-question="wd_r0_surface"] select').selectOption({ label: 'Nowa po remoncie' })
  const answer = (key: string, value: string) => phone.locator('[data-question="wd_r0_' + key + '"]')
    .getByRole('button', { name: value, exact: true }).click()
  await answer('primed', 'Tak')
  await answer('items', 'Okna balkonowe')
  await answer('count', '2')
  await answer('recess', 'Tak')
  await phone.getByLabel(/Głębokość wnęk/).fill('18')
  await answer('recess', 'Nie')
  await expect(phone.getByLabel(/Głębokość wnęk/)).toHaveCount(0)
  await phone.getByRole('button', { name: 'Dalej', exact: true }).click()
  await phone.getByRole('button', { name: 'Testuj wysyłkę' }).click()
  await expect(phone.getByText('Podgląd zakończony')).toBeVisible()

  await button('Zapisz szkic').click()
  await expect(button('Opublikuj v1')).toBeEnabled()
  await page.reload()
  await expect(button('Konfiguruj · Okna balkonowe')).toBeVisible()
  await expect(button('W górę · Schody')).toBeDisabled()
  await button('Opublikuj v1').click()
  await expect(builder.getByText('Opublikowano wersję 1')).toBeVisible()
  await builder.getByRole('heading', { name, exact: true }).locator('../..').getByRole('button', { name: 'Nowy szkic' }).click()
  await expect(button('Opublikuj v2')).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await button('W dół · Schody').click()
  await expect(button('W górę · Okna balkonowe')).toBeDisabled()
  await button('Konfiguruj · Okna balkonowe').click()
  await expect(modal.getByLabel('Pytaj o głębokość wnęk')).toBeChecked()
  await modal.getByLabel('Pytaj o głębokość wnęk').uncheck()
  await modal.getByRole('button', { name: 'Zapisz zmiany' }).click()
  await button('Zapisz szkic').click()
  await expect(button('Opublikuj v2')).toBeEnabled()
  await button('Podgląd').click()
  await expect(phone).toBeInViewport()
  expect(await builder.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  await button('Opublikuj v2').click()
  await expect(builder.getByText('Opublikowano wersję 2')).toBeVisible()

  const versions = await db.installationFormTemplate.findMany({
    where: { name, status: 'PUBLISHED' }, orderBy: { version: 'asc' },
    include: { questionDefinitions: { select: { key: true } } },
  })
  expect(versions.map(v => v.questionDefinitions.some(q => q.key === 'wd_r0_depth'))).toEqual([true, false])
})
