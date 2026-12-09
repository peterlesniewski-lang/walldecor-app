import { z } from 'zod'
import type { PrismaClient } from '@/generated/prisma'
import { actor, LoanError, manualConflicts } from '@/lib/loans/service'
import { canApprove } from './count'

const id = z.number().int().positive()
const batch = z.object({
  center: z.enum(['PUL', 'JAG']),
  items: z
    .array(z.object({ id, collectionId: id, updated: z.string().datetime() }))
    .min(1)
    .max(5000),
})

export async function confirmCopies(db: PrismaClient, user: string | undefined, input: unknown) {
  const parsed = batch.safeParse(input)
  if (!parsed.success) throw new LoanError('Wybierz salon i od 1 do 5000 egzemplarzy.')
  const { center, items } = parsed.data
  const expected = new Map(items.map((i) => [i.id, i]))
  if (expected.size !== items.length) throw new LoanError('Egzemplarz powtarza się na liście.')
  const stale = () =>
    new LoanError('Stan lub karta uległy zmianie. Niczego nie zatwierdzono. Odśwież listę i sprawdź wybór.')
  return db.$transaction(
    async (tx) => {
      const access = await actor(tx, user)
      if (!canApprove(access, center)) throw new LoanError('Brak uprawnień do zatwierdzania w tym salonie.')
      const conflict = await manualConflicts(tx)
      const codes: string[] = []
      const cards = [...new Set(items.map((i) => i.collectionId))]
      // Keep SQLite queries below the bind limit. Check all revisions before updating shared cards.
      for (let start = 0; start < items.length; start += 200) {
        const ids = items.slice(start, start + 200).map((i) => i.id)
        const where = {
          id: { in: ids },
          centerId: center,
          status: 'pending',
          collection: { archived: false, review: '' },
          items: { none: { returnedAtVersion: null } },
        }
        const copies = await tx.libraryCopy.findMany({
          where,
          select: { id: true, code: true, collection: { select: { id: true, updatedAt: true, name: true } } },
        })
        if (copies.length !== ids.length) throw stale()
        for (const c of copies) {
          const original = expected.get(c.id)!
          if (
            c.collection.id !== original.collectionId ||
            c.collection.updatedAt.toISOString() !== original.updated ||
            conflict(center, c.collection.name, c.code)
          )
            throw stale()
          codes.push(c.code)
        }
        if ((await tx.libraryCopy.updateMany({ where, data: { status: 'ready' } })).count !== ids.length)
          throw stale()
      }
      for (let start = 0; start < cards.length; start += 200) {
        await tx.libraryCollection.updateMany({
          where: { id: { in: cards.slice(start, start + 200) } },
          data: {
            ...(center === 'PUL' ? { pulVerified: false } : { jagVerified: false }),
            updatedAt: new Date(),
          },
        })
      }
      await tx.libraryAudit.create({
        data: {
          actorId: access.staff.actorId,
          action: 'library.confirmCopies',
          detail: JSON.stringify({ center, count: codes.length, from: 'pending', to: 'ready', codes, items }),
        },
      })
      return codes.length
    },
    { timeout: 30000 },
  )
}
