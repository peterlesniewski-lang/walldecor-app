import type { Prisma } from '@/generated/prisma'
import { z } from 'zod'

export const newEmployeeSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    position: z.string().trim().min(1).max(150),
    costCenterId: z.enum(['PUL', 'JAG']),
    startDate: z.iso.date(),
  })
  .strict()

export class AssignmentError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message)
  }
}

// Include inactive and already linked cards. SQLite's default email equality is case-sensitive.
export async function matchingCards(tx: Prisma.TransactionClient, email: string) {
  return tx.$queryRaw<
    { id: string; firstName: string; lastName: string; costCenterId: string; active: boolean }[]
  >`
    SELECT id, firstName, lastName, costCenterId, active FROM Employee
    WHERE lower(trim(email)) = ${email.trim().toLowerCase()}
  `
}

export async function createCard(
  tx: Prisma.TransactionClient,
  email: string,
  card: z.infer<typeof newEmployeeSchema>,
) {
  if ((await matchingCards(tx, email)).length) {
    throw new AssignmentError('W HR jest już karta z tym adresem e-mail. Sprawdź istniejące przypisanie.')
  }
  const created = await tx.employee.create({
    data: { ...card, email: email.trim().toLowerCase(), startDate: new Date(card.startDate) },
    select: { id: true },
  })
  return created.id
}
