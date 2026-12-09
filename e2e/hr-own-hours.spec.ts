import { expect, test, type Page } from '@playwright/test'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '../src/generated/prisma'
import { warsawWallClockToIso as wallClock } from '../src/lib/hr/time-tracking/batch-policy'

// "Moje godziny": a person on a contract of mandate (UZ) types their own hours, the owner approves them
// and an approved day is locked for the person. Runs on the isolated, freshly migrated Playwright
// database. Every person below is synthetic test data.

const QA_DATABASE_PREFIX = 'file:/tmp/walldecor-installations-e2e-'
const PASSWORD = 'Test-OwnHours-123!'
const DIVISION = 'e2e-oh-div'

type Person = { id: string; firstName: string; lastName: string }
const MANDATE: Person = { id: 'e2e-oh-mandate', firstName: 'Godzinowa', lastName: 'Zleceniowa' }
const STAFF: Person = { id: 'e2e-oh-staff', firstName: 'Godzinowa', lastName: 'Etatowa' }
const MANDATE_LOGIN = 'ohmandate'
const STAFF_LOGIN = 'ohstaff'

const LOCKED_ERROR = 'Wpis jest zatwierdzony. Zmianę zgłoś przełożonemu.'
const FORBIDDEN_ERROR = 'Swoje godziny wpisują tylko osoby na umowie zlecenie.'

// The app works on Europe/Warsaw business dates; the person may type from the 1st of the previous month up to today.
const TODAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date())
const [YEAR, MONTH] = TODAY.split('-').map(Number)
const PREVIOUS_MONTH_FIRST = MONTH === 1
  ? `${YEAR - 1}-12-01`
  : `${YEAR}-${String(MONTH - 1).padStart(2, '0')}-01`
const TOO_OLD = MONTH <= 2
  ? `${YEAR - 1}-${String(MONTH + 10).padStart(2, '0')}-15`
  : `${YEAR}-${String(MONTH - 2).padStart(2, '0')}-15`

function assertQaDatabase() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl?.startsWith(QA_DATABASE_PREFIX) || databaseUrl !== process.env.E2E_DATABASE_URL) {
    throw new Error(`Own-hours E2E may only mutate the isolated Playwright database; received ${databaseUrl ?? 'none'}`)
  }
}

