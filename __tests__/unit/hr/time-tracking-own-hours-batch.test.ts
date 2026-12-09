import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { Session } from 'next-auth'
import type { PrismaClient } from '@/generated/prisma'
import { createTimeEntryBatchHandler } from '@/app/api/hr/time-tracking/batch/handler'
import {
  OWN_HOURS_FORBIDDEN_ERROR,
  OWN_HOURS_LOCKED_ERROR,
  OWN_HOURS_WINDOW_ERROR,
} from '@/lib/hr/own-hours'

// The handler takes its collaborators as dependencies, so nothing here touches the real database.
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/hr/hr-settings', () => ({ getHrSettings: vi.fn() }))

const employeeFindUnique = vi.fn()
const timeEntryFindMany = vi.fn()
const timeRuleFindFirst = vi.fn()
const transaction = vi.fn()
const txCreate = vi.fn()
const txUpdate = vi.fn()
const txUpdateMany = vi.fn()
const txLeaveFindMany = vi.fn()
const userFindMany = vi.fn()
const notificationFindMany = vi.fn()
const notificationCreateMany = vi.fn()
const getSession = vi.fn<() => Promise<Session | null>>()
const getHrSettings = vi.fn()

const POST = createTimeEntryBatchHandler({
  prisma: {
    employee: { findUnique: employeeFindUnique },
    timeEntry: { findMany: timeEntryFindMany },
    timeTrackingRule: { findFirst: timeRuleFindFirst },
    user: { findMany: userFindMany },
    notification: { findMany: notificationFindMany, createMany: notificationCreateMany },
    $transaction: transaction,
  } as unknown as PrismaClient,
  getSession,
  getHrSettings,
})

type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'INSTALLER'

function session(role: Role, employeeId: string | null = null): Session {
  return {
    user: {
      id: `${role.toLowerCase()}-user`,
      name: role,
      email: `${role.toLowerCase()}@test.pl`,
      role,
      employeeId,
    },
    expires: '',
  } as Session
}

function card(overrides: Record<string, unknown> = {}) {
  return {
    id: 'employee-1', firstName: 'Anna', lastName: 'Testowa',
    divisionId: 'JAG', active: true, employmentType: 'UZ', ...overrides,
  }
}

function row(date: string, overrides: Record<string, unknown> = {}) {
  return {
    date,
    clockIn: `${date}T08:00:00.000Z`,
    clockOut: `${date}T16:00:00.000Z`,
    breakMinutes: 30,
    ...overrides,
  }
}

function existingEntry(date: string, status: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 'entry-1',
    employeeId: 'employee-1',
    date: new Date(`${date}T00:00:00.000Z`),
    status,
    ...overrides,
  }
}

function request(rows: Array<Record<string, unknown>>, employeeId = 'employee-1') {
  return new NextRequest('http://localhost/api/hr/time-tracking/batch', {
    method: 'POST',
    body: JSON.stringify({ employeeId, rows }),
  })
}

/** Sets "now"; the handler derives today from it as a Europe/Warsaw business date. */
function setNow(iso: string) {
  vi.setSystemTime(new Date(iso))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  // Wednesday 9 December 2026, 13:00 in Warsaw: the window is 2026-11-01 … 2026-12-09.
  setNow('2026-12-09T12:00:00.000Z')

  getSession.mockResolvedValue(session('EMPLOYEE', 'employee-1'))
  employeeFindUnique.mockResolvedValue(card())
  timeEntryFindMany.mockResolvedValue([])
  timeRuleFindFirst.mockResolvedValue(null)
  getHrSettings.mockResolvedValue({
    saturdayWorkable: true,
    standardClockIn: '11:00',
    standardClockOut: '19:00',
    overtimeThresholdMinutes: 480,
  })
  txLeaveFindMany.mockResolvedValue([])
  userFindMany.mockResolvedValue([{ id: 'owner-1' }])
  notificationFindMany.mockResolvedValue([])
  notificationCreateMany.mockResolvedValue({ count: 1 })
  txCreate.mockImplementation(async ({ data }: { data: { date: Date } }) => ({
    id: `created-${data.date.toISOString().slice(0, 10)}`,
  }))
  txUpdate.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id }))
  txUpdateMany.mockResolvedValue({ count: 1 })
  transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback({
      timeEntry: { create: txCreate, update: txUpdate, updateMany: txUpdateMany },
      leaveRequestNew: { findMany: txLeaveFindMany },
    })
  )
})

