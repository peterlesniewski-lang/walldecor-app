import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { DELETE } from '@/app/api/hr/time-tracking/[id]/route'
import { OWN_HOURS_LOCKED_ERROR, OWN_HOURS_WINDOW_ERROR } from '@/lib/hr/own-hours'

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
    timeEntry: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

const mockGetServerSession = vi.mocked(getServerSession)
const mockEmployeeFindUnique = vi.mocked(prisma.employee.findUnique)
const mockEntryFindFirst = vi.mocked(prisma.timeEntry.findFirst)
const mockEntryFindUnique = vi.mocked(prisma.timeEntry.findUnique)
const mockEntryDelete = vi.mocked(prisma.timeEntry.delete)
const mockEntryDeleteMany = vi.mocked(prisma.timeEntry.deleteMany)

type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'INSTALLER'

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

function ownEntry(date: string, status: string) {
  return { id: 'entry-1', date: new Date(date.includes('T') ? date : `${date}T00:00:00.000Z`), status }
}

function mandateCard(overrides: Record<string, unknown> = {}) {
  return { active: true, employmentType: 'UZ', ...overrides }
}

function callDelete(id = 'entry-1') {
  return DELETE(
    new NextRequest(`http://localhost/api/hr/time-tracking/${id}`, { method: 'DELETE' }),
    { params: Promise.resolve({ id }) }
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  // Wednesday 9 December 2026, 13:00 in Warsaw: the window is 2026-11-01 … 2026-12-09.
  vi.setSystemTime(new Date('2026-12-09T12:00:00.000Z'))

  mockGetServerSession.mockResolvedValue(session('EMPLOYEE', 'employee-1') as never)
  mockEmployeeFindUnique.mockResolvedValue(mandateCard() as never)
  mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-08', 'pending') as never)
  mockEntryDeleteMany.mockResolvedValue({ count: 1 } as never)
  mockEntryDelete.mockResolvedValue({ id: 'entry-1' } as never)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DELETE /api/hr/time-tracking/[id]', () => {
  it('should reject a request without a session', async () => {
    mockGetServerSession.mockResolvedValue(null)

    const response = await callDelete()

    expect(response.status).toBe(401)
    expect(mockEntryDeleteMany).not.toHaveBeenCalled()
  })

  describe('ADMIN (unchanged)', () => {
    beforeEach(() => {
      mockGetServerSession.mockResolvedValue(session('ADMIN') as never)
    })

    it('should delete an approved entry from long ago', async () => {
      mockEntryFindUnique.mockResolvedValue({
        id: 'entry-1',
        employeeId: 'employee-9',
        date: new Date('2026-03-02T00:00:00.000Z'),
        status: 'approved',
      } as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ success: true })
      expect(mockEntryDelete).toHaveBeenCalledWith({ where: { id: 'entry-1' } })
    })

    it('should not go through the own-hours checks', async () => {
      mockEntryFindUnique.mockResolvedValue({ id: 'entry-1', status: 'approved' } as never)

      await callDelete()

      expect(mockEntryFindFirst).not.toHaveBeenCalled()
      expect(mockEmployeeFindUnique).not.toHaveBeenCalled()
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should answer 404 for an entry that does not exist', async () => {
      mockEntryFindUnique.mockResolvedValue(null)

      const response = await callDelete('missing')

      expect(response.status).toBe(404)
      expect(mockEntryDelete).not.toHaveBeenCalled()
    })
  })

  describe('who may delete their own entry', () => {
    it('should refuse a MANAGER', async () => {
      mockGetServerSession.mockResolvedValue(session('MANAGER', 'employee-1') as never)

      const response = await callDelete()

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'Forbidden' })
    })

    it('should not delete anything for a MANAGER, even one whose own card is on a contract of mandate', async () => {
      mockGetServerSession.mockResolvedValue(session('MANAGER', 'employee-1') as never)

      await callDelete()

      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
      expect(mockEntryDelete).not.toHaveBeenCalled()
    })

    it('should refuse an INSTALLER', async () => {
      mockGetServerSession.mockResolvedValue(session('INSTALLER', 'employee-1') as never)

      const response = await callDelete()

      expect(response.status).toBe(403)
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should refuse an EMPLOYEE account without an employee card', async () => {
      mockGetServerSession.mockResolvedValue(session('EMPLOYEE', null) as never)

      const response = await callDelete()

      expect(response.status).toBe(403)
      expect(mockEntryFindFirst).not.toHaveBeenCalled()
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should look the entry up only among the caller\'s own entries', async () => {
      await callDelete('entry-77')

      expect(mockEntryFindFirst).toHaveBeenCalledWith({
        where: { id: 'entry-77', employeeId: 'employee-1' },
        select: { id: true, date: true, status: true },
      })
    })

    it('should refuse an entry that belongs to someone else', async () => {
      // The lookup is scoped to the caller's card, so a foreign entry is simply not found.
      mockEntryFindFirst.mockResolvedValue(null)

      const response = await callDelete('entry-of-someone-else')

      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: 'Forbidden' })
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it.each(['UoP', 'UoD', 'B2B'])(
      'should refuse an employee with employment type %s',
      async (employmentType) => {
        mockEmployeeFindUnique.mockResolvedValue(mandateCard({ employmentType }) as never)

        const response = await callDelete()

        expect(response.status).toBe(403)
        expect(mockEntryDeleteMany).not.toHaveBeenCalled()
      }
    )

    it('should refuse an employee whose card has no employment type', async () => {
      mockEmployeeFindUnique.mockResolvedValue(mandateCard({ employmentType: null }) as never)

      const response = await callDelete()

      expect(response.status).toBe(403)
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should refuse an inactive card on a contract of mandate', async () => {
      mockEmployeeFindUnique.mockResolvedValue(mandateCard({ active: false }) as never)

      const response = await callDelete()

      expect(response.status).toBe(403)
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should refuse when the caller\'s card no longer exists', async () => {
      mockEmployeeFindUnique.mockResolvedValue(null)

      const response = await callDelete()

      expect(response.status).toBe(403)
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })
  })

  describe('a person on a contract of mandate deleting their own entry', () => {
    it('should delete a pending entry inside the window', async () => {
      const response = await callDelete()

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ success: true })
    })

    it('should delete with the owner and the not-approved status in the condition', async () => {
      await callDelete()

      expect(mockEntryDeleteMany).toHaveBeenCalledWith({
        where: { id: 'entry-1', employeeId: 'employee-1', status: { not: 'approved' } },
      })
      expect(mockEntryDelete).not.toHaveBeenCalled()
    })

    it('should delete a rejected entry inside the window', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-08', 'rejected') as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
      expect(mockEntryDeleteMany).toHaveBeenCalledTimes(1)
    })

    it('should answer 409 with the lock message for an approved entry', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-08', 'approved') as never)

      const response = await callDelete()

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: OWN_HOURS_LOCKED_ERROR })
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should answer 409 with the lock message when the entry is approved just before the delete', async () => {
      mockEntryDeleteMany.mockResolvedValue({ count: 0 } as never)

      const response = await callDelete()

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: OWN_HOURS_LOCKED_ERROR })
    })

    it('should report the lock, not the window, for an approved entry that is also too old', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-10-15', 'approved') as never)

      const response = await callDelete()

      expect(await response.json()).toEqual({ error: OWN_HOURS_LOCKED_ERROR })
    })
  })

  describe('window of days (first day of the previous month … today)', () => {
    it('should delete an entry dated today', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-09', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
    })

    it('should delete an entry dated the first day of the previous month', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-11-01', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
    })

    it('should answer 409 with the window message for the last day of the month before the previous one', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-10-31', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: OWN_HOURS_WINDOW_ERROR })
      expect(mockEntryDeleteMany).not.toHaveBeenCalled()
    })

    it('should answer 409 with the window message for a rejected entry that is too old', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-09-15', 'rejected') as never)

      const response = await callDelete()

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: OWN_HOURS_WINDOW_ERROR })
    })

    it('should answer 409 with the window message for an entry dated after today', async () => {
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-10', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: OWN_HOURS_WINDOW_ERROR })
    })

    it('should delete an entry from 1 December of the previous year when today is 15 January', async () => {
      vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-01', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
    })

    it('should refuse an entry from 30 November of the previous year when today is 15 January', async () => {
      vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-11-30', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(409)
      expect(await response.json()).toEqual({ error: OWN_HOURS_WINDOW_ERROR })
    })

    it('should read a legacy entry stored at local midnight as its Warsaw day (first allowed day)', async () => {
      // 2026-10-31T23:00Z is midnight of 1 November in Warsaw (CET).
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-10-31T23:00:00.000Z', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
    })

    it('should take today from the Warsaw date when UTC is still on the previous day', async () => {
      // 23:30 UTC on 9 December is already 10 December in Warsaw.
      vi.setSystemTime(new Date('2026-12-09T23:30:00.000Z'))
      mockEntryFindFirst.mockResolvedValue(ownEntry('2026-12-10', 'pending') as never)

      const response = await callDelete()

      expect(response.status).toBe(200)
    })
  })
})
