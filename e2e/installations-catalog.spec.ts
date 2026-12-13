import bcrypt from 'bcryptjs'
import { expect, test } from '@playwright/test'
import { PrismaClient } from '@/generated/prisma'

const e2ePassword = 'E2E-Installation-Catalog-2026!'
const databaseUrl = process.env.E2E_DATABASE_URL
if (!databaseUrl?.startsWith('file:/tmp/walldecor-installations-e2e-')) {
  throw new Error('E2E katalogu montaży wymaga izolowanego E2E_DATABASE_URL=file:/tmp/walldecor-installations-e2e-*.db')
}
async function seedDatabase() {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  try {
    await db.$executeRawUnsafe('PRAGMA foreign_keys = ON')
    await db.costCenter.create({ data: { id: 'E2ECAT', name: 'E2E katalog montaży' } })
    const primary = await db.employee.create({ data: { firstName: 'Anna', lastName: 'Katalog', email: 'e2e.catalog.primary@example.test', position: 'Koordynatorka', costCenterId: 'E2ECAT', startDate: new Date('2026-01-01T00:00:00.000Z'), active: true } })
    await db.employee.create({ data: { firstName: 'Bartek', lastName: 'Katalog', email: 'e2e.catalog.backup@example.test', position: 'Koordynator', costCenterId: 'E2ECAT', startDate: new Date('2026-01-01T00:00:00.000Z'), active: true } })
    const passwordHash = await bcrypt.hash(e2ePassword, 10)
    await Promise.all([
      db.user.create({ data: { username: 'catalogadmin', name: 'Admin katalogu', email: 'catalog.admin@example.test', role: 'ADMIN', passwordHash } }),
      db.user.create({ data: { username: 'catalogowner', name: 'Opiekun katalogu', email: 'catalog.owner@example.test', role: 'EMPLOYEE', employeeId: primary.id, passwordHash } }),
    ])
  } finally {
    await db.$disconnect()
  }
}

async function login(page: import('@playwright/test').Page, username: string) {
  await page.goto('/login')
  await page.fill('input[name="username"]', username)
  await page.fill('input[name="password"]', e2ePassword)
  await page.getByRole('button', { name: /zaloguj/i }).click()
  await expect(page).not.toHaveURL(/\/login$/)
}

