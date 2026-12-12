import { fullName, parts, brandList, canonicalBrand } from './names'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { PrismaClient } from '@/generated/prisma'
import { actor, LoanError } from '@/lib/loans/service'
import { normalize } from '@/lib/loans/model'

const id = z.coerce.number().int().positive()
const center = z.enum(['PUL', 'JAG'])
const name = z.string().trim().min(1).max(150)
const note = z.string().trim().max(2000)
const revision = { id, updated: z.string().datetime() }
const terms = {
  validUntil: z
    .union([z.iso.date(), z.literal('')])
    .nullable()
    .transform((v) => v || null)
    .optional(),
  cost: z
    .string()
    .trim()
    .regex(/^(?:\d{1,7}(?:[.,]\d{1,2})?)?$/)
    .nullable()
    .transform((v) => {
      if (!v) return null
      const [whole, fraction = ''] = v.split(/[.,]/)
      return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
    })
    .optional(),
}
const op = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new'), name, brand: note, ...terms }),
  z.object({
    kind: z.literal('edit'),
    ...terms,
    ...revision,
    name,
    brand: note,
    aliases: note,
    tags: note,
    editorial: note,
    resolve: z.string().optional(),
  }),
  z.object({ kind: z.literal('archive'), ...revision, archive: z.enum(['yes', 'no']) }),
  z.object({
    kind: z.literal('add'),
    ...revision,
    center,
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{0,24}$/),
  }),
  z.object({
    kind: z.literal('copy'),
    ...revision,
    copy: id,
    center,
    status: z.enum(['pending', 'ready', 'repair', 'retired']),
  }),
  z.object({ kind: z.literal('verify'), ...revision, center }),
  z.object({ kind: z.literal('request'), center, name }),
  z.object({ kind: z.literal('close'), id }),
  z.object({ kind: z.literal('source'), id, target: id.nullable(), reason: note.min(1) }),
  z.object({
    kind: z.literal('activate'),
    center,
    links: z.record(z.string(), id),
    confirm: z.literal('yes'),
  }),
])
function requireThat(ok: unknown, message = 'Brak uprawnień.'): asserts ok {
  if (!ok) throw new LoanError(message)
}
const verified = (s: string) => (s === 'PUL' ? 'pulVerified' : 'jagVerified')
const unique = (values: string[]) =>
  [
    ...new Map(
      values
        .map((v) => v.trim())
        .filter(Boolean)
        .map((v) => [v.toLocaleLowerCase('pl'), v]),
    ).values(),
  ].join(', ')

