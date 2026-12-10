import type { Prisma, PrismaClient } from '@/generated/prisma'

// The link between a login account and an employee card.
//
// The link that is always there is `User.employeeId`: Ustawienia → Użytkownicy sets it when the account
// is created and login requires it. `Employee.userId` is an older, second link that nothing in the
// application writes any more; it is honoured only as a fallback for cards linked that way in the past.
// Never look a card up by `Employee.userId` alone — an account created today would not be found.

type Db = PrismaClient | Prisma.TransactionClient

type AccountLike = { id: string; employeeId?: string | null }

/** Prisma filter for the employee card of the given (logged-in) account. */
export function ownEmployeeWhere(account: AccountLike) {
  return account.employeeId ? { id: account.employeeId } : { userId: account.id }
}

/** The account to notify about something that concerns this employee card, or null when there is none. */
export async function findUserIdOfEmployee(
  db: Db,
  employee: { id: string; userId?: string | null }
): Promise<string | null> {
  const account = await db.user.findUnique({ where: { employeeId: employee.id }, select: { id: true } })
  return account?.id ?? employee.userId ?? null
}