test.describe('installation catalog intake', () => {
  test.setTimeout(90_000)
  test.beforeAll(seedDatabase)

  test('admin builds catalog and template, then owner keeps immutable form and catalog snapshots after UI changes', async ({ page, browser }) => {
    await login(page, 'catalogadmin')
    await page.goto('/installations/catalog')

    // The catalog editor now manages work types. Historical catalog products
    // are still supported through the API and must keep immutable order copies.
    const catalogUrl = '/api/installations/catalog'
    const categoryResponse = page.waitForResponse(r => r.url().endsWith(catalogUrl) && r.request().method() === 'POST')
    await page.getByLabel('Nowy rodzaj pracy').fill('Tapety')
    await page.getByRole('button', { name: 'Dodaj rodzaj prac' }).click()
    const category = await (await categoryResponse).json()
    await expect(page.getByRole('heading', { name: 'Tapety', exact: true })).toBeVisible()
    const createItem = async (data: Record<string, string>) => {
      const response = await page.request.post(catalogUrl, { data })
      expect(response.status()).toBe(201)
      return (await response.json()).id as string
    }
    const typeId = await createItem({ categoryId: category.id, kind: 'type', name: 'Winylowe' })
    const misty = await createItem({ kind: 'product', typeId, name: 'Misty Grey', code: 'MG-01', manufacturer: 'WallDecor', collection: 'Misty' })
    const linen = await createItem({ kind: 'product', typeId, name: 'Ciepły len' })

    await page.getByLabel('Nazwa szablonu').fill('Wywiad o glifach')
    await page.getByRole('button', { name: 'Utwórz szkic' }).click()
    await page.getByRole('button', { name: 'Dodaj pierwsze pytanie' }).click()
    await page.getByLabel('Treść pytania').fill('Czy są glify?')
    await page.getByLabel('Typ odpowiedzi').selectOption('YES_NO_UNKNOWN')
    await page.getByRole('button', { name: 'Zapisz pytanie' }).click()
    await page.getByRole('button', { name: 'Opublikuj v1' }).click()
    await expect(page.getByText('Opublikowano wersję 1')).toBeVisible()

    await page.goto('/installations/new')
    await page.getByLabel('Klient').fill('Klient katalogu')
    await page.getByLabel('E-mail').fill('katalog.e2e@example.test')
    await page.getByLabel('Telefon').fill('+48 501 111 222')
    await page.getByLabel('Ulica').fill('Dobra')
    await page.getByLabel('Numer budynku').fill('1')
    await page.getByLabel('Kod pocztowy').fill('00-001')
    await page.getByLabel('Miejscowość').fill('Warszawa')
    await page.getByLabel('Wybierz głównego opiekuna').click()
    await page.getByRole('option', { name: 'Ustaw Anna Katalog jako głównego opiekuna' }).click()
    await page.getByLabel('Wybierz zastępcę opiekuna').click()
    await page.getByRole('option', { name: 'Ustaw Bartek Katalog jako zastępcę opiekuna' }).click()
    await page.getByRole('button', { name: 'Utwórz kartę' }).click()
    await page.waitForURL((url) => /^\/installations\/[^/]+$/.test(url.pathname) && url.pathname !== '/installations/new')
    const orderId = page.url().split('/').pop()
    expect(orderId).toBeTruthy()

    const ownerContext = await browser.newContext()
    const ownerPage = await ownerContext.newPage()
    await login(ownerPage, 'catalogowner')
    await ownerPage.goto(`/installations/${orderId}`)
    await ownerPage.getByLabel('Wersja formularza dla zlecenia').selectOption({ label: 'Wywiad o glifach · wersja 1' })
    await ownerPage.getByRole('button', { name: 'Wybierz formularz', exact: true }).click()
    await expect(ownerPage.getByText('Wywiad o glifach · wersja 1')).toBeVisible()
    await ownerPage.getByText('Pokaż pytania', { exact: true }).click()
    await expect(ownerPage.getByText('Czy są glify?', { exact: true })).toBeVisible()
    await ownerPage.getByLabel('Nazwa pomieszczenia').fill('Salon')
    await ownerPage.getByRole('button', { name: 'Dodaj pomieszczenie' }).click()
    await expect(ownerPage.getByRole('heading', { name: 'Salon', exact: true })).toBeVisible()
    await ownerPage.getByLabel('Nazwa pomieszczenia').fill('Sypialnia')
    await ownerPage.getByRole('button', { name: 'Dodaj pomieszczenie' }).click()
    await expect(ownerPage.getByRole('heading', { name: 'Sypialnia', exact: true })).toBeVisible()
    const chooseWork = async (name: string, total: number) => {
      const pick = ownerPage.getByRole('combobox', { name: 'Rodzaj prac dla ' + name })
      await pick.selectOption(category.id)
      await ownerPage.getByRole('button', { name: 'Dodaj pracę w ' + name, exact: true }).click()
      await expect(ownerPage.getByRole('heading', { name: 'Tapety', exact: true })).toHaveCount(total)
      await expect(pick).toHaveValue('')
    }
    await chooseWork('Salon', 1)
    await chooseWork('Sypialnia', 2)
    const roomUrl = '/api/installations/' + orderId + '/rooms'
    const rooms: { id: string; name: string; scopes: { id: string }[] }[] = await (await ownerPage.request.get(roomUrl)).json()
    const addCatalogProduct = async (name: string, catalogProductId: string) => {
      const room = rooms.find(row => row.name === name)!
      const path = roomUrl + '/' + room.id + '/scopes/' + room.scopes[0].id + '/products'
      return ownerPage.request.post(path, { data: { catalogProductId } })
    }
    expect((await addCatalogProduct('Salon', misty)).status()).toBe(201)
    expect((await addCatalogProduct('Sypialnia', linen)).status()).toBe(201)

    const expectOriginal = async () => {
      await ownerPage.reload()
      await expect(ownerPage.getByText('Misty Grey', { exact: true })).toBeVisible()
      await expect(ownerPage.getByText('Ciepły len', { exact: true })).toBeVisible()
      await expect(ownerPage.getByText('Kolekcja: Misty')).toBeVisible()
      await expect(ownerPage.getByText('Wywiad o glifach · wersja 1')).toBeVisible()
    }
    const activeProducts = async () => {
      const items = await (await ownerPage.request.get(catalogUrl)).json()
      return items.find((item: { id: string }) => item.id === category.id).types[0].products
    }
    await expectOriginal()
    const productPath = catalogUrl + '/product/' + misty
    expect((await page.request.patch(productPath, { data: { name: 'Misty Grey po zmianie' } })).ok()).toBe(true)
    expect(await activeProducts()).toContainEqual(expect.objectContaining({ id: misty, name: 'Misty Grey po zmianie' }))
    await expectOriginal()
    expect((await page.request.delete(productPath)).ok()).toBe(true)
    expect(await activeProducts()).toEqual([expect.objectContaining({ id: linen, name: 'Ciepły len' })])
    expect((await addCatalogProduct('Sypialnia', misty)).status()).toBe(400)
    await expectOriginal()
    await ownerContext.close()
  })
})
