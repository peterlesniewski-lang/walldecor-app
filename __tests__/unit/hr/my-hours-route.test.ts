import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { loadTimeTrackingRange } from '@/lib/hr/time-tracking/range-loader'
import type { TimeTrackingDayEntry, TimeTrackingRangeData } from '@/lib/hr/time-tracking/types'
import { OWN_HOURS_FORBIDDEN_ERROR } from '@/lib/hr/own-hours'
import { GET } from '@/app/api/hr/time-tracking/my-hours/route'

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  authOptions: {},
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: {
      findUnique: vi.fn(),
    },
  },
}))

vi.mock('@/lib/hr/time-tracking/range-loader', () => ({
  loadTimeTrackingRange: vi.fn(),
}))

const mockGetServerSession = vi.mocked(getServerSession)
const mockEmployeeFindUnique = vi.mocked(prisma.employee.findUnique)
const mockLoadRange = vi.mocked(loadTimeTrackingRange)

type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE'

function session(role: Role, employeeId: string | null = null) {
  return {
    user: {
      id: `${role.toLowerCase()}-user`,
      name: role,
      email: `${role.toLowerCase()}@test.pl`,
      role,
      employeeId,
    },
    expires: '',
  }
}

function card(overrides: Record<string, unknown> = {}) {
  return { id: 'employee-1', active: true, employmentType: 'UZ', ...overrides }
}

function request(query = '') {
  const suffix = query ? `?${query}` : ''
  return new NextRequest(`http://localhost/api/hr/time-tracking/my-hours${suffix}`)
}

function entry(
  status: string,
  totalMinutes: number | null,
  breakMinutes: number | null,
  overrides: Partial<TimeTrackingDayEntry> = {}
): TimeTrackingDayEntry {
  return {
    id: `entry-${Math.random().toString(36).slice(2)}`,
    clockIn: '2026-11-02T08:00:00.000Z',
    clockOut: '2026-11-02T16:00:00.000Z',
    totalMinutes,
    breakMinutes,
    status,
    ...overrides,
  }
}

function rangeData(entries: Record<string, TimeTrackingDayEntry>): TimeTrackingRangeData {
  return {
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    days: ['2026-11-01', '2026-11-02', '2026-11-30'],
    employees: [{
      id: 'employee-1',
      firstName: 'Anna',
      lastName: 'Kowalska',
      divisionId: 'JAG',
      divisionName: 'Jagiellonska',
      avatarUrl: null,
      tracksOvertime: false,
      entries,
    }],
    dailyTotals: {},
    holidays: [{ date: '2026-11-11', name: 'Swieto Niepodleglosci', divisionId: null }],
    saturdayWorkable: true,
    standardClockIn: '11:00',
    standardClockOut: '19:00',
  }
}

