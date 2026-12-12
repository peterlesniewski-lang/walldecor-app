import { z } from 'zod'
import type { PrismaClient } from '@/generated/prisma'
import { actor, LoanError } from '@/lib/loans/service'

const selection = z.object({
  center: z.enum(['PUL', 'JAG']),
  shelf: z
    .string()
    .trim()
    .max(40)
    .refine((v) => Array.from(v).every((ch) => ch.charCodeAt(0) >= 32))
    .transform((v) => v.replace(/\s+/g, ' ')),
  items: z
    .array(
      z.object({
        id: z.number().int().positive(),
        collectionId: z.number().int().positive(),
        updated: z.string().datetime(),
        shelf: z.string().max(40),
      }),
    )
    .min(1)
    .max(5000),
})

export async function setShelf(db: PrismaClient, user: string | undefined, input: unknown) {
  const parsed = selection.safeParse(input)
  if (!parsed.success) throw new LoanError('Wybierz egzemplarze i podaj lokalizację do 40 znaków.')
  const { center, items, shelf } = parsed.data
  const expected = new Map(items.map((item) => [item.id, item]))
  if (expected.size !== items.length) throw new LoanError('Wybierz każdy egzemplarz tylko raz.')
  const conflict = () =>
    new LoanError('Karta, regał lub stan egzemplarza uległy zmianie. Odśwież listę i ponów wybór.')
  return db.$transaction(
    async (tx) => {
      const access = await actor(tx, user)
      if (access.centerId && access.centerId !== center) throw new LoanError('Wybierz swój salon.')
      const before = []
      for (let start = 0; start < items.length; start += 200) {
        const ids = items.slice(start, start + 200).map((i) => i.id)
        const where = {
          id: { in: ids },
          centerId: center,
          status: { not: 'retired' },
          collection: { archived: false },
        }
        const copies = await tx.libraryCopy.findMany({
          where,
          select: {
            id: true,
            code: true,
            shelf: true,
            collection: { select: { id: true, updatedAt: true } },
          },
        })
        if (copies.length !== ids.length) throw conflict()
        for (const c of copies) {
          const old = expected.get(c.id)!
          if (
            c.collection.id !== old.collectionId ||
            old.updated !== c.collection.updatedAt.toISOString() ||
            c.shelf !== old.shelf
          )
            throw conflict()
          before.push({ id: c.id, code: c.code, shelf: c.shelf })
        }
        if ((await tx.libraryCopy.updateMany({ where, data: { shelf } })).count !== ids.length)
          throw conflict()
      }
      await tx.libraryAudit.create({
        data: {
          actorId: access.staff.actorId,
          action: 'library.shelf',
          detail: JSON.stringify({ center, shelf, before }),
        },
      })
      return items.length
    },
    { timeout: 30000 },
  )
}
