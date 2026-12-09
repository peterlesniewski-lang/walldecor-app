// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import type { Session } from 'next-auth'
import { PrismaClient } from '@/generated/prisma'

// People on umowa zlecenie (employment type UZ) have no overtime (owner decision, 2026-12-09). The HR
// reports read time entries whose stored overtimeMinutes may be non-zero from before the rule, so
// every report has to neutralise them when reading. Three cards with IDENTICAL entries are compared:
// UoP, UZ and a card with an empty employment type (which keeps overtime).
// Fresh database built from the real migration chain; every person is synthetic.

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
const pdfTables: Array<{ body: string[][] }> = []
vi.mock('jspdf-autotable', () => ({
  default: (_doc: unknown, options: { body: string[][] }) => { pdfTables.push(options) },
}))
const mockSession = vi.mocked(getServerSession)

const workspace = process.cwd()
// Resolved the way Node resolves packages, so the suite also runs in a git worktree that borrows
// node_modules from the main checkout.
const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js')
const directory = mkdtempSync(path.join(tmpdir(), 'walldecor-overtime-eligibility-'))
const databaseUrl = `file:${path.join(directory, 'overtime-eligibility.db')}`

const UOP = { id: 'emp-uop', lastName: 'Etatowy' }
const MANDATE = { id: 'emp-uz', lastName: 'Zleceniowy' }
const BLANK = { id: 'emp-blank', lastName: 'Bezumowny' }
const MANAGER = { id: 'emp-manager', lastName: 'Kierowniczy' }
const MONTH = '2026-11'
const TUESDAY = '2026-11-10'
const SATURDAY = '2026-11-14'
const DASH = '—'

type Handler = (req: NextRequest) => Promise<Response>
type Who = 'ADMIN' | 'MANAGER'

let prisma: PrismaClient
const routes: Record<string, Handler> = {}

function as(who: Who) {
  mockSession.mockResolvedValue(
    who === 'ADMIN'
      ? ({ user: { id: 'admin-1', role: 'ADMIN', employeeId: null } } as Session)
      : ({ user: { id: 'manager-user', role: 'MANAGER', employeeId: MANAGER.id } } as Session)
  )
}

async function call(name: string, url: string): Promise<Response> {
  const handler = routes[name]
  if (!handler) throw new Error(`No handler for ${name}`)
  const res = await handler(new NextRequest(`http://localhost${url}`))
  expect(res.status, `${name} ${url}`).toBe(200)
  return res
}

async function json<T>(name: string, url: string): Promise<T> {
  return (await call(name, url)).json() as Promise<T>
}

/** CSV as rows of cells (no cell in these fixtures contains a comma), BOM removed. */
async function csv(url: string): Promise<string[][]> {
  const text = (await (await call('export', url)).text()).replace(/^﻿/, '')
  return text.split('\r\n').map((line) => line.split(','))
}

function csvRowOf(rows: string[][], lastName: string): string[] | undefined {
  return rows.find((row) => row[0]?.includes(lastName))
}

type AttendanceRow = { id: string; totalMinutes: number; netMinutes: number; overtimeMinutes: number; tracksOvertime: boolean }
type OvertimeRow = { employee: { id: string }; totalOvertimeMinutes: number }
type Timecard = {
  tracksOvertime: boolean
  entries: Array<{ date: string; overtimeMinutes: number; netMinutes: number }>
  summary: { overtimeMinutes: number; netMinutes: number; totalDays: number }
}

const attendance = async () =>
  (await json<{ employees: AttendanceRow[] }>('attendance', `/api/hr/reports/attendance?month=${MONTH}`)).employees
const overtime = () => json<OvertimeRow[]>('overtime', `/api/hr/reports/overtime?month=${MONTH}`)
const timecard = (id: string) => json<Timecard>('timecard', `/api/hr/reports/timecard?month=${MONTH}&employeeId=${id}`)