async function totalsFor(entries: Record<string, TimeTrackingDayEntry>) {
  mockLoadRange.mockResolvedValue(rangeData(entries))
  const response = await GET(request('month=2026-11'))
  return (await response.json()).totals
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  // Wednesday 9 December 2026, 13:00 in Warsaw.
  vi.setSystemTime(new Date('2026-12-09T12:00:00.000Z'))

  mockGetServerSession.mockResolvedValue(session('EMPLOYEE', 'employee-1') as never)
  mockEmployeeFindUnique.mockResolvedValue(card() as never)
  mockLoadRange.mockResolvedValue(rangeData({}))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/hr/time-tracking/my-hours', () => {
  describe('access', () => {
    it('should answer 401 without a session', async () => {
      mockGetServerSession.mockResolvedValue(null)

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(401)
      expect(mockLoadRange).not.toHaveBeenCalled()
    })

    it('should answer 403 when the account has no employee card', async () => {
      mockGetServerSession.mockResolvedValue(session('EMPLOYEE', null) as never)

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
      expect(mockLoadRange).not.toHaveBeenCalled()
    })

    it('should answer 403 when the card of the account no longer exists', async () => {
      mockEmployeeFindUnique.mockResolvedValue(null)

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
      expect(mockLoadRange).not.toHaveBeenCalled()
    })

    it.each(['UoP', 'UoD', 'B2B', 'Zarząd'])(
      'should answer 403 for a card with employment type %s',
      async (employmentType) => {
        mockEmployeeFindUnique.mockResolvedValue(card({ employmentType }) as never)

        const response = await GET(request('month=2026-11'))

        expect(response.status).toBe(403)
        expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
        expect(mockLoadRange).not.toHaveBeenCalled()
      }
    )

    it('should answer 403 for a card without an employment type', async () => {
      mockEmployeeFindUnique.mockResolvedValue(card({ employmentType: null }) as never)

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(403)
      expect(mockLoadRange).not.toHaveBeenCalled()
    })

    it('should answer 403 for an inactive card on a contract of mandate', async () => {
      mockEmployeeFindUnique.mockResolvedValue(card({ active: false }) as never)

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
      expect(mockLoadRange).not.toHaveBeenCalled()
    })

    it('should answer 403 for an ADMIN account without a card on a contract of mandate', async () => {
      mockGetServerSession.mockResolvedValue(session('ADMIN', null) as never)

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(403)
      expect(mockLoadRange).not.toHaveBeenCalled()
    })

    it('should answer 403 when the loader returns no row for the card', async () => {
      mockLoadRange.mockResolvedValue({ ...rangeData({}), employees: [] })

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: OWN_HOURS_FORBIDDEN_ERROR })
    })
  })

  describe('month parameter', () => {
    it.each(['2026-13', '2026-00', '2026-1', '26-11', '2026-11-01', 'listopad', '0999-07'])(
      'should answer 400 for the malformed month "%s"',
      async (month) => {
        const response = await GET(request(`month=${month}`))

        expect(response.status).toBe(400)
        expect(mockLoadRange).not.toHaveBeenCalled()
      }
    )

    it('should say which format is expected', async () => {
      const response = await GET(request('month=2026-13'))

      expect(await response.json()).toEqual({ error: 'Invalid month format. Use YYYY-MM' })
    })

    it('should load the whole requested calendar month', async () => {
      await GET(request('month=2026-11'))
      const input = mockLoadRange.mock.calls[0][0]

      expect([
        input.start.getFullYear(),
        input.start.getMonth() + 1,
        input.start.getDate(),
        input.end.getFullYear(),
        input.end.getMonth() + 1,
        input.end.getDate(),
      ]).toEqual([2026, 11, 1, 2026, 11, 30])
    })

    it('should default to the current Warsaw month when no month is given', async () => {
      const response = await GET(request())

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ month: '2026-12' })
    })

    it('should default to the Warsaw month at a UTC month boundary', async () => {
      // 23:30 UTC on 30 November is already 1 December in Warsaw.
      vi.setSystemTime(new Date('2026-11-30T23:30:00.000Z'))

      const response = await GET(request())

      expect(await response.json()).toMatchObject({ month: '2026-12', today: '2026-12-01' })
    })
  })

  describe('only the caller\'s own card', () => {
    it('should load the range for the caller\'s card only', async () => {
      await GET(request('month=2026-11'))

      expect(mockLoadRange).toHaveBeenCalledWith(expect.objectContaining({
        employeeId: 'employee-1',
        session: { user: { role: 'EMPLOYEE', employeeId: 'employee-1' } },
      }))
    })

    it('should ignore an employeeId passed in the query string', async () => {
      await GET(request('month=2026-11&employeeId=employee-2'))

      expect(mockLoadRange.mock.calls[0][0].employeeId).toBe('employee-1')
    })

    it('should look up the card of the logged-in account, not one from the query string', async () => {
      await GET(request('month=2026-11&employeeId=employee-2'))

      expect(mockEmployeeFindUnique).toHaveBeenCalledWith({
        where: { id: 'employee-1' },
        select: { id: true, active: true, employmentType: true },
      })
    })

    it('should scope the loader to the one card also for a MANAGER account on a contract of mandate', async () => {
      mockGetServerSession.mockResolvedValue(session('MANAGER', 'employee-1') as never)

      await GET(request('month=2026-11'))

      expect(mockLoadRange).toHaveBeenCalledWith(expect.objectContaining({
        employeeId: 'employee-1',
        session: { user: { role: 'EMPLOYEE', employeeId: 'employee-1' } },
      }))
    })

    it('should not pass a division or department filter to the loader', async () => {
      await GET(request('month=2026-11&divisionId=PUL&departmentId=dep-1'))
      const input = mockLoadRange.mock.calls[0][0]

      expect([input.divisionId, input.departmentId]).toEqual([undefined, undefined])
    })
  })

  describe('response', () => {
    it('should return the month, today, the window, the days, the card, the holidays and the totals', async () => {
      const entries = { '2026-11-02': entry('approved', 480, 30, { id: 'entry-1' }) }
      mockLoadRange.mockResolvedValue(rangeData(entries))

      const response = await GET(request('month=2026-11'))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({
        month: '2026-11',
        today: '2026-12-09',
        window: { from: '2026-11-01', to: '2026-12-09' },
        days: ['2026-11-01', '2026-11-02', '2026-11-30'],
        employee: rangeData(entries).employees[0],
        holidays: [{ date: '2026-11-11', name: 'Swieto Niepodleglosci', divisionId: null }],
        saturdayWorkable: true,
        standardClockIn: '11:00',
        standardClockOut: '19:00',
        totals: { approvedMinutes: 450, pendingMinutes: 0, rejectedMinutes: 0 },
      })
    })

    it('should report a window reaching into December of the previous year in January', async () => {
      vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))

      const response = await GET(request('month=2026-12'))

      expect(await response.json()).toMatchObject({
        today: '2027-01-15',
        window: { from: '2026-12-01', to: '2027-01-15' },
      })
    })

    it('should forbid caching of the answer', async () => {
      const response = await GET(request('month=2026-11'))

      expect(response.headers.get('Cache-Control')).toBe('no-store, private')
    })
  })

  describe('totals (net minutes of closed entries, split by status)', () => {
    it('should return zero totals for a month without entries', async () => {
      expect(await totalsFor({})).toEqual({ approvedMinutes: 0, pendingMinutes: 0, rejectedMinutes: 0 })
    })

    it('should subtract the break from the worked time of an approved entry', async () => {
      const totals = await totalsFor({ '2026-11-02': entry('approved', 480, 30) })

      expect(totals.approvedMinutes).toBe(450)
    })

    it('should add up several approved entries', async () => {
      const totals = await totalsFor({
        '2026-11-02': entry('approved', 480, 30),
        '2026-11-03': entry('approved', 300, 0),
      })

      expect(totals.approvedMinutes).toBe(750)
    })

    it('should split entries by status', async () => {
      const totals = await totalsFor({
        '2026-11-02': entry('approved', 480, 30),
        '2026-11-03': entry('pending', 480, 60),
        '2026-11-04': entry('rejected', 240, 15),
      })

      expect(totals).toEqual({ approvedMinutes: 450, pendingMinutes: 420, rejectedMinutes: 225 })
    })

    it('should leave out an entry without a clock-out', async () => {
      const totals = await totalsFor({
        '2026-11-02': entry('pending', 480, 30, { clockOut: null }),
      })

      expect(totals.pendingMinutes).toBe(0)
    })

    it('should leave out a day that is only an approved leave', async () => {
      const totals = await totalsFor({
        '2026-11-02': { status: 'leave', leaveType: 'Urlop', leaveCode: 'UW', leaveColor: '#000000' },
      })

      expect(totals).toEqual({ approvedMinutes: 0, pendingMinutes: 0, rejectedMinutes: 0 })
    })

    it('should count an entry without break minutes at its full worked time', async () => {
      const totals = await totalsFor({ '2026-11-02': entry('approved', 480, null) })

      expect(totals.approvedMinutes).toBe(480)
    })

    it('should count an entry without total minutes as zero', async () => {
      const totals = await totalsFor({ '2026-11-02': entry('approved', null, 30) })

      expect(totals.approvedMinutes).toBe(0)
    })

    it('should not go below zero when the break is longer than the worked time', async () => {
      const totals = await totalsFor({
        '2026-11-02': entry('pending', 20, 45),
        '2026-11-03': entry('pending', 60, 0),
      })

      expect(totals.pendingMinutes).toBe(60)
    })

    it('should count an entry of zero minutes as zero', async () => {
      const totals = await totalsFor({ '2026-11-02': entry('rejected', 0, 0) })

      expect(totals.rejectedMinutes).toBe(0)
    })

    it('should keep the worked time of a day that also carries leave metadata', async () => {
      const totals = await totalsFor({
        '2026-11-02': entry('approved', 480, 30, { leaveType: 'Praca zdalna', leaveCode: 'PZ' }),
      })

      expect(totals.approvedMinutes).toBe(450)
    })
  })
})
