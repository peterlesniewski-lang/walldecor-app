import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { GET, POST } from '@/app/api/hr/overtime-requests/route'
import { PATCH as approve } from '@/app/api/hr/overtime-requests/[id]/approve/route'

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
    overtimeRequest: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}))

const mockGetServerSession = vi.mocked(getServerSession)
const mockFindMany = vi.mocked(prisma.overtimeRequest.findMany)
const mockEmployeeFindUnique = vi.mocked(prisma.employee.findUnique)
const mockRequestFindUnique = vi.mocked(prisma.overtimeRequest.findUnique)
const mockRequestCreate = vi.mocked(prisma.overtimeRequest.create)
const mockRequestUpdate = vi.mocked(prisma.overtimeRequest.update)

const NO_OVERTIME_ERROR = 'Osoba na umowie zlecenie nie ma nadgodzin.'

function sessionFor(role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE', employeeId: string | null) {
  return {
    user: { id: 'user-1', name: 'Test', email: 'test@test.pl', role, employeeId },
    expires: '',
  }
}

function postRequest(employeeId: string) {
  return new NextRequest('http://localhost/api/hr/overtime-requests', {
    method: 'POST',
    body: JSON.stringify({ employeeId, date: '2026-12-05', minutes: 60, reason: 'Inwentaryzacja' }),
  })
}

function approveRequest() {
  return approve(
    new NextRequest('http://localhost/api/hr/overtime-requests/request-1/approve', {
      method: 'PATCH',
      body: JSON.stringify({ resolution: 'payment' }),
    }),
    { params: Promise.resolve({ id: 'request-1' }) }
  )
}

function employeeCard(employmentType: string | null) {
  return { id: 'employee-1', divisionId: 'JAG', active: true, employmentType }
}

function request(url = 'http://localhost/api/hr/overtime-requests') {
  return new NextRequest(url)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/hr/overtime-requests', () => {
  it('returns an empty array for an employee account without linked employee profile', async () => {
    mockGetServerSession.mockResolvedValue({
      user: {
        id: 'user-1',
        name: 'Pracownik',
        email: 'pracownik@test.pl',
        role: 'EMPLOYEE',
        employeeId: null,
      },
      expires: '',
    })

    const response = await GET(request())
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual([])
    expect(mockFindMany).not.toHaveBeenCalled()
  })
})

describe('POST /api/hr/overtime-requests', () => {
  beforeEach(() => {
    mockGetServerSession.mockResolvedValue(sessionFor('EMPLOYEE', 'employee-1'))
    mockRequestCreate.mockResolvedValue({ id: 'request-1', status: 'pending' } as never)
  })

  it('should reject a request for a contract-of-mandate employee with 409', async () => {
    mockEmployeeFindUnique.mockResolvedValue(employeeCard('UZ') as never)

    const response = await POST(postRequest('employee-1'))

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: NO_OVERTIME_ERROR })
    expect(mockRequestCreate).not.toHaveBeenCalled()
  })

  it('should reject an admin filing a request for a contract-of-mandate employee', async () => {
    mockGetServerSession.mockResolvedValue(sessionFor('ADMIN', null))
    mockEmployeeFindUnique.mockResolvedValue(employeeCard('UZ') as never)

    const response = await POST(postRequest('employee-1'))

    expect(response.status).toBe(409)
    expect(mockRequestCreate).not.toHaveBeenCalled()
  })

  it('should create a request for an employee on an employment contract', async () => {
    mockEmployeeFindUnique.mockResolvedValue(employeeCard('UOP') as never)

    const response = await POST(postRequest('employee-1'))

    expect(response.status).toBe(201)
    expect(mockRequestCreate).toHaveBeenCalledTimes(1)
  })

  it('should create a request for a card without an employment type', async () => {
    mockEmployeeFindUnique.mockResolvedValue(employeeCard(null) as never)

    const response = await POST(postRequest('employee-1'))

    expect(response.status).toBe(201)
    expect(mockRequestCreate).toHaveBeenCalledTimes(1)
  })

  it('should keep the ownership check ahead of the overtime rule', async () => {
    mockEmployeeFindUnique.mockResolvedValue(employeeCard('UZ') as never)

    const response = await POST(postRequest('employee-2'))

    expect(response.status).toBe(403)
  })
})

describe('PATCH /api/hr/overtime-requests/[id]/approve', () => {
  beforeEach(() => {
    mockGetServerSession.mockResolvedValue(sessionFor('ADMIN', null))
    mockRequestUpdate.mockResolvedValue({ id: 'request-1', status: 'approved' } as never)
  })

  it('should refuse to approve a request of a contract-of-mandate employee with 409', async () => {
    mockRequestFindUnique.mockResolvedValue({
      id: 'request-1',
      status: 'pending',
      employee: employeeCard('UZ'),
    } as never)

    const response = await approveRequest()

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: NO_OVERTIME_ERROR })
    expect(mockRequestUpdate).not.toHaveBeenCalled()
  })

  it('should approve a pending request of an employee on an employment contract', async () => {
    mockRequestFindUnique.mockResolvedValue({
      id: 'request-1',
      status: 'pending',
      employee: employeeCard('UOP'),
    } as never)

    const response = await approveRequest()

    expect(response.status).toBe(200)
    expect(mockRequestUpdate).toHaveBeenCalledTimes(1)
  })

  it('should approve a pending request of a card without an employment type', async () => {
    mockRequestFindUnique.mockResolvedValue({
      id: 'request-1',
      status: 'pending',
      employee: employeeCard(null),
    } as never)

    const response = await approveRequest()

    expect(response.status).toBe(200)
    expect(mockRequestUpdate).toHaveBeenCalledTimes(1)
  })
})