async function pdfRowOf(lastName: string): Promise<string[] | undefined> {
  pdfTables.length = 0
  await call('pdf', `/api/hr/reports/monthly-pdf?month=${MONTH}`)
  return pdfTables.flatMap((table) => table.body).find((row) => row[0]?.includes(lastName))
}

beforeAll(async () => {
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: workspace,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    timeout: 120_000,
  })
  expect(result.status, result.stderr || result.stdout).toBe(0)

  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
  vi.resetModules()
  vi.doMock('@/lib/prisma', () => ({ prisma }))
  routes.attendance = (await import('@/app/api/hr/reports/attendance/route')).GET
  routes.overtime = (await import('@/app/api/hr/reports/overtime/route')).GET
  routes.timecard = (await import('@/app/api/hr/reports/timecard/route')).GET
  routes.export = (await import('@/app/api/hr/reports/export/route')).GET
  routes.pdf = (await import('@/app/api/hr/reports/monthly-pdf/route')).GET

  await prisma.costCenter.createMany({ data: [{ id: 'JAG', name: 'Salon testowy JAG' }] })
  await prisma.division.create({ data: { id: 'div-1', name: 'Oddzial testowy A', costCenterId: 'JAG' } })

  const person = (p: { id: string; lastName: string }, employmentType: string | null) => ({
    id: p.id,
    firstName: 'Testowy',
    lastName: p.lastName,
    email: `${p.id}@example.test`,
    position: 'Doradca (test)',
    costCenterId: 'JAG',
    startDate: new Date('2025-01-01T00:00:00Z'),
    employmentType,
    divisionId: 'div-1',
  })
  await prisma.employee.createMany({
    data: [person(UOP, 'UoP'), person(MANDATE, 'UZ'), person(BLANK, null), person(MANAGER, 'UoP')],
  })
  await prisma.user.createMany({
    data: [
      { id: 'admin-1', name: 'Admin Testowy', email: 'admin@example.test', role: 'ADMIN', passwordHash: 'test-only' },
      { id: 'manager-user', name: 'Kierownik Testowy', email: 'manager@example.test', role: 'MANAGER', passwordHash: 'test-only', employeeId: MANAGER.id },
    ],
  })

  // The same month for everybody: a 9-hour Tuesday with 1 h of stored overtime and a 3-hour Saturday
  // stored fully as overtime — exactly what the entries of a UZ person looked like before the rule.
  const noon = (day: string) => new Date(`${day}T12:00:00Z`)
  for (const p of [UOP, MANDATE, BLANK]) {
    await prisma.timeEntry.create({
      data: {
        employeeId: p.id,
        date: noon(TUESDAY),
        clockIn: new Date(`${TUESDAY}T09:00:00Z`),
        clockOut: new Date(`${TUESDAY}T18:00:00Z`),
        totalMinutes: 540,
        breakMinutes: 30,
        overtimeMinutes: 60,
        status: 'approved',
      },
    })
    await prisma.timeEntry.create({
      data: {
        employeeId: p.id,
        date: noon(SATURDAY),
        clockIn: new Date(`${SATURDAY}T10:00:00Z`),
        clockOut: new Date(`${SATURDAY}T13:00:00Z`),
        totalMinutes: 180,
        breakMinutes: 0,
        overtimeMinutes: 180,
        status: 'approved',
      },
    })
    await prisma.overtimeRequest.create({ data: { employeeId: p.id, date: noon(TUESDAY), minutes: 60, reason: 'Test', status: 'pending' } })
  }
}, 180_000)

afterAll(async () => {
  await prisma?.$disconnect()
})

