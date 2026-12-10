import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getServerSession } from 'next-auth'
import { prisma } from '@/lib/prisma'
import { POST } from '@/app/api/hr/time-tracking/clock-out/route'

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  authOptions: {},
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    employee: {
      findFirst: vi.fn(),
    },
    timeEntry: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}))

const mockGetServerSession = vi.mocked(getServerSession)
const mockEmployeeFindFirst = vi.mocked(prisma.employee.findFirst)
const mockTimeEntryFindFirst = vi.mocked(prisma.timeEntry.findFirst)
const mockTimeEntryUpdate = vi.mocked(prisma.timeEntry.update)

function employee(employmentType: string | null) {
  return {
    id: 'employee-1',
    employmentType,
    division: { timeRules: [{ dailyHours: 8 }] },
  }
}

describe('POST /api/hr/time-tracking/clock-out', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers()
    // Ten hours after the clock-in below: two hours above the eight-hour daily threshold.
    vi.setSystemTime(new Date('2026-07-02T17:00:00.000Z'))
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', role: 'EMPLOYEE' },
      expires: '',
    } as never)
    mockTimeEntryFindFirst.mockResolvedValue({
      id: 'entry-1',
      clockIn: new Date('2026-07-02T07:00:00.000Z'),
      breaks: [],
    } as never)
    mockTimeEntryUpdate.mockImplementation((async ({ data }: { data: object }) => ({
      id: 'entry-1',
      ...data,
    })) as never)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should find the card through the employee id stored on the account', async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', role: 'EMPLOYEE', employeeId: 'employee-1' },
      expires: '',
    } as never)
    mockEmployeeFindFirst.mockResolvedValue(employee('UoP') as never)

    await POST()

    expect(mockEmployeeFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'employee-1' } }))
  })

  it('should fall back to the legacy link for an account without an employee id', async () => {
    mockEmployeeFindFirst.mockResolvedValue(employee('UoP') as never)

    await POST()

    expect(mockEmployeeFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'user-1' } }))
  })

  it('should store overtime above the daily threshold on an employment contract', async () => {
    mockEmployeeFindFirst.mockResolvedValue(employee('UoP') as never)

    const response = await POST()

    expect(response.status).toBe(200)
    expect(mockTimeEntryUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ totalMinutes: 600, overtimeMinutes: 120 }),
    }))
  })

  it('should store no overtime for the same day on a contract of mandate (UZ)', async () => {
    mockEmployeeFindFirst.mockResolvedValue(employee('UZ') as never)

    const response = await POST()

    expect(response.status).toBe(200)
    expect(mockTimeEntryUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ totalMinutes: 600, overtimeMinutes: 0 }),
    }))
  })

  it('should keep overtime for a card without an employment type', async () => {
    mockEmployeeFindFirst.mockResolvedValue(employee(null) as never)

    const response = await POST()

    expect(response.status).toBe(200)
    expect(mockTimeEntryUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ overtimeMinutes: 120 }),
    }))
  })
})
