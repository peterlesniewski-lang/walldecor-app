import { staffSalons } from '@/lib/accounts/salons'
import { z } from 'zod'
import { Prisma, type PrismaClient } from '@/generated/prisma'
import { CashierCenterSchema, CashierDateSchema, CashierMoneySchema } from '@/lib/cashier/contracts'
import {
  coverName,
  type NamedCover,
  architectMethod,
  defaultDue,
  issueMethods,
  methods,
  normalize,
  numberOf,
  snapshot,
  today,
} from './model'

export class LoanError extends Error {}
const include = {
  items: {
    orderBy: { id: 'asc' },
    include: {
      copy: { select: { code: true, collection: { select: { cover: { select: { revision: true } } } } } },
    },
  },
  events: { orderBy: { version: 'asc' } },
} as const
const base = { id: z.number().int().positive(), version: z.number().int().nonnegative() }
const command = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('issue'),
      centerId: CashierCenterSchema,
      customer: z.string().trim().min(1).max(150),
      office: z.string().trim().max(150).optional(),
      phone: z
        .string()
        .trim()
        .regex(/^[+0-9 ()-]{6,30}$/)
        .refine((v) => v.replace(/\D/g, '').length >= 6),
      issued: CashierDateSchema,
      due: CashierDateSchema.optional(),
      deposit: CashierMoneySchema,
      method: z.enum(issueMethods),
      items: z.union([
        z.array(z.string().trim().min(1).max(150)).min(1).max(100),
        z.array(z.number().int().positive().max(2147483647)).min(1).max(100),
      ]),
    })
    .strict(),
  z.object({ ...base, kind: z.literal('deadline'), due: CashierDateSchema }).strict(),
  z
    .object({
      ...base,
      kind: z.literal('return'),
      day: CashierDateSchema,
      items: z.array(z.number().int().positive()),
      refund: CashierMoneySchema,
      method: z.enum(methods).nullable(),
    })
    .strict(),
])
export async function actor(db: Prisma.TransactionClient, id?: string) {
  const denied = new LoanError(
    'Dostęp wymaga aktywnego konta administratora lub przypisania pracownika do salonu.',
  )
  if (!id) throw denied
  const user = await db.user.findUnique({
    where: { id },
    select: {
      name: true,
      isActive: true,
      mustChangePassword: true,
      salonAccess: true,
      role: true,
      employee: { select: { active: true, costCenterId: true } },
    },
  })
  if (!user?.isActive || user.mustChangePassword) throw denied
  const staff = { actorId: id, staff: user.name }
  if (user.role === 'ADMIN') return { staff, role: user.role, centerId: null, home: null }
  if (!['EMPLOYEE', 'MANAGER'].includes(user.role) || !user.employee?.active) throw denied
  const home = user.employee.costCenterId
  const centers = staffSalons(user.salonAccess, home)
  if (!centers.length) throw denied
  return { staff, role: user.role, centerId: centers.length === 2 ? null : centers[0], home }
}

function selectedCenter(access: Awaited<ReturnType<typeof actor>>, requested?: string) {
  if (requested && requested !== 'PUL' && requested !== 'JAG') throw new LoanError('Wybierz salon.')
  if (access.centerId && requested && requested !== access.centerId)
    throw new LoanError('Wybierz swój salon.')
  if (!access.centerId && access.role !== 'ADMIN' && !requested) throw new LoanError('Wybierz salon.')
  return requested || access.centerId
}