async function login(page: Page, username: string, password: string) {
  await page.goto('/login')
  await page.getByLabel('Login').fill(username)
  await page.getByLabel('Hasło').fill(password)
  await page.getByRole('button', { name: 'Zaloguj się' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? 'admin'
const loginAdmin = (page: Page) => login(page, ADMIN_USERNAME, process.env.ADMIN_PASSWORD ?? 'ChangeMe123!')

async function withDb<T>(fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient()
  try {
    return await fn(db)
  } finally {
    await db.$disconnect()
  }
}

const entryOf = (employeeId: string, day: string) => withDb((db) => db.timeEntry.findFirst({
  where: { employeeId, date: new Date(`${day}T00:00:00.000Z`) },
  select: { id: true, status: true, totalMinutes: true, breakMinutes: true, overtimeMinutes: true, approvedById: true },
}))

test.describe('HR — a person on a contract of mandate types their own hours', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(180_000)

  test.beforeAll(async () => {
    assertQaDatabase()
    const passwordHash = await bcrypt.hash(PASSWORD, 10)
    await withDb(async (db) => {
      await db.costCenter.upsert({ where: { id: 'JAG' }, create: { id: 'JAG', name: 'Salon JAG' }, update: {} })
      await db.division.create({ data: { id: DIVISION, name: 'Oddział godzinowy', costCenterId: 'JAG' } })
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
      // Accounts are linked the way /settings/users links them: through User.employeeId only.
      const account = (username: string, person: Person) => ({
        username, email: `${username}@example.test`, name: `${person.firstName} ${person.lastName}`,
        role: 'EMPLOYEE', employeeId: person.id, passwordHash, passwordChangedAt: new Date(),
      })
      await db.user.createMany({ data: [account(MANDATE_LOGIN, MANDATE), account(STAFF_LOGIN, STAFF)] })
    })
  })

  // Specs of one Playwright run share this database: remove the hours and park the cards.
  test.afterAll(async () => {
    await withDb(async (db) => {
      await db.timeEntry.deleteMany({ where: { employeeId: { in: [MANDATE.id, STAFF.id] } } })
      await db.notification.deleteMany({ where: { type: 'own_hours_pending', link: { contains: MANDATE.id } } })
      await db.employee.updateMany({
        where: { email: { startsWith: 'e2e-oh-' } },
        data: { active: false, startDate: new Date('2024-12-01T00:00:00Z'), endDate: new Date('2024-12-31T00:00:00Z') },
      })
    })
  })

  test('should let the person type today\'s hours and leave them waiting for approval', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, MANDATE_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking')

    await expect(page.getByRole('heading', { name: 'Moje godziny' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('own-hours-sheet')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('a[href="/hr/time-tracking/clock"]')).toHaveCount(0)

    await page.getByLabel(`Od ${TODAY}`, { exact: true }).fill('10:00')
    await page.getByLabel(`Do ${TODAY}`, { exact: true }).fill('16:30')
    await page.getByLabel(`Przerwa w minutach ${TODAY}`, { exact: true }).fill('30')
    await expect(page.getByTestId(`own-hours-net-${TODAY}`)).toHaveText('6h')

    await page.getByRole('button', { name: 'Zapisz godziny (1)' }).click()
    await expect(page.getByText('Godziny zapisane. Czekają na zatwierdzenie.')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId(`own-hours-row-${TODAY}`)).toHaveAttribute('data-state', 'pending')
    await expect(page.getByTestId('own-hours-pending')).toHaveText('6h')
    await expect(page.getByTestId('own-hours-approved')).toHaveText('0m')

    const saved = await entryOf(MANDATE.id, TODAY)
    expect([saved?.status, saved?.totalMinutes, saved?.breakMinutes, saved?.overtimeMinutes, saved?.approvedById])
      .toEqual(['pending', 390, 30, 0, null])
  })

  test('should tell the owner once that the hours wait for approval', async ({ page }) => {
    // Saving again before the owner has read the first notice must not raise another one.
    await login(page, MANDATE_LOGIN, PASSWORD)
    const pending = await entryOf(MANDATE.id, TODAY)
    const again = await page.request.post('/api/hr/time-tracking/batch', {
      data: {
        employeeId: MANDATE.id,
        rows: [{ entryId: pending!.id, date: TODAY, clockIn: wallClock(TODAY, '10:00'), clockOut: wallClock(TODAY, '16:30'), breakMinutes: 30 }],
      },
    })
    expect([again.status(), (await again.json()).saved.length]).toEqual([200, 1])

    const notices = await withDb(async (db) => {
      const admin = await db.user.findUniqueOrThrow({ where: { username: ADMIN_USERNAME }, select: { id: true } })
      return db.notification.findMany({
        where: { userId: admin.id, type: 'own_hours_pending', link: { contains: MANDATE.id } },
        select: { title: true, link: true, isRead: true },
      })
    })
    expect(notices).toEqual([{
      title: 'Godziny do zatwierdzenia: Godzinowa Zleceniowa',
      link: `/hr/time-tracking?view=month&mode=employee&month=${TODAY.slice(0, 7)}&employeeId=${MANDATE.id}`,
      isRead: false,
    }])

    await loginAdmin(page)
    await page.goto(notices[0].link ?? '/')
    await expect(page.getByTestId('monthly-employee-mode')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('heading', { name: 'Godzinowa Zleceniowa' })).toBeVisible()
  })

  test('should record the owner as the approver when the hours are approved in bulk', async ({ page }) => {
    const pending = await entryOf(MANDATE.id, TODAY)
    await loginAdmin(page)
    const response = await page.request.post('/api/hr/time-tracking/bulk-approve', {
      data: { ids: [pending!.id], action: 'approve' },
    })
    expect([response.status(), await response.json()]).toEqual([200, { updated: 1 }])

    const admin = await withDb((db) => db.user.findUniqueOrThrow({ where: { username: ADMIN_USERNAME }, select: { id: true } }))
    const approved = await entryOf(MANDATE.id, TODAY)
    expect([approved?.status, approved?.approvedById]).toEqual(['approved', admin.id])
  })

  test('should lock the approved day for the person on screen and in the API', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, MANDATE_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking')

    const row = page.getByTestId(`own-hours-row-${TODAY}`)
    await expect(row).toHaveAttribute('data-state', 'approved', { timeout: 30_000 })
    await expect(row.getByText('Zatwierdzone')).toBeVisible()
    await expect(page.getByLabel(`Od ${TODAY}`, { exact: true })).toBeDisabled()
    await expect(page.getByLabel(`Usuń wpis ${TODAY}`)).toHaveCount(0)
    await expect(page.getByTestId('own-hours-approved')).toHaveText('6h')

    const approved = await entryOf(MANDATE.id, TODAY)
    const update = await page.request.post('/api/hr/time-tracking/batch', {
      data: {
        employeeId: MANDATE.id,
        rows: [{ entryId: approved!.id, date: TODAY, clockIn: wallClock(TODAY, '08:00'), clockOut: wallClock(TODAY, '20:00'), breakMinutes: 0 }],
      },
    })
    expect([update.status(), await update.json()]).toEqual([200, { saved: [], failed: [{ date: TODAY, error: LOCKED_ERROR }] }])

    const removal = await page.request.delete(`/api/hr/time-tracking/${approved!.id}`)
    expect([removal.status(), await removal.json()]).toEqual([409, { error: LOCKED_ERROR }])

    const untouched = await entryOf(MANDATE.id, TODAY)
    expect([untouched?.status, untouched?.totalMinutes]).toEqual(['approved', 390])
  })

  test('should let the person correct a rejected day of the previous month and then remove it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, MANDATE_LOGIN, PASSWORD)
    const created = await page.request.post('/api/hr/time-tracking/batch', {
      data: {
        employeeId: MANDATE.id,
        rows: [{ date: PREVIOUS_MONTH_FIRST, clockIn: wallClock(PREVIOUS_MONTH_FIRST, '11:00'), clockOut: wallClock(PREVIOUS_MONTH_FIRST, '15:00'), breakMinutes: 0 }],
      },
    })
    expect(created.status()).toBe(200)
    const pending = await entryOf(MANDATE.id, PREVIOUS_MONTH_FIRST)
    await withDb((db) => db.timeEntry.update({ where: { id: pending!.id }, data: { status: 'rejected' } }))

    await page.goto('/hr/time-tracking')
    await expect(page.getByTestId('own-hours-sheet')).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Poprzedni miesiąc' }).click()
    const row = page.getByTestId(`own-hours-row-${PREVIOUS_MONTH_FIRST}`)
    await expect(row).toHaveAttribute('data-state', 'rejected', { timeout: 30_000 })

    await page.getByLabel(`Do ${PREVIOUS_MONTH_FIRST}`, { exact: true }).fill('16:00')
    await page.getByRole('button', { name: 'Zapisz godziny (1)' }).click()
    await expect(row).toHaveAttribute('data-state', 'pending', { timeout: 30_000 })
    const corrected = await entryOf(MANDATE.id, PREVIOUS_MONTH_FIRST)
    expect([corrected?.status, corrected?.totalMinutes]).toEqual(['pending', 300])

    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByLabel(`Usuń wpis ${PREVIOUS_MONTH_FIRST}`).click()
    await expect(row).toHaveAttribute('data-state', 'empty', { timeout: 30_000 })
    expect(await entryOf(MANDATE.id, PREVIOUS_MONTH_FIRST)).toBeNull()
  })

  test('should refuse hours older than the previous month', async ({ page }) => {
    await login(page, MANDATE_LOGIN, PASSWORD)
    const response = await page.request.post('/api/hr/time-tracking/batch', {
      data: {
        employeeId: MANDATE.id,
        rows: [{ date: TOO_OLD, clockIn: wallClock(TOO_OLD, '11:00'), clockOut: wallClock(TOO_OLD, '15:00'), breakMinutes: 0 }],
      },
    })

    expect([response.status(), await response.json()]).toEqual([200, {
      saved: [],
      failed: [{ date: TOO_OLD, error: 'Godziny można wpisywać od początku poprzedniego miesiąca do dzisiaj.' }],
    }])
  })

  test('should let a person on an employment contract clock in and out with an account linked by User.employeeId', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, STAFF_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking')

    await page.getByRole('button', { name: /Clock In/ }).click()
    await expect(page.getByRole('button', { name: /Clock Out/ })).toBeVisible({ timeout: 30_000 })
    const open = await withDb((db) => db.timeEntry.findFirst({ where: { employeeId: STAFF.id }, select: { clockOut: true, source: true } }))
    expect(open).toEqual({ clockOut: null, source: 'clock' })

    await page.getByRole('button', { name: /Clock Out/ }).click()
    await expect(page.getByRole('button', { name: /Clock In/ })).toBeVisible({ timeout: 30_000 })
    const closed = await withDb((db) => db.timeEntry.findFirst({ where: { employeeId: STAFF.id }, select: { clockOut: true } }))
    expect(closed?.clockOut).not.toBeNull()
  })

  test('should keep own hours closed to a person on an employment contract', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await login(page, STAFF_LOGIN, PASSWORD)
    await page.goto('/hr/time-tracking')
    // The account is linked through User.employeeId only: the dashboard and the clock still find the card.
    await expect(page.getByRole('heading', { name: 'Czas pracy' })).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('a[href="/hr/time-tracking/clock"]').first()).toBeAttached()
    await expect(page.getByRole('heading', { name: 'Moje godziny' })).toHaveCount(0)
    await expect(page.getByTestId('own-hours-sheet')).toHaveCount(0)

    const month = await page.request.get('/api/hr/time-tracking/my-hours')
    const save = await page.request.post('/api/hr/time-tracking/batch', {
      data: {
        employeeId: STAFF.id,
        rows: [{ date: TODAY, clockIn: wallClock(TODAY, '11:00'), clockOut: wallClock(TODAY, '19:00'), breakMinutes: 0 }],
      },
    })
    const other = await page.request.post('/api/hr/time-tracking/batch', {
      data: {
        employeeId: MANDATE.id,
        rows: [{ date: TODAY, clockIn: wallClock(TODAY, '11:00'), clockOut: wallClock(TODAY, '19:00'), breakMinutes: 0 }],
      },
    })

    expect([
      [month.status(), await month.json()],
      [save.status(), await save.json()],
      [other.status(), await other.json()],
    ]).toEqual([
      [403, { error: FORBIDDEN_ERROR }],
      [403, { error: FORBIDDEN_ERROR }],
      [403, { error: 'Forbidden' }],
    ])
  })
})