describe('overtime report (GET /api/hr/reports/overtime)', () => {
  for (const who of ['ADMIN', 'MANAGER'] as const) {
    it(`should not list a person on umowa zlecenie (${who})`, async () => {
      as(who)
      expect((await overtime()).map((row) => row.employee.id)).not.toContain(MANDATE.id)
    })

    it(`should still list a UoP person and a card without an employment type (${who})`, async () => {
      as(who)
      expect((await overtime()).map((row) => row.employee.id)).toEqual(expect.arrayContaining([UOP.id, BLANK.id]))
    })
  }

  it('should keep the stored overtime total of a UoP person', async () => {
    as('ADMIN')
    expect((await overtime()).find((row) => row.employee.id === UOP.id)?.totalOvertimeMinutes).toBe(240)
  })
})

describe('overtime CSV (GET /api/hr/reports/export?type=overtime)', () => {
  for (const who of ['ADMIN', 'MANAGER'] as const) {
    it(`should not list a person on umowa zlecenie (${who})`, async () => {
      as(who)
      expect(csvRowOf(await csv(`/api/hr/reports/export?type=overtime&month=${MONTH}`), MANDATE.lastName)).toBeUndefined()
    })
  }

  it('should still list a UoP person with the stored overtime', async () => {
    as('ADMIN')
    expect(csvRowOf(await csv(`/api/hr/reports/export?type=overtime&month=${MONTH}`), UOP.lastName)?.[1]).toBe('4:00')
  })

  it('should still list a card without an employment type', async () => {
    as('ADMIN')
    expect(csvRowOf(await csv(`/api/hr/reports/export?type=overtime&month=${MONTH}`), BLANK.lastName)?.[1]).toBe('4:00')
  })
})

describe('attendance report (GET /api/hr/reports/attendance)', () => {
  it('should keep a person on umowa zlecenie on the list with all worked hours', async () => {
    as('ADMIN')
    const row = (await attendance()).find((r) => r.id === MANDATE.id)
    expect(row).toMatchObject({ totalMinutes: 720, netMinutes: 690 })
  })

  it('should report 0 overtime for a person on umowa zlecenie although the stored value is non-zero', async () => {
    as('ADMIN')
    expect((await attendance()).find((r) => r.id === MANDATE.id)?.overtimeMinutes).toBe(0)
  })

  it('should flag a person on umowa zlecenie as not tracking overtime', async () => {
    as('ADMIN')
    expect((await attendance()).find((r) => r.id === MANDATE.id)?.tracksOvertime).toBe(false)
  })

  it('should keep the stored overtime of a UoP person', async () => {
    as('ADMIN')
    expect((await attendance()).find((r) => r.id === UOP.id)).toMatchObject({ overtimeMinutes: 240, tracksOvertime: true })
  })

  it('should keep the stored overtime of a card without an employment type', async () => {
    as('ADMIN')
    expect((await attendance()).find((r) => r.id === BLANK.id)).toMatchObject({ overtimeMinutes: 240, tracksOvertime: true })
  })

  it('should show a person on umowa zlecenie to the manager of the division too', async () => {
    as('MANAGER')
    expect((await attendance()).find((r) => r.id === MANDATE.id)?.overtimeMinutes).toBe(0)
  })

  it('should leave the stored overtime of a person on umowa zlecenie untouched in the database', async () => {
    as('ADMIN')
    await attendance()
    const stored = await prisma.timeEntry.aggregate({ where: { employeeId: MANDATE.id }, _sum: { overtimeMinutes: true } })
    expect(stored._sum.overtimeMinutes).toBe(240)
  })
})

describe('attendance CSV (GET /api/hr/reports/export?type=attendance)', () => {
  // Columns: Pracownik, Oddział, Dni obecności, Godziny brutto, Netto, Nadgodziny, Nieobecności
  const read = () => csv(`/api/hr/reports/export?type=attendance&month=${MONTH}`)

  it('should keep the hours of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect(csvRowOf(await read(), MANDATE.lastName)?.slice(2, 5)).toEqual(['2', '12:00', '11:30'])
  })

  it('should put a dash in the overtime cell of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect(csvRowOf(await read(), MANDATE.lastName)?.[5]).toBe(DASH)
  })

  it('should keep the overtime cell of a UoP person', async () => {
    as('ADMIN')
    expect(csvRowOf(await read(), UOP.lastName)?.[5]).toBe('4:00')
  })

  it('should keep the overtime cell of a card without an employment type', async () => {
    as('ADMIN')
    expect(csvRowOf(await read(), BLANK.lastName)?.[5]).toBe('4:00')
  })
})

