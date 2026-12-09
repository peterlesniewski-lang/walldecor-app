import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { POST } from '@/app/api/hr/time-tracking/bulk-approve/route'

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
      findMany: vi.fn(),
    },
    timeEntry: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}))

const mockGetServerSession = vi.mocked(getServerSession)
const mockEmployeeFindUnique = vi.mocked(prisma.employee.findUnique)
const mockEmployeeFindMany = vi.mocked(prisma.employee.findMany)
const mockEntryFindMany = vi.mocked(prisma.timeEntry.findMany)
const mockEntryUpdateMany = vi.mocked(prisma.timeEntry.updateMany)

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

function request(body: unknown) {
  return new NextRequest('http://localhost/api/hr/time-tracking/bulk-approve', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  mockGetServerSession.mockResolvedValue(session('ADMIN') as never)
  mockEntryUpdateMany.mockResolvedValue({ count: 2 } as never)
})

describe('POST /api/hr/time-tracking/bulk-approve', () => {
  describe('access and input', () => {
    it('should answer 401 without a session', async () => {
      mockGetServerSession.mockResolvedValue(null)

      const response = await POST(request({ ids: ['entry-1'], action: 'approve' }))

      expect(response.status).toBe(401)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })

    it('should refuse an EMPLOYEE, also one on a contract of mandate approving their own hours', async () => {
      mockGetServerSession.mockResolvedValue(session('EMPLOYEE', 'employee-1') as never)

      const response = await POST(request({ ids: ['entry-1'], action: 'approve' }))

      expect(response.status).toBe(403)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })

    it('should answer 400 for an empty list of entries', async () => {
      const response = await POST(request({ ids: [], action: 'approve' }))

      expect(response.status).toBe(400)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })

    it('should answer 400 for an unknown action', async () => {
      const response = await POST(request({ ids: ['entry-1'], action: 'delete' }))

      expect(response.status).toBe(400)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })
  })

  describe('approving', () => {
    it('should record the approving ADMIN on the entries', async () => {
      await POST(request({ ids: ['entry-1', 'entry-2'], action: 'approve' }))

      expect(mockEntryUpdateMany).toHaveBeenCalledWith({
        where: { id: { in: ['entry-1', 'entry-2'] }, status: 'pending' },
        data: { status: 'approved', approvedById: 'admin-user' },
      })
    })

    it('should return the number of entries that were approved', async () => {
      const response = await POST(request({ ids: ['entry-1', 'entry-2'], action: 'approve' }))

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ updated: 2 })
    })

    it('should touch only entries that are still pending', async () => {
      await POST(request({ ids: ['entry-1'], action: 'approve' }))

      expect(mockEntryUpdateMany.mock.calls[0][0].where).toEqual({
        id: { in: ['entry-1'] },
        status: 'pending',
      })
    })

    it('should report zero when none of the entries is pending any more', async () => {
      mockEntryUpdateMany.mockResolvedValue({ count: 0 } as never)

      const response = await POST(request({ ids: ['entry-1'], action: 'approve' }))

      expect(await response.json()).toEqual({ updated: 0 })
    })
  })

  describe('rejecting', () => {
    it('should write only the rejected status, without an approver', async () => {
      await POST(request({ ids: ['entry-1', 'entry-2'], action: 'reject' }))

      expect(mockEntryUpdateMany).toHaveBeenCalledWith({
        where: { id: { in: ['entry-1', 'entry-2'] }, status: 'pending' },
        data: { status: 'rejected' },
      })
    })

    it('should not carry an approvedById key at all', async () => {
      await POST(request({ ids: ['entry-1'], action: 'reject' }))

      expect(mockEntryUpdateMany.mock.calls[0][0].data).not.toHaveProperty('approvedById')
    })
  })

  describe('MANAGER scope', () => {
    beforeEach(() => {
      mockGetServerSession.mockResolvedValue(session('MANAGER', 'manager-1') as never)
      mockEmployeeFindUnique.mockResolvedValue({ id: 'manager-1', divisionId: 'JAG', active: true } as never)
      mockEmployeeFindMany.mockResolvedValue([{ id: 'employee-1' }, { id: 'employee-2' }] as never)
      mockEntryFindMany.mockResolvedValue([
        { id: 'entry-1', employeeId: 'employee-1' },
        { id: 'entry-2', employeeId: 'employee-2' },
      ] as never)
    })

    it('should record the approving MANAGER on entries of their division', async () => {
      const response = await POST(request({ ids: ['entry-1', 'entry-2'], action: 'approve' }))

      expect(response.status).toBe(200)
      expect(mockEntryUpdateMany).toHaveBeenCalledWith({
        where: { id: { in: ['entry-1', 'entry-2'] }, status: 'pending' },
        data: { status: 'approved', approvedById: 'manager-user' },
      })
    })

    it('should let a MANAGER reject entries of their division without an approver', async () => {
      await POST(request({ ids: ['entry-1', 'entry-2'], action: 'reject' }))

      expect(mockEntryUpdateMany.mock.calls[0][0].data).toEqual({ status: 'rejected' })
    })

    it('should refuse a MANAGER when one entry belongs to a person outside their division', async () => {
      mockEntryFindMany.mockResolvedValue([
        { id: 'entry-1', employeeId: 'employee-1' },
        { id: 'entry-2', employeeId: 'employee-from-PUL' },
      ] as never)

      const response = await POST(request({ ids: ['entry-1', 'entry-2'], action: 'approve' }))

      expect(response.status).toBe(403)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })

    it('should answer 404 to a MANAGER when one of the entries does not exist', async () => {
      mockEntryFindMany.mockResolvedValue([{ id: 'entry-1', employeeId: 'employee-1' }] as never)

      const response = await POST(request({ ids: ['entry-1', 'entry-2'], action: 'approve' }))

      expect(response.status).toBe(404)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })

    it('should refuse a MANAGER account without an employee card', async () => {
      mockGetServerSession.mockResolvedValue(session('MANAGER', null) as never)

      const response = await POST(request({ ids: ['entry-1'], action: 'approve' }))

      expect(response.status).toBe(403)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })

    it('should refuse a MANAGER whose card has no division', async () => {
      mockEmployeeFindUnique.mockResolvedValue({ id: 'manager-1', divisionId: null, active: true } as never)

      const response = await POST(request({ ids: ['entry-1'], action: 'approve' }))

      expect(response.status).toBe(403)
      expect(mockEntryUpdateMany).not.toHaveBeenCalled()
    })
  })
})
