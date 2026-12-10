import type { Prisma, PrismaClient } from '@/generated/prisma'

// "Moje godziny": tells the owner that a person on a contract of mandate typed hours that wait for
// approval. One unread notice per person and month is enough — a person who types every day does not
// fill the owner's inbox; once the notice is read, the next saved day raises a new one.

type Db = PrismaClient | Prisma.TransactionClient

export const OWN_HOURS_PENDING_NOTIFICATION_TYPE = 'own_hours_pending'

const MONTH_NAMES = [
  'styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec',
  'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień',
]

/** The owner's monthly view of that person in Czas pracy. */
export function ownHoursReviewLink(employeeId: string, month: string): string {
  return `/hr/time-tracking?view=month&mode=employee&month=${month}&employeeId=${encodeURIComponent(employeeId)}`
}

export function ownHoursPendingNotification(
  employee: { id: string; firstName: string; lastName: string },
  month: string
) {
  const [year, monthNumber] = month.split('-').map(Number)
  const name = `${employee.firstName} ${employee.lastName}`
  return {
    type: OWN_HOURS_PENDING_NOTIFICATION_TYPE,
    title: `Godziny do zatwierdzenia: ${name}`,
    message: `${name} wpisał(a) godziny za ${MONTH_NAMES[monthNumber - 1]} ${year}. Czekają na zatwierdzenie — sprawdź je w Czasie pracy; cały miesiąc zatwierdzisz też jednym przyciskiem „Zatwierdź godziny” w Wynagrodzeniach.`,
    link: ownHoursReviewLink(employee.id, month),
  }
}

/**
 * Notifies every active ADMIN about the months in which the person just saved hours (dates are
 * "YYYY-MM-DD"). An ADMIN who still has an unread notice for that person and month gets no second one.
 * Returns the number of notices created.
 */
export async function notifyOwnHoursPending(
  db: Db,
  employee: { id: string; firstName: string; lastName: string },
  savedDates: string[]
): Promise<number> {
  const months = [...new Set(savedDates.map((date) => date.slice(0, 7)))].sort()
  if (months.length === 0) return 0

  const admins = await db.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true } })
  if (admins.length === 0) return 0

  const notices = months.map((month) => ownHoursPendingNotification(employee, month))
  const unread = await db.notification.findMany({
    where: {
      type: OWN_HOURS_PENDING_NOTIFICATION_TYPE,
      isRead: false,
      userId: { in: admins.map((admin) => admin.id) },
      link: { in: notices.map((notice) => notice.link) },
    },
    select: { userId: true, link: true },
  })
  const alreadyTold = new Set(unread.map((row) => `${row.userId}|${row.link}`))

  const data = admins.flatMap((admin) =>
    notices
      .filter((notice) => !alreadyTold.has(`${admin.id}|${notice.link}`))
      .map((notice) => ({ userId: admin.id, ...notice, isRead: false }))
  )
  if (data.length === 0) return 0

  await db.notification.createMany({ data })
  return data.length
}