describe('timecard (GET /api/hr/reports/timecard)', () => {
  it('should flag a person on umowa zlecenie as not tracking overtime', async () => {
    as('ADMIN')
    expect((await timecard(MANDATE.id)).tracksOvertime).toBe(false)
  })

  it('should report 0 overtime on every entry of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect((await timecard(MANDATE.id)).entries.map((entry) => entry.overtimeMinutes)).toEqual([0, 0])
  })

  it('should report 0 overtime in the total of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect((await timecard(MANDATE.id)).summary.overtimeMinutes).toBe(0)
  })

  it('should keep the worked hours of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect((await timecard(MANDATE.id)).summary).toMatchObject({ totalDays: 2, netMinutes: 690 })
  })

  it('should keep overtime per entry and in total for a UoP person', async () => {
    as('ADMIN')
    const card = await timecard(UOP.id)
    expect({ flag: card.tracksOvertime, entries: card.entries.map((entry) => entry.overtimeMinutes), total: card.summary.overtimeMinutes })
      .toEqual({ flag: true, entries: [60, 180], total: 240 })
  })

  it('should keep overtime for a card without an employment type', async () => {
    as('ADMIN')
    const card = await timecard(BLANK.id)
    expect({ flag: card.tracksOvertime, total: card.summary.overtimeMinutes }).toEqual({ flag: true, total: 240 })
  })
})

describe('timecard CSV (GET /api/hr/reports/export?type=timecard)', () => {
  // Columns: Data, Wejście, Wyjście, Czas brutto, Przerwy, Netto, Nadgodziny, Status, Projekt, Notatki
  const read = (id: string) => csv(`/api/hr/reports/export?type=timecard&month=${MONTH}&employeeId=${id}`)

  it('should put a dash in every overtime cell of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect((await read(MANDATE.id)).slice(1).map((row) => row[6])).toEqual([DASH, DASH])
  })

  it('should keep the net hours of a person on umowa zlecenie', async () => {
    as('ADMIN')
    expect((await read(MANDATE.id)).slice(1).map((row) => row[5])).toEqual(['8:30', '3:00'])
  })

  it('should keep the overtime cells of a UoP person', async () => {
    as('ADMIN')
    expect((await read(UOP.id)).slice(1).map((row) => row[6])).toEqual(['1:00', '3:00'])
  })

  it('should keep the overtime cells of a card without an employment type', async () => {
    as('ADMIN')
    expect((await read(BLANK.id)).slice(1).map((row) => row[6])).toEqual(['1:00', '3:00'])
  })
})

describe('monthly PDF, table of all people (GET /api/hr/reports/monthly-pdf)', () => {
  // Columns: Pracownik, Godz. standardowe, Nadgodziny, Dni urlopu
  it('should count the Saturday of a person on umowa zlecenie as standard hours and show a dash for overtime', async () => {
    as('ADMIN')
    expect((await pdfRowOf(MANDATE.lastName))?.slice(1, 3)).toEqual(['12h', DASH])
  })

  it('should keep Saturday as overtime for a UoP person', async () => {
    as('ADMIN')
    expect((await pdfRowOf(UOP.lastName))?.slice(1, 3)).toEqual(['9h', '4h'])
  })

  it('should keep Saturday as overtime for a card without an employment type', async () => {
    as('ADMIN')
    expect((await pdfRowOf(BLANK.lastName))?.slice(1, 3)).toEqual(['9h', '4h'])
  })
})
