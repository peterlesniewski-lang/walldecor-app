import { checkout, parseIds } from './cart'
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

import { changeErrors, fieldHints, issueErrors, validPhone, type Fields } from './validation'

export class LoanError extends Error {
  constructor(
    message: string,
    readonly fields?: Fields,
  ) {
    super(message)
  }
}
function checkFields(fields: Fields) {
  const first = Object.values(fields).find(Boolean)
  if (first) throw new LoanError(first, fields)
}
const include = {
  items: {
    orderBy: { id: 'asc' },
    include: {
      copy: {
        select: {
          code: true,
          shelf: true,
          collection: { select: { cover: { select: { revision: true } } } },
        },
      },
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
      phone: z.string().trim().refine(validPhone),
      issued: CashierDateSchema,
      due: CashierDateSchema.optional(),
      deposit: CashierMoneySchema,
      method: z.enum(issueMethods),
      transition: z.literal(true).optional(),
      items: z
        .array(z.union([z.string().trim().min(1).max(150), z.number().int().positive().max(2147483647)]))
        .min(1)
        .max(100),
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
    include: {
      ...include,
      contacts: {
        orderBy: { id: 'desc' },
        select: { id: true, kind: true, body: true, due: true, staff: true, createdAt: true },
      },
    },
    orderBy: { id: 'desc' },
  })
  const centers = await db.libraryCenter.findMany({
    where: { enabled: true, ...(centerId ? { id: centerId } : {}) },
    select: { id: true },
  })
  const enabled = centers.map((c) => c.id)
  const copies = await db.libraryCopy.findMany({
    where: {
      ...(centerId ? { centerId } : {}),
      status: 'ready',
      collection: { archived: false, review: '' },
    },
    select: {
      id: true,
      code: true,
      shelf: true,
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
  // Legacy loans have only a typed name. Never infer a physical copy or use fuzzy matches.
  const photos = await db.libraryCover.findMany({ select: { collectionId: true, revision: true } })
  const namedCovers: NamedCover[] = []
  const transitional = centerId ? !enabled.includes(centerId) : enabled.length < 2
  const cards = await db.libraryCollection.findMany({
    select: { id: true, name: true, archived: true, review: true, brand: true, aliases: true, tags: true },
    orderBy: { name: 'asc' },
  })
  if (photos.length) {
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
  const deadlines = new Map<number, string>()
  for (const loan of loans) {
    const current = snapshot(loan)
    for (const i of current.remaining) if (i.copyId) deadlines.set(i.copyId, current.due)
  }
  const openNames = new Set(
    loans.flatMap((l) =>
      l.items
        .filter((i) => !i.copyId && i.returnedAtVersion === null)
        .map((i) => l.centerId + ':' + normalize(i.name)),
    ),
  )
  return {
    catalog: transitional
      ? cards
          .filter((c) => !c.archived)
          .map(({ id, name, brand, aliases, tags, review }) => ({
            id,
            name,
            brand,
            aliases,
            tags,
            ...(review ? { blocked: true } : {}),
          }))
      : [],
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
      due: deadlines.get(copy.id),
      manualConflict:
        openNames.has(copy.centerId + ':' + normalize(collection.name)) ||
        openNames.has(copy.centerId + ':' + normalize(copy.code)),
    })),
  }
}

export async function resolveBasket(
  db: Prisma.TransactionClient,
  value: string,
  data: Awaited<ReturnType<typeof register>>,
) {
  const { centerId, copies, loans, enabled } = data
  if (!centerId) return null
  const manualIds = parseIds(value)
    .filter((id) => id < 0)
    .map((id) => -id)
  const pending = manualIds.length
    ? await db.libraryCollection.findMany({
        where: {
          id: { in: manualIds },
          archived: false,
          review: '',
          copies: { some: { centerId, status: 'pending' } },
        },
        select: { id: true },
      })
    : []
  const catalog = data.catalog.filter((c) => pending.some((p) => p.id === c.id))
  const open = new Set(
    loans.flatMap((l) =>
      l.items.filter((i) => !i.copyId && i.returnedAtVersion === null).map((i) => normalize(i.name)),
    ),
  )
  return checkout(value, centerId, copies, catalog, enabled.includes(centerId), open)
}

export async function record(
  db: PrismaClient,
  userId: string | undefined,
  input: unknown,
  selected?: string,
) {
  const parsed = command.safeParse(input)
  if (!parsed.success) {
    const fields: Fields = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof Fields
      if (Object.hasOwn(fieldHints, key)) fields[key] = fieldHints[key]
    }
    checkFields(fields)
    throw new LoanError('Nie rozpoznano danych wypożyczenia. Odśwież rejestr.')
  }
  const c = parsed.data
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
        checkFields(issueErrors({ ...c, due }, now))
        const salon = await tx.libraryCenter.findUnique({ where: { id: c.centerId } })
        const ids = c.items.filter((i): i is number => typeof i === 'number')
        const names = c.items.filter((i): i is string => typeof i === 'string')
        if (salon?.enabled ? names.length || c.transition : ids.length && !c.transition)
          throw new LoanError('Tryb wydawania w salonie się zmienił. Odśwież listę wzorników.')
        const manual = names.length ? await issueNames(tx, c.centerId, names) : []
        const linked = ids.length ? await issueCopies(tx, c.centerId, ids) : []
        let m = 0,
          k = 0
        const items = c.items.map((item) => (typeof item === 'string' ? manual[m++] : linked[k++]))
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
      checkFields(changeErrors(loan, c, now))
      const changed = await tx.sampleLoan.updateMany({
        where: { id: c.id, version: c.version },
        data: { version },
      })
      if (!changed.count) throw conflict
      const event = { ...staff, loanId: c.id, version }
      if (c.kind === 'deadline') {
        if (!s.remaining.length) throw new LoanError('Wybierz nowy termin dla wydanych wzorników.')
        await tx.sampleLoanEvent.create({ data: { ...event, day: now, newDue: c.due } })
      } else {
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
  const ready = await tx.libraryCopy.findMany({
    where: { centerId, status: 'ready', collection: { archived: false, review: '' } },
    select: { code: true, collection: { select: { name: true } } },
  })
  const coded = new Set(ready.flatMap((c) => [normalize(c.code), normalize(c.collection.name)]))
  const index = names.findIndex((n) => coded.has(normalize(n)))
  if (index >= 0) {
    const message =
      'Ten wzornik ma kod. Wybierz egzemplarz z listy lub zeskanuj QR. Jeśli to inna sztuka bez kodu, dopisz jej numer.'
    throw new LoanError(message, { [`book${index}`]: message })
  }
  const busy = await tx.sampleLoanItem.findFirst({
    where: { activeKey: { in: items.map((i) => i.activeKey) } },
    include: { loan: { include } },
  })
  if (busy) {
    const message =
      busy.name + ' jest już wypożyczony (' + numberOf(busy.loan) + '). Dla innego egzemplarza dopisz numer.'
    throw new LoanError(message, {
      [`book${items.findIndex((i) => i.activeKey === busy.activeKey)}`]: message,
    })
  }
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
  const keys = copies.flatMap((c) => [c.collection.name, c.code].map((n) => centerId + ':' + normalize(n)))
  const manual = await tx.sampleLoanItem.findFirst({
    where: { activeKey: { in: keys }, copyId: null, returnedAtVersion: null },
  })
  if (manual) {
    const message =
      manual.name +
      ' występuje w otwartym wydaniu bez kodu. Sprawdź zwrot lub przypisanie przed kolejnym wydaniem.'
    throw new LoanError(message, { items: message })
  }
  const byId = new Map(copies.map((copy) => [copy.id, copy]))
  return ids.map((copyId) => {
    const copy = byId.get(copyId)
    if (!copy) {
      const message = 'Wybrany egzemplarz jest już zajęty lub niedostępny w tym salonie. Sprawdź listę.'
      throw new LoanError(message, { items: message })
    }
    return { copyId, copyCode: copy.code, name: copy.collection.name, activeKey: 'copy:' + copyId }
  })
}

// A matching name is a reason to check the register, never proof of a physical assignment.
export async function manualConflicts(db: Prisma.TransactionClient) {
  const rows = await db.sampleLoanItem.findMany({
    where: { copyId: null, returnedAtVersion: null },
    select: { activeKey: true },
  })
  const keys = new Set(rows.map((r) => r.activeKey))
  return (center: string, name: string, code: string) =>
    [name, code].some((v) => keys.has(center + ':' + normalize(v)))
}

// Separate from financial and receipt events. Never increment the document version for a staff note.
const contactSchema = z
  .object({
    ...base,
    kind: z.enum(['note', 'sms', 'call']),
    body: z.string().trim().max(1000),
  })
  .strict()

export async function addContact(
  db: PrismaClient,
  user: string | undefined,
  input: unknown,
  selected?: string,
) {
  const parsed = contactSchema.safeParse(input)
  if (!parsed.success) throw new LoanError('Sprawdź dane kontaktu. Notatka może mieć do 1000 znaków.')
  const { id, version, kind, body } = parsed.data
  if (kind === 'note' && !body) throw new LoanError('Wpisz treść notatki.')
  return db.$transaction(async (tx) => {
    const access = await actor(tx, user)
    const center = selectedCenter(access, selected)
    const loan = await tx.sampleLoan.findFirst({
      where: { id, ...(center ? { centerId: center } : {}) },
      include,
    })
    if (!loan) throw new LoanError('Wypożyczenie niedostępne.')
    if (loan.version !== version)
      throw new LoanError('Wypożyczenie zmieniło się. Sprawdź aktualny termin i zwroty.')
    const { due, remaining } = snapshot(loan)
    if (kind !== 'note' && !remaining.length) throw new LoanError('Wszystkie wzorniki zostały zwrócone.')
    await tx.sampleLoanContact.create({ data: { ...access.staff, loanId: id, kind, body, due } })
  })
}

// Library gets only the expected return day for a physical copy, never borrower data.
export async function returnDays(db: Prisma.TransactionClient, collectionId?: number) {
  const items = await db.sampleLoanItem.findMany({
    where: {
      returnedAtVersion: null,
      copyId: { not: null },
      ...(collectionId ? { copy: { collectionId } } : {}),
    },
    select: {
      copyId: true,
      loan: {
        select: {
          originalDue: true,
          events: {
            where: { newDue: { not: null } },
            orderBy: { version: 'desc' },
            take: 1,
            select: { newDue: true },
          },
        },
      },
    },
  })
  return new Map(items.map((i) => [i.copyId!, i.loan.events[0]?.newDue ?? i.loan.originalDue]))
}