export async function register(db: PrismaClient, userId?: string, requested?: string) {
  const access = await actor(db, userId)
  const centerId = selectedCenter(access, requested)
  const { staff } = access
  const loans = await db.sampleLoan.findMany({
    where: centerId ? { centerId } : {},
    include,
    orderBy: { id: 'desc' },
  })
  const centers = await db.libraryCenter.findMany({
    where: { enabled: true, ...(centerId ? { id: centerId } : {}) },
    select: { id: true },
  })
  const enabled = centers.map((c) => c.id)
  const copies = enabled.length
    ? await db.libraryCopy.findMany({
        where: { centerId: { in: enabled }, status: 'ready', collection: { archived: false, review: '' } },
        select: {
          id: true,
          code: true,
          centerId: true,
          collection: {
            select: {
              name: true,
              cover: { select: { revision: true } },
              brand: true,
              aliases: true,
              tags: true,
              searchText: true,
            },
          },
          _count: { select: { items: { where: { returnedAtVersion: null } } } },
        },
        orderBy: [{ collection: { name: 'asc' } }, { code: 'asc' }],
      })
    : []
  // Legacy loans have only a typed name. Never infer a physical copy or use fuzzy matches.
  const photos = await db.libraryCover.findMany({ select: { collectionId: true, revision: true } })
  const namedCovers: NamedCover[] = []
  if (photos.length) {
    const cards = await db.libraryCollection.findMany({ select: { id: true, name: true, archived: true } })
    const unique = new Map<string, number>()
    for (const card of cards) {
      const key = coverName(card.name)
      unique.set(key, unique.has(key) ? 0 : card.id)
    }
    const revisions = new Map(photos.map((p) => [p.collectionId, p.revision]))
    for (const card of cards) {
      const revision = revisions.get(card.id)
      if (revision && !card.archived && unique.get(coverName(card.name)) === card.id)
        namedCovers.push({ name: card.name, revision })
    }
  }
  return {
    namedCovers,
    centerId,
    staff: staff.staff,
    loans,
    day: today(),
    enabled,
    copies: copies.map(({ _count, collection, ...copy }) => ({
      ...copy,
      ...collection,
      busy: _count.items > 0,
    })),
  }
}