export async function change(db: PrismaClient, user: string | undefined, input: unknown) {
  const parsed = op.safeParse(input)
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path[0])
    if (fields.includes('validUntil'))
      throw new LoanError('Podaj poprawną datę ważności kolekcji lub zostaw pole puste.')
    if (fields.includes('cost'))
      throw new LoanError('Koszt wzornika podaj w złotych, od 0 do 9 999 999,99, z dokładnością do grosza.')
    throw new LoanError('Sprawdź wymagane pola, długość nazwy i kod egzemplarza.')
  }
  const c = parsed.data
  return db.$transaction(
    async (tx) => {
      const a = await actor(tx, user),
        admin = a.role === 'ADMIN'
      const own = (s: string) =>
        admin || (a.role === 'MANAGER' && a.home === s && (!a.centerId || a.centerId === s))
      let selected: number | undefined, before: unknown
      if (c.kind === 'new' || c.kind === 'edit') {
        const cards = await tx.libraryCollection.findMany({ select: { name: true, brand: true } })
        c.brand = canonicalBrand(c.brand, brandList(cards))
      }
      if (c.kind === 'request') {
        requireThat(!a.centerId || a.centerId === c.center)
        await tx.libraryRequest.create({ data: { centerId: c.center, name: c.name } })
      } else if (c.kind === 'close') {
        requireThat(admin)
        await tx.libraryRequest.update({ where: { id: c.id }, data: { closed: true } })
      } else if (c.kind === 'new') {
        c.name = fullName(c.name, c.brand)
        requireThat(c.name.length <= 150, 'Producent i wzornik mogą mieć łącznie do 150 znaków.')
        const names = await tx.libraryCollection.findMany({ select: { name: true } })
        requireThat(
          !names.some((n) => normalize(n.name) === normalize(c.name)),
          'Taka nazwa już istnieje. Sprawdź także archiwum lub dopisz wydanie.',
        )
        selected = (
          await tx.libraryCollection.create({
            data: { name: c.name, brand: c.brand, validUntil: c.validUntil, costCents: c.cost },
          })
        ).id
      } else if (c.kind === 'source') {
        requireThat(admin)
        const source = await tx.librarySource.findUniqueOrThrow({ where: { id: c.id } })
        before = { collectionId: source.collectionId, reason: source.reason }
        if (c.target !== null) await tx.libraryCollection.findUniqueOrThrow({ where: { id: c.target } })
        await tx.librarySource.update({ where: { id: c.id }, data: { collectionId: c.target, reason: '' } })
        selected = c.target ?? undefined
      } else if (c.kind === 'activate') {
        requireThat(admin)
        const mode = await tx.libraryCenter.findUnique({ where: { id: c.center } })
        requireThat(!mode?.enabled, 'Salon już korzysta z Biblioteki.')
        const open = await tx.sampleLoanItem.findMany({
          where: { loan: { centerId: c.center }, returnedAtVersion: null, copyId: null },
          select: { id: true },
        })
        const ids = open.map((i) => c.links[String(i.id)])
        requireThat(
          ids.every(Boolean) &&
            new Set(ids).size === ids.length &&
            Object.keys(c.links).length === open.length,
          'Lista wydań zmieniła się lub wskazano tę samą sztukę dwukrotnie. Odśwież listę.',
        )
        const where = { centerId: c.center, status: 'ready', collection: { archived: false, review: '' } }
        requireThat(
          (await tx.libraryCopy.count({ where })) > 0,
          'Najpierw potwierdź co najmniej jeden egzemplarz w salonie.',
        )
        requireThat(
          (await tx.libraryCopy.count({
            where: { ...where, id: { in: ids }, items: { none: { returnedAtVersion: null } } },
          })) === ids.length,
          'Każda otwarta pozycja wymaga potwierdzonej sztuki z tego salonu.',
        )
        for (const i of open) {
          const copyId = c.links[String(i.id)]
          await tx.sampleLoanItem.update({
            where: { id: i.id },
            data: { copyId, activeKey: 'copy:' + copyId },
          })
        }
        await tx.libraryCenter.upsert({
          where: { id: c.center },
          create: { id: c.center, enabled: true },
          update: { enabled: true },
        })
      } else {
        const row = await tx.libraryCollection.findUniqueOrThrow({ where: { id: c.id } })
        requireThat(
          row.updatedAt.toISOString() === c.updated,
          'Karta się zmieniła. Odśwież ją przed zapisem.',
        )
        selected = row.id
        if (c.kind === 'edit') {
          requireThat(admin)
          const previous = parts(row.name, row.brand)
          c.name =
            previous.title === c.name && previous.brand === c.brand ? row.name : fullName(c.name, c.brand)
          requireThat(c.name.length <= 150, 'Producent i wzornik mogą mieć łącznie do 150 znaków.')
          before = {
            name: row.name,
            brand: row.brand,
            aliases: row.aliases,
            tags: row.tags,
            editorial: row.editorial,
            validUntil: row.validUntil,
            costCents: row.costCents,
            review: row.review,
          }
          if (c.resolve === 'yes' && row.review)
            await tx.librarySource.updateMany({
              where: { collectionId: row.id, reason: row.review },
              data: { reason: '' },
            })
          if (c.name !== row.name)
            requireThat(
              !(
                await tx.libraryCollection.findMany({
                  where: { id: { not: row.id } },
                  select: { name: true },
                })
              ).some((other) => normalize(other.name) === normalize(c.name)),
              'Ta nazwa jest już zajęta.',
            )
          await tx.libraryCollection.update({
            where: { id: row.id },
            data: {
              name: c.name,
              brand: c.brand,
              aliases: unique([...c.aliases.split(','), ...(c.name !== row.name ? [row.name] : [])]),
              tags: unique(c.tags.split(',')),
              editorial: c.editorial,
              validUntil: c.validUntil,
              costCents: c.cost,
              review: c.resolve === 'yes' ? '' : row.review,
            },
          })
        } else if (c.kind === 'archive') {
          requireThat(admin)
          requireThat(
            !(await tx.sampleLoanItem.count({
              where: { copy: { collectionId: row.id }, returnedAtVersion: null },
            })),
            'Najpierw przyjmij wszystkie zwroty.',
          )
          await tx.libraryCollection.update({
            where: { id: row.id },
            data: { archived: c.archive === 'yes' },
          })
        } else {
          requireThat(c.kind === 'add' ? !a.centerId || a.centerId === c.center : own(c.center))
          requireThat(!row.archived, 'Najpierw przywróć kolekcję.')
          const flags: Record<string, boolean> = { [verified(c.center)]: false }
          if (c.kind === 'verify') {
            requireThat(!row.review, 'Najpierw rozstrzygnij uwagi do kolekcji.')
            requireThat(
              !(await tx.libraryCopy.count({
                where: { collectionId: row.id, centerId: c.center, status: 'pending' },
              })),
              'Najpierw sprawdź każdą sztukę.',
            )
            flags[verified(c.center)] = true
          } else if (c.kind === 'add') {
            const created = await tx.libraryCopy.create({
              data: {
                collectionId: row.id,
                centerId: c.center,
                code: c.code || 'W-' + randomUUID().slice(0, 8).toUpperCase(),
              },
            })
            before = { created: created.id, code: created.code }
          } else {
            const copy = await tx.libraryCopy.findFirstOrThrow({
              where: { id: c.copy, collectionId: row.id },
            })
            requireThat(own(copy.centerId))
            requireThat(
              c.status !== 'ready' || !row.review,
              'Administrator musi najpierw rozstrzygnąć uwagi do kolekcji.',
            )
            requireThat(
              !(await tx.sampleLoanItem.count({ where: { copyId: copy.id, returnedAtVersion: null } })),
              'Egzemplarz jest wypożyczony. Najpierw przyjmij zwrot.',
            )
            before = copy
            flags[verified(copy.centerId)] = false
            await tx.libraryCopy.update({
              where: { id: copy.id },
              data: {
                centerId: c.center,
                status: c.status,
                ...(copy.centerId !== c.center ? { shelf: '' } : {}),
              },
            })
          }
          await tx.libraryCollection.update({
            where: { id: row.id },
            data: { ...flags, updatedAt: new Date() },
          })
        }
      }
      await tx.libraryAudit.create({
        data: {
          actorId: a.staff.actorId,
          action: 'library.' + c.kind,
          detail: JSON.stringify({ selected, before, change: c }),
        },
      })
      return selected
    },
    { timeout: 30000 },
  )
}