afterEach(() => {
  vi.useRealTimers()
})

describe('POST /api/hr/time-tracking/batch — own hours (contract of mandate)', () => {
  describe('who may save their own hours', () => {
    it('should reject a request without a session', async () => {
      getSession.mockResolvedValue(null)

      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(401)
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should let a person on a contract of mandate save a row on their own card', async () => {
      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-08', entryId: 'created-2026-12-08' }],
        failed: [],
      })
    })

    it('should answer a plain Forbidden for somebody else\'s card', async () => {
      employeeFindUnique.mockResolvedValue(card({ id: 'employee-2' }))

      const response = await POST(request([row('2026-12-08')], 'employee-2'))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'Forbidden' })
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should answer a plain Forbidden when the target card does not exist', async () => {
      employeeFindUnique.mockResolvedValue(null)

      const response = await POST(request([row('2026-12-08')], 'missing-employee'))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'Forbidden' })
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should answer a plain Forbidden when the account has no employee card', async () => {
      getSession.mockResolvedValue(session('EMPLOYEE', null))

      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'Forbidden' })
      expect(transaction).not.toHaveBeenCalled()
    })

    it.each(['UoP', 'UoD', 'B2B', 'Zarząd'])(
      'should refuse an own card with employment type %s',
      async (employmentType) => {
        employeeFindUnique.mockResolvedValue(card({ employmentType }))

        const response = await POST(request([row('2026-12-08')]))

        expect(response.status).toBe(403)
        expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
        expect(transaction).not.toHaveBeenCalled()
      }
    )

    it('should refuse an own card without an employment type', async () => {
      employeeFindUnique.mockResolvedValue(card({ employmentType: null }))

      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should refuse an inactive own card on a contract of mandate', async () => {
      employeeFindUnique.mockResolvedValue(card({ active: false }))

      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should not look at any time entry before the card has been accepted', async () => {
      employeeFindUnique.mockResolvedValue(card({ employmentType: 'UoP' }))

      await POST(request([row('2026-12-08')]))

      expect(timeEntryFindMany).not.toHaveBeenCalled()
    })

    it('should keep rejecting roles other than ADMIN, MANAGER and EMPLOYEE', async () => {
      getSession.mockResolvedValue(session('INSTALLER', 'employee-1'))

      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(403)
      expect(employeeFindUnique).not.toHaveBeenCalled()
    })
  })

  describe('window of days (first day of the previous month … today)', () => {
    it('should save a row dated today', async () => {
      const response = await POST(request([row('2026-12-09')]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-09', entryId: 'created-2026-12-09' }],
        failed: [],
      })
    })

    it('should fail a row dated tomorrow', async () => {
      const response = await POST(request([row('2026-12-10')]))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-12-10', error: OWN_HOURS_WINDOW_ERROR }],
      })
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should save a row dated the first day of the previous month', async () => {
      const response = await POST(request([row('2026-11-01')]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-11-01', entryId: 'created-2026-11-01' }],
        failed: [],
      })
    })

    it('should fail a row dated the last day of the month before the previous one', async () => {
      const response = await POST(request([row('2026-10-31')]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-10-31', error: OWN_HOURS_WINDOW_ERROR }],
      })
      expect(transaction).not.toHaveBeenCalled()
    })

    it('should save 1 December of the previous year when today is 15 January', async () => {
      setNow('2027-01-15T12:00:00.000Z')

      const response = await POST(request([row('2026-12-01')]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-01', entryId: 'created-2026-12-01' }],
        failed: [],
      })
    })

    it('should fail 30 November of the previous year when today is 15 January', async () => {
      setNow('2027-01-15T12:00:00.000Z')

      const response = await POST(request([row('2026-11-30')]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-11-30', error: OWN_HOURS_WINDOW_ERROR }],
      })
    })

    it('should take today from the Warsaw date when UTC is still on the previous day', async () => {
      // 23:30 UTC on 9 December is already 00:30 on 10 December in Warsaw.
      setNow('2026-12-09T23:30:00.000Z')

      const response = await POST(request([row('2026-12-10', {
        clockIn: '2026-12-09T23:05:00.000Z',
        clockOut: '2026-12-09T23:25:00.000Z',
        breakMinutes: 0,
      })]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-10', entryId: 'created-2026-12-10' }],
        failed: [],
      })
    })

    it('should save the rows inside the window and fail the ones outside it in one request', async () => {
      const response = await POST(request([
        row('2026-10-31'),
        row('2026-11-30'),
        row('2026-12-10'),
      ]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-11-30', entryId: 'created-2026-11-30' }],
        failed: [
          { date: '2026-10-31', error: OWN_HOURS_WINDOW_ERROR },
          { date: '2026-12-10', error: OWN_HOURS_WINDOW_ERROR },
        ],
      })
      expect(txCreate).toHaveBeenCalledTimes(1)
    })

    it('should not change an existing entry referenced by a row outside the window', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-10-31', 'pending')])

      const response = await POST(request([row('2026-10-31', { entryId: 'entry-1' })]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-10-31', error: OWN_HOURS_WINDOW_ERROR }],
      })
      expect(txUpdateMany).not.toHaveBeenCalled()
    })
  })

  describe('approved entries are locked for their owner', () => {
    it('should fail a row that references an approved entry', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      const response = await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-12-08', error: OWN_HOURS_LOCKED_ERROR }],
      })
    })

    it('should leave an approved entry untouched', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(transaction).not.toHaveBeenCalled()
      expect(txUpdateMany).not.toHaveBeenCalled()
      expect(txUpdate).not.toHaveBeenCalled()
    })

    it('should fail the row when the entry is approved between the check and the write', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'pending')])
      txUpdateMany.mockResolvedValue({ count: 0 })

      const response = await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-12-08', error: OWN_HOURS_LOCKED_ERROR }],
      })
    })

    it('should not create a second entry on a day that already has an approved one', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      const response = await POST(request([row('2026-12-08')]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-12-08', error: 'Wpis dla tego pracownika i dnia już istnieje' }],
      })
      expect(txCreate).not.toHaveBeenCalled()
    })

    it('should still save the other rows of a request that touches an approved entry', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      const response = await POST(request([
        row('2026-12-08', { entryId: 'entry-1' }),
        row('2026-12-07'),
      ]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-07', entryId: 'created-2026-12-07' }],
        failed: [{ date: '2026-12-08', error: OWN_HOURS_LOCKED_ERROR }],
      })
    })
  })

  describe('correcting an entry that is not approved', () => {
    it('should save a correction of a pending entry', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'pending')])

      const response = await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-08', entryId: 'entry-1' }],
        failed: [],
      })
    })

    it('should write the corrected hours of a pending entry as pending with no approver', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'pending')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(txUpdateMany).toHaveBeenCalledWith({
        where: { id: 'entry-1', employeeId: 'employee-1', status: { not: 'approved' } },
        data: {
          date: new Date('2026-12-08T00:00:00.000Z'),
          clockIn: new Date('2026-12-08T08:00:00.000Z'),
          clockOut: new Date('2026-12-08T16:00:00.000Z'),
          totalMinutes: 480,
          breakMinutes: 30,
          overtimeMinutes: 0,
          source: 'bulk',
          status: 'pending',
          approvedById: null,
        },
      })
    })

    it('should save a correction of a rejected entry', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'rejected')])

      const response = await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-08', entryId: 'entry-1' }],
        failed: [],
      })
    })

    it('should send a corrected rejected entry back to pending with no approver', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'rejected')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(txUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ status: 'pending', approvedById: null }),
      }))
    })

    it('should never use the unconditional update for an own-hours correction', async () => {
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'pending')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(txUpdate).not.toHaveBeenCalled()
    })

    it('should refuse to correct an entry that belongs to another card', async () => {
      timeEntryFindMany.mockResolvedValue([
        existingEntry('2026-12-08', 'pending', { id: 'entry-other', employeeId: 'employee-2' }),
      ])

      const response = await POST(request([row('2026-12-08', { entryId: 'entry-other' })]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{
          date: '2026-12-08',
          error: 'Wpis nie istnieje lub nie należy do wybranego pracownika',
        }],
      })
      expect(txUpdateMany).not.toHaveBeenCalled()
    })
  })

  describe('typing a new row', () => {
    it('should create the row as pending', async () => {
      await POST(request([row('2026-12-08')]))

      expect(txCreate).toHaveBeenCalledWith({
        data: {
          employeeId: 'employee-1',
          date: new Date('2026-12-08T00:00:00.000Z'),
          clockIn: new Date('2026-12-08T08:00:00.000Z'),
          clockOut: new Date('2026-12-08T16:00:00.000Z'),
          totalMinutes: 480,
          breakMinutes: 30,
          overtimeMinutes: 0,
          source: 'bulk',
          status: 'pending',
        },
        select: { id: true },
      })
    })

    it('should store no overtime for a Saturday (5 December 2026)', async () => {
      await POST(request([row('2026-12-05')]))

      expect(txCreate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ totalMinutes: 480, breakMinutes: 30, overtimeMinutes: 0 }),
      }))
    })

    it('should store no overtime for a weekday above the daily threshold', async () => {
      await POST(request([row('2026-12-08', {
        clockOut: '2026-12-08T19:00:00.000Z',
        breakMinutes: 0,
      })]))

      expect(txCreate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ totalMinutes: 660, overtimeMinutes: 0 }),
      }))
    })

    it('should still be blocked by an approved leave on that day', async () => {
      txLeaveFindMany.mockResolvedValue([{
        startDate: new Date('2026-12-08T00:00:00.000Z'),
        endDate: new Date('2026-12-08T00:00:00.000Z'),
        isRemoteWork: false,
        isDelegation: false,
      }])

      const response = await POST(request([row('2026-12-08')]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{
          date: '2026-12-08',
          error: 'Zatwierdzony urlop blokuje utworzenie wpisu dla tego dnia',
        }],
      })
    })

    it('should report a row whose clock-out is before the clock-in as invalid, not as out of window', async () => {
      const response = await POST(request([row('2026-12-10', {
        clockIn: '2026-12-10T16:00:00.000Z',
        clockOut: '2026-12-10T08:00:00.000Z',
      })]))

      expect(await response.json()).toEqual({
        saved: [],
        failed: [{ date: '2026-12-10', error: 'Godzina wyjścia musi być późniejsza niż wejścia' }],
      })
    })
  })

  describe('ADMIN and MANAGER keep their behaviour', () => {
    it('should let an ADMIN correct an approved entry of a person on a contract of mandate', async () => {
      getSession.mockResolvedValue(session('ADMIN'))
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      const response = await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-08', entryId: 'entry-1' }],
        failed: [],
      })
    })

    it('should keep an entry approved when an ADMIN corrects it (status and approver are not written)', async () => {
      getSession.mockResolvedValue(session('ADMIN'))
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(txUpdate).toHaveBeenCalledWith({
        where: { id: 'entry-1' },
        data: {
          date: new Date('2026-12-08T00:00:00.000Z'),
          clockIn: new Date('2026-12-08T08:00:00.000Z'),
          clockOut: new Date('2026-12-08T16:00:00.000Z'),
          totalMinutes: 480,
          breakMinutes: 30,
          overtimeMinutes: 0,
          source: 'bulk',
        },
        select: { id: true },
      })
    })

    it('should not route an ADMIN correction through the own-hours conditional update', async () => {
      getSession.mockResolvedValue(session('ADMIN'))
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(txUpdateMany).not.toHaveBeenCalled()
    })

    it('should let an ADMIN save a day older than the own-hours window', async () => {
      getSession.mockResolvedValue(session('ADMIN'))

      const response = await POST(request([row('2026-07-02')]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-07-02', entryId: 'created-2026-07-02' }],
        failed: [],
      })
    })

    it('should let an ADMIN save a future day', async () => {
      getSession.mockResolvedValue(session('ADMIN'))

      const response = await POST(request([row('2026-12-20')]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-12-20', entryId: 'created-2026-12-20' }],
        failed: [],
      })
    })

    it('should let an ADMIN save hours for a card that is not on a contract of mandate', async () => {
      getSession.mockResolvedValue(session('ADMIN'))
      employeeFindUnique.mockResolvedValue(card({ employmentType: 'UoP' }))

      const response = await POST(request([row('2026-12-08')]))

      expect(response.status).toBe(200)
      expect(txCreate).toHaveBeenCalledTimes(1)
    })

    it('should let a MANAGER save a day outside the window for a person in their division', async () => {
      getSession.mockResolvedValue(session('MANAGER', 'manager-1'))
      employeeFindUnique
        .mockResolvedValueOnce(card())
        .mockResolvedValueOnce({ id: 'manager-1', divisionId: 'JAG', active: true })

      const response = await POST(request([row('2026-07-02')]))

      expect(await response.json()).toEqual({
        saved: [{ date: '2026-07-02', entryId: 'created-2026-07-02' }],
        failed: [],
      })
    })

    it('should let a MANAGER correct an approved entry without resetting its status', async () => {
      getSession.mockResolvedValue(session('MANAGER', 'manager-1'))
      employeeFindUnique
        .mockResolvedValueOnce(card())
        .mockResolvedValueOnce({ id: 'manager-1', divisionId: 'JAG', active: true })
      timeEntryFindMany.mockResolvedValue([existingEntry('2026-12-08', 'approved')])

      await POST(request([row('2026-12-08', { entryId: 'entry-1' })]))

      expect(txUpdate.mock.calls[0][0].data).not.toHaveProperty('status')
    })
  })

  describe('telling the owner that hours wait for approval', () => {
    it('should notify the owner when the person saves their own hours', async () => {
      await POST(request([row('2026-12-08')]))

      expect(notificationCreateMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({
          userId: 'owner-1',
          type: 'own_hours_pending',
          title: 'Godziny do zatwierdzenia: Anna Testowa',
          link: '/hr/time-tracking?view=month&mode=employee&month=2026-12&employeeId=employee-1',
        })],
      })
    })

    it('should not notify the owner when no row was saved', async () => {
      await POST(request([row('2026-12-10')]))

      expect(notificationCreateMany).not.toHaveBeenCalled()
    })

    it('should not notify anybody when the ADMIN types the hours', async () => {
      getSession.mockResolvedValue(session('ADMIN'))

      await POST(request([row('2026-12-08')]))

      expect(userFindMany).not.toHaveBeenCalled()
    })

    it('should still report the hours as saved when the notice cannot be created', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      notificationCreateMany.mockRejectedValue(new Error('database is locked'))

      const response = await POST(request([row('2026-12-08')]))

      expect([response.status, await response.json()]).toEqual([
        200,
        { saved: [{ date: '2026-12-08', entryId: 'created-2026-12-08' }], failed: [] },
      ])
      consoleError.mockRestore()
    })
  })
})
