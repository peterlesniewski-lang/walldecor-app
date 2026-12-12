import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { PrismaClient, Prisma } from '@/generated/prisma'
import { actor, LoanError } from '@/lib/loans/service'
import { parts, compareLabels } from './names'

type Access = Awaited<ReturnType<typeof actor>>
export function canApprove(a: Access, s: string) {
  return a.role === 'ADMIN' || (a.role === 'MANAGER' && a.home === s && (!a.centerId || a.centerId === s))
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new LoanError(message)
}
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
export async function inventory(db: Prisma.TransactionClient, s: string, ids?: number[]) {
  // Prisma expands parent IDs into SQLite bind parameters for each nested relation.
  // A negated copy filter prevents automatic splitting above the parameter limit.
  const limit = 200
  const read = (after: number) =>
    db.libraryCollection.findMany({
      where: { archived: false, id: { gt: after, in: ids } },
      orderBy: { id: 'asc' },
      take: limit,
      select: {
        id: true,
        name: true,
        brand: true,
        cover: { select: { revision: true } },
        review: true,
        pul: true,
        jag: true,
        pulVerified: true,
        jagVerified: true,
        counts: { where: { centerId: s } },
        copies: {
          where: { centerId: s, status: { not: 'retired' } },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            code: true,
            shelf: true,
            status: true,
            _count: { select: { items: { where: { returnedAtVersion: null } } } },
          },
        },
      },
    })
  const rows = await read(0)
  while (rows.length && rows.length % limit === 0) {
    const next = await read(rows[rows.length - 1].id)
    if (!next.length) break
    rows.push(...next)
  }
  return rows
    .map((r) => {
      const c = r.counts[0],
        verified = s === 'PUL' ? r.pulVerified : r.jagVerified
      const copies = r.copies.map(({ _count, ...x }) => ({ ...x, busy: !!_count.items }))
      const fingerprint = hash([
        r.name,
        r.brand,
        r.review,
        verified,
        copies.map(({ id, code, status, busy }) => ({ id, code, status, busy })),
      ])
      const pending = !!c && !c.approvedAt
      const stale = pending && c.fingerprint !== fingerprint
      return {
        id: r.id,
        cover: r.cover,
        ...parts(r.name, r.brand),
        source: s === 'PUL' ? r.pul : r.jag,
        review: r.review,
        copies,
        verified,
        pending,
        stale,
        fingerprint,
        version: hash([s, r.id, fingerprint, c?.revision]),
        quantity: pending && !stale ? c.quantity : copies.length,
        by: c?.countedBy,
        date: c?.countedAt.toISOString(),
        approved: c?.approvedBy,
        approvedAt: c?.approvedAt?.toISOString(),
      }
    })
    .sort((a, b) => compareLabels(a, b, 'brand', false))
}
export type StockRow = Awaited<ReturnType<typeof inventory>>[number]
const batch = z.object({
  center: z.enum(['PUL', 'JAG']),
  approve: z.boolean(),
  rows: z
    .array(
      z.object({
        id: z.number().int().positive(),
        version: z.string().length(64),
        quantity: z.number().int().min(0).max(100),
      }),
    )
    .min(1)
    .max(50),
})
export async function countStock(db: PrismaClient, user: string | undefined, input: unknown) {
  const parsed = batch.safeParse(input)
  check(parsed.success, 'Sprawdź liczbę sztuk (0–100) i wybierz do 50 kart.')
  const { center, approve, rows } = parsed.data
  return db.$transaction(
    async (tx) => {
      const a = await actor(tx, user)
      check(
        (!a.centerId || a.centerId === center) && (!approve || canApprove(a, center)),
        'Brak uprawnień do tej operacji w salonie.',
      )
      const current = await inventory(
        tx,
        center,
        rows.map((r) => r.id),
      )
      check(current.length === rows.length, 'Lista się zmieniła. Odśwież spis.')
      for (const r of current) {
        const entry = rows.find((x) => x.id === r.id)!
        const quantity = entry.quantity
        check(entry.version === r.version, r.title + ' · stan się zmienił. Odśwież i sprawdź ponownie.')
        check(!approve || !r.review, r.title + ' · administrator musi rozstrzygnąć uwagi na karcie.')
        const free = r.copies.filter((c) => !c.busy && c.status !== 'repair')
        const minimum = r.copies.length - free.length
        check(quantity >= minimum, r.title + ' · uwzględnij wypożyczone sztuki i naprawy.')
        const recorded = r.pending && !r.stale && quantity === r.quantity
        const now = new Date(),
          who = a.staff.staff || a.staff.actorId
        const data = {
          quantity,
          revision: randomUUID(),
          fingerprint: r.fingerprint,
          countedBy: recorded ? r.by! : who,
          countedAt: recorded ? new Date(r.date!) : now,
          approvedBy: approve ? who : null,
          approvedAt: approve ? now : null,
        }
        const added: string[] = []
        if (approve) {
          check(
            quantity >= r.copies.length || quantity === minimum,
            r.title + ' · wybierz na karcie konkretne kody do wycofania, potem sprawdź spis ponownie.',
          )
          const retire = quantity < r.copies.length
          await tx.libraryCopy.updateMany({
            where: { id: { in: free.filter((c) => retire || c.status === 'pending').map((c) => c.id) } },
            data: { status: retire ? 'retired' : 'ready' },
          })
          for (let n = r.copies.length; n < quantity; n++) {
            const code = 'W-' + randomUUID().slice(0, 8).toUpperCase()
            await tx.libraryCopy.create({
              data: { collectionId: r.id, centerId: center, status: 'ready', code },
            })
            added.push(code)
          }
          await tx.libraryCollection.update({
            where: { id: r.id },
            data: center === 'PUL' ? { pulVerified: true } : { jagVerified: true },
          })
        }
        const key = { collectionId: r.id, centerId: center }
        await tx.libraryCount.upsert({
          where: { collectionId_centerId: key },
          create: { ...key, ...data },
          update: data,
        })
        await tx.libraryAudit.create({
          data: {
            actorId: a.staff.actorId,
            action: approve ? 'library.count.approve' : 'library.count.submit',
            detail: JSON.stringify({ ...key, ...data, before: r.copies, added }),
          },
        })
      }
    },
    { timeout: 30000 },
  )
}
