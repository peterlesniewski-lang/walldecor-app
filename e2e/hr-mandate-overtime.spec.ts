import { expect, test, type Page } from '@playwright/test'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '../src/generated/prisma'

// A person on a contract of mandate (umowa zlecenie, UZ) has no overtime anywhere in Czas pracy.
// Runs on the isolated, freshly migrated Playwright database. Every person below is synthetic test data.

const QA_DATABASE_PREFIX = 'file:/tmp/walldecor-installations-e2e-'
const PASSWORD = 'Test-Mandate-123!'
const DIVISION = 'e2e-uz-div'

type Person = { id: string; firstName: string; lastName: string }
const MANDATE: Person = { id: 'e2e-uz-mandate', firstName: 'Testowa', lastName: 'Zleceniowa' }
const STAFF: Person = { id: 'e2e-uz-staff', firstName: 'Testowa', lastName: 'Etatowa' }
const MANDATE_LOGIN = 'uzmandate'
const STAFF_LOGIN = 'uzstaff'
const NOTICE = 'Przy umowie zlecenie nie ma nadgodzin'

function assertQaDatabase() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl?.startsWith(QA_DATABASE_PREFIX) || databaseUrl !== process.env.E2E_DATABASE_URL) {
    throw new Error(`Mandate E2E may only mutate the isolated Playwright database; received ${databaseUrl ?? 'none'}`)
  }
}

async function login(page: Page, username: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Login').fill(username)
  await page.getByLabel('Hasło').fill(password)
  await page.getByRole('button', { name: 'Zaloguj się' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

const loginAdmin = (page: Page) => login(page, process.env.ADMIN_USERNAME ?? 'admin', process.env.ADMIN_PASSWORD ?? 'ChangeMe123!')

async function withDb<T>(fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient()
  try {
    return await fn(db)
  } finally {
    await db.$disconnect()
  }
}

const overtimeLink = (page: Page) => page.locator('a[href="/hr/time-tracking/overtime"]')

test.describe('HR — contract of mandate has no overtime', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(180_000)

  test.beforeAll(async () => {
    assertQaDatabase()
    const passwordHash = await bcrypt.hash(PASSWORD, 10)
    await withDb(async (db) => {
      await db.costCenter.upsert({ where: { id: 'JAG' }, create: { id: 'JAG', name: 'Salon JAG' }, update: {} })
      await db.division.create({ data: { id: DIVISION, name: 'Oddział zleceniowy', costCenterId: 'JAG' } })
      const card = (person: Person, employmentType: string) => ({
        ...person,
        email: `${person.id}@example.test`,
        position: 'Doradca (test)',
        costCenterId: 'JAG',
        startDate: new Date('2026-01-01T00:00:00Z'),
        employmentType,
        divisionId: DIVISION,
      })
      await db.employee.createMany({ data: [card(MANDATE, 'UZ'), card(STAFF, 'UoP')] })
      // The same long Tuesday for both, stored with overtime as it would have been before the rule.
      for (const person of [MANDATE, STAFF]) {
        await db.timeEntry.create({
          data: {
            employeeId: person.id, date: new Date('2026-11-10T12:00:00Z'),
            clockIn: new Date('2026-11-10T08:00:00Z'), clockOut: new Date('2026-11-10T18:00:00Z'),
            totalMinutes: 600, breakMinutes: 0, overtimeMinutes: 120, status: 'approved',
          },
        })
      }
      const account = (username: string, person: Person) => ({
        username, email: `${username}@example.test`, name: `${person.firstName} ${person.lastName}`,
        role: 'EMPLOYEE', employeeId: person.id, passwordHash, passwordChangedAt: new Date(),
      })
      await db.user.createMany({ data: [account(MANDATE_LOGIN, MANDATE), account(STAFF_LOGIN, STAFF)] })
      // The employee's own dashboard finds the card through Employee.userId.
      for (const [username, person] of [[MANDATE_LOGIN, MANDATE], [STAFF_LOGIN, STAFF]] as const) {
        const user = await db.user.findUniqueOrThrow({ where: { username }, select: { id: true } })
        await db.employee.update({ where: { id: person.id }, data: { userId: user.id } })
      }
    })
  })

  // Specs of one Playwright run share this database: park the cards in a month no other spec uses.
  test.afterAll(async () => {
    await withDb((db) => db.employee.updateMany({
      where: { email: { startsWith: 'e2e-uz-' } },
      data: { active: false, startDate: new Date('2024-12-01T00:00:00Z'), endDate: new Date('2024-12-31T00:00:00Z') },
    }))
  })

  test('should hide the overtime link and tile from a person on a contract of mandate', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, MANDATE_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking')

    // The person types their own hours ("Moje godziny"): no clock and no overtime anywhere.
    await expect(page.getByTestId('own-hours-sheet')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('a[href="/hr/time-tracking/schedule"]').first()).toBeAttached()
    await expect(page.locator('a[href="/hr/time-tracking/clock"]')).toHaveCount(0)
    await expect(overtimeLink(page)).toHaveCount(0)
    await expect(page.locator('p.data-label', { hasText: 'Nadgodziny' })).toHaveCount(0)
  })

  test('should show a notice instead of the request form on the overtime page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, MANDATE_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking/overtime')

    await expect(page.getByText(NOTICE)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: /Złóż wniosek|Nowy wniosek/ })).toHaveCount(0)
  })

  test('should refuse an overtime request filed for a person on a contract of mandate', async ({ page }) => {
    await login(page, MANDATE_LOGIN, PASSWORD)
    const response = await page.request.post('/api/hr/overtime-requests', {
      data: { employeeId: MANDATE.id, date: '2026-11-10', minutes: 60, reason: 'Test nadgodzin zlecenia' },
    })

    expect([response.status(), await response.json()]).toEqual([409, { error: 'Osoba na umowie zlecenie nie ma nadgodzin.' }])
  })

  test('should keep the overtime link, tile and request form for an employment contract', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, STAFF_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking')

    await expect(page.locator('p.data-label', { hasText: 'Nadgodziny' })).toBeVisible({ timeout: 30_000 })
    await expect(overtimeLink(page).first()).toBeAttached()

    await page.goto('/hr/time-tracking/overtime')
    await expect(page.getByRole('button', { name: /Złóż wniosek|Nowy wniosek/ }).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(NOTICE)).toHaveCount(0)
  })

  test('should show no overtime for the mandate person and keep it for the other in the attendance report', async ({ page }) => {
    await loginAdmin(page)
    const response = await page.request.get('/api/hr/reports/attendance?month=2026-11')
    expect(response.status()).toBe(200)
    const body: { employees: Array<{ id: string; overtimeMinutes: number; tracksOvertime: boolean }> } = await response.json()
    const find = (person: Person) => body.employees.find((row) => row.id === person.id)

    expect([
      [find(MANDATE)?.overtimeMinutes, find(MANDATE)?.tracksOvertime],
      [find(STAFF)?.overtimeMinutes, find(STAFF)?.tracksOvertime],
    ]).toEqual([[0, false], [120, true]])
  })
})