export async function record(
  db: PrismaClient,
  userId: string | undefined,
  input: unknown,
  selected?: string,
) {
  const parsed = command.safeParse(input)
  if (!parsed.success)
    throw new LoanError(
      'Sprawdź daty, telefon, kwotę i wymagane pola. Podaj do 100 wzorników, każdy do 150 znaków.',
    )
  const c = parsed.data
  if (c.kind === 'issue' && (c.method === architectMethod) !== (c.deposit === 0))
    throw new LoanError(
      'Dla biura archi kaucja wynosi 0 zł. Przy pozostałych formach płatności podaj kwotę większą od zera.',
    )
  const conflict = new LoanError(
    'Wpis zmienił się na innym stanowisku. Odśwież rejestr i sprawdź stan przed ponownym zapisem.',
  )
  try {
    return await db.$transaction(async (tx) => {
      const access = await actor(tx, userId)
      const { staff } = access
      const centerId = selectedCenter(access, selected || (c.kind === 'issue' ? c.centerId : undefined))
      const now = today()
      if (c.kind === 'issue') {
        if (centerId && centerId !== c.centerId) throw new LoanError('Wybierz swój salon.')
        const due = c.due ?? defaultDue(c.issued)
        if (c.issued > now || due < c.issued)
          throw new LoanError('Data wydania nie może być przyszła, a termin nie może poprzedzać wydania.')
        const salon = await tx.libraryCenter.findUnique({ where: { id: c.centerId } })
        const ids = c.items.filter((i): i is number => typeof i === 'number')
        if (Boolean(salon?.enabled) !== Boolean(ids.length))
          throw new LoanError('Tryb wydawania w salonie się zmienił. Sprawdź listę wzorników.')
        const items = ids.length
          ? await issueCopies(tx, c.centerId, ids)
          : await issueNames(
              tx,
              c.centerId,
              c.items.filter((i): i is string => typeof i === 'string'),
            )
        return tx.sampleLoan.create({
          data: {
            ...staff,
            centerId: c.centerId,
            customer: c.customer,
            office: c.method === architectMethod ? (c.office ?? '') : '',
            phone: c.phone,
            issued: c.issued,
            originalDue: due,
            deposit: c.deposit,
            method: c.method,
            items: { create: items },
          },
          include,
        })
      }
      const loan = await tx.sampleLoan.findFirst({
        where: { id: c.id, ...(centerId ? { centerId } : {}) },
        include,
      })
      if (!loan) throw new LoanError('Wypożyczenie niedostępne.')
      if (loan.version !== c.version) throw conflict
      const s = snapshot(loan),
        version = c.version + 1
      const changed = await tx.sampleLoan.updateMany({
        where: { id: c.id, version: c.version },
        data: { version },
      })
      if (!changed.count) throw conflict
      const event = { ...staff, loanId: c.id, version }
      if (c.kind === 'deadline') {
        if (!s.remaining.length || c.due < loan.issued || c.due === s.due)
          throw new LoanError('Wybierz nowy termin dla wydanych wzorników.')
        await tx.sampleLoanEvent.create({ data: { ...event, day: now, newDue: c.due } })
      } else {
        const previousReturn = loan.events.filter((e) => !e.newDue).at(-1)
        if (c.day < (previousReturn?.day ?? loan.issued) || c.day > now)
          throw new LoanError('Sprawdź datę zwrotu względem wydania, poprzedniego zwrotu i dzisiejszej daty.')
        if (!c.items.length && !c.refund)
          throw new LoanError('Zaznacz oddane wzorniki lub podaj zwróconą kwotę.')
        if (c.refund > s.balance || (c.refund && !c.method))
          throw new LoanError('Sprawdź saldo i sposób zwrotu kaucji.')
        const updated = await tx.sampleLoanItem.updateMany({
          where: { loanId: c.id, id: { in: c.items }, returnedAtVersion: null },
          data: { returnedAtVersion: version, activeKey: null },
        })
        if (updated.count !== c.items.length) throw conflict
        await tx.sampleLoanEvent.create({
          data: { ...event, day: c.day, refund: c.refund, method: c.refund ? c.method : null },
        })
      }
      return tx.sampleLoan.findUniqueOrThrow({ where: { id: c.id }, include })
    })
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2034', 'P1008'].includes(error.code)
    )
      throw conflict
    throw error
  }
}

async function issueNames(tx: Prisma.TransactionClient, centerId: string, names: string[]) {
  const items = names.map((name) => ({ name, activeKey: centerId + ':' + normalize(name) }))
  if (new Set(items.map((i) => i.activeKey)).size !== items.length || items.some((i) => !normalize(i.name)))
    throw new LoanError('Podaj różne nazwy. Przy kilku egzemplarzach dopisz numer każdego z nich.')
  const busy = await tx.sampleLoanItem.findFirst({
    where: { activeKey: { in: items.map((i) => i.activeKey) } },
    include: { loan: { include } },
  })
  if (busy)
    throw new LoanError(
      busy.name + ' jest już wypożyczony (' + numberOf(busy.loan) + '). Dla innego egzemplarza dopisz numer.',
    )
  return items
}

async function issueCopies(tx: Prisma.TransactionClient, centerId: string, ids: number[]) {
  if (new Set(ids).size !== ids.length) throw new LoanError('Wybierz każdy egzemplarz tylko raz.')
  const copies = await tx.libraryCopy.findMany({
    where: {
      id: { in: ids },
      centerId,
      status: 'ready',
      collection: { archived: false, review: '' },
      items: { none: { returnedAtVersion: null } },
    },
    select: { id: true, code: true, collection: { select: { name: true } } },
  })
  const byId = new Map(copies.map((copy) => [copy.id, copy]))
  return ids.map((copyId) => {
    const copy = byId.get(copyId)
    if (!copy)
      throw new LoanError('Wybrany egzemplarz jest już zajęty lub niedostępny w tym salonie. Sprawdź listę.')
    return { copyId, copyCode: copy.code, name: copy.collection.name, activeKey: 'copy:' + copyId }
  })
}
