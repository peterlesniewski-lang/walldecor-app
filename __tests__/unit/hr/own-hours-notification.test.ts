import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@/generated/prisma'
import {
  notifyOwnHoursPending,
  ownHoursPendingNotification,
  ownHoursReviewLink,
} from '@/lib/hr/own-hours-notification'

const userFindMany = vi.fn()
const notificationFindMany = vi.fn()
const notificationCreateMany = vi.fn()
const db = {
  user: { findMany: userFindMany },
  notification: { findMany: notificationFindMany, createMany: notificationCreateMany },
} as unknown as PrismaClient

const ANNA = { id: 'employee-1', firstName: 'Anna', lastName: 'Testowa' }
const DECEMBER_LINK = '/hr/time-tracking?view=month&mode=employee&month=2026-12&employeeId=employee-1'
const NOVEMBER_LINK = '/hr/time-tracking?view=month&mode=employee&month=2026-11&employeeId=employee-1'

beforeEach(() => {
  vi.resetAllMocks()
  userFindMany.mockResolvedValue([{ id: 'owner-1' }])
  notificationFindMany.mockResolvedValue([])
  notificationCreateMany.mockResolvedValue({ count: 1 })
})

describe('ownHoursReviewLink', () => {
  it('should open the monthly view of that person in Czas pracy', () => {
    expect(ownHoursReviewLink('employee-1', '2026-12')).toBe(DECEMBER_LINK)
  })
})

describe('ownHoursPendingNotification', () => {
  it('should name the person in the title', () => {
    expect(ownHoursPendingNotification(ANNA, '2026-12').title).toBe('Godziny do zatwierdzenia: Anna Testowa')
  })

  it('should name the month in the message', () => {
    expect(ownHoursPendingNotification(ANNA, '2026-12').message).toContain('Anna Testowa wpisał(a) godziny za grudzień 2026.')
  })

  it('should name January of the next year correctly', () => {
    expect(ownHoursPendingNotification(ANNA, '2027-01').message).toContain('za styczeń 2027.')
  })

  it('should carry no hours and no amounts', () => {
    expect(ownHoursPendingNotification(ANNA, '2026-12').message).not.toMatch(/\d+\s?(h|zł|min)/)
  })
})

describe('notifyOwnHoursPending', () => {
  it('should create one unread notice for the owner', async () => {
    await notifyOwnHoursPending(db, ANNA, ['2026-12-08'])

    expect(notificationCreateMany).toHaveBeenCalledWith({
      data: [{ userId: 'owner-1', isRead: false, ...ownHoursPendingNotification(ANNA, '2026-12') }],
    })
  })

  it('should ask only for active ADMIN accounts', async () => {
    await notifyOwnHoursPending(db, ANNA, ['2026-12-08'])

    expect(userFindMany).toHaveBeenCalledWith({ where: { role: 'ADMIN', isActive: true }, select: { id: true } })
  })

  it('should create a single notice for several days of one month', async () => {
    const created = await notifyOwnHoursPending(db, ANNA, ['2026-12-07', '2026-12-08', '2026-12-09'])

    expect(created).toBe(1)
  })

  it('should create one notice per month when the saved days span two months', async () => {
    await notifyOwnHoursPending(db, ANNA, ['2026-12-01', '2026-11-30'])

    expect(notificationCreateMany.mock.calls[0][0].data.map((row: { link: string }) => row.link))
      .toEqual([NOVEMBER_LINK, DECEMBER_LINK])
  })

  it('should notify every active ADMIN', async () => {
    userFindMany.mockResolvedValue([{ id: 'owner-1' }, { id: 'owner-2' }])

    const created = await notifyOwnHoursPending(db, ANNA, ['2026-12-08'])

    expect(created).toBe(2)
  })

  it('should not repeat a notice the owner has not read yet', async () => {
    notificationFindMany.mockResolvedValue([{ userId: 'owner-1', link: DECEMBER_LINK }])

    await notifyOwnHoursPending(db, ANNA, ['2026-12-09'])

    expect(notificationCreateMany).not.toHaveBeenCalled()
  })

  it('should look only at unread notices of this kind when deciding whether to repeat', async () => {
    await notifyOwnHoursPending(db, ANNA, ['2026-12-09'])

    expect(notificationFindMany).toHaveBeenCalledWith({
      where: { type: 'own_hours_pending', isRead: false, userId: { in: ['owner-1'] }, link: { in: [DECEMBER_LINK] } },
      select: { userId: true, link: true },
    })
  })

  it('should notify only the ADMIN who has no unread notice yet', async () => {
    userFindMany.mockResolvedValue([{ id: 'owner-1' }, { id: 'owner-2' }])
    notificationFindMany.mockResolvedValue([{ userId: 'owner-1', link: DECEMBER_LINK }])

    await notifyOwnHoursPending(db, ANNA, ['2026-12-09'])

    expect(notificationCreateMany.mock.calls[0][0].data.map((row: { userId: string }) => row.userId)).toEqual(['owner-2'])
  })

  it('should notify about a new month while the notice for the previous one is still unread', async () => {
    notificationFindMany.mockResolvedValue([{ userId: 'owner-1', link: NOVEMBER_LINK }])

    await notifyOwnHoursPending(db, ANNA, ['2026-11-30', '2026-12-01'])

    expect(notificationCreateMany.mock.calls[0][0].data.map((row: { link: string }) => row.link)).toEqual([DECEMBER_LINK])
  })

  it('should do nothing when no day was saved', async () => {
    const created = await notifyOwnHoursPending(db, ANNA, [])

    expect([created, userFindMany.mock.calls.length]).toEqual([0, 0])
  })

  it('should do nothing when there is no active ADMIN', async () => {
    userFindMany.mockResolvedValue([])

    const created = await notifyOwnHoursPending(db, ANNA, ['2026-12-08'])

    expect([created, notificationCreateMany.mock.calls.length]).toEqual([0, 0])
  })
})
