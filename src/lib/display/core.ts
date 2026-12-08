import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto'
import {
  Prisma,
  type CustomerDocument,
  type DisplaySession,
  type DisplayStation,
  type DocumentConfirmation,
  type PrismaClient,
} from '@/generated/prisma'
import { actor, LoanError } from '@/lib/loans/service'
import { numberOf, snapshot } from '@/lib/loans/model'
import type {
  Active,
  Asset,
  Center,
  Doc,
  Download,
  Mode,
  Panel,
  Phase,
  Phone,
  PhoneCommand,
  Purpose,
  StaffCommand,
  Tablet,
  TabletCommand,
} from './contract'
import {
  DisplayFileError,
  cleanupDisplayFiles,
  finishDisplayPdf,
  prepareLoanPdf,
  prepareUploadedPdf,
  previewDownloadHash,
  readDisplayFile,
  validateSignature,
} from './files'

const centers: Center[] = ['PUL', 'JAG']
const onlineMs = 15_000
const presentationMs = 180_000
const qrMs = 90_000
const phoneMs = 600_000
const pairingMs = 300_000
const processingMs = 120_000
const temporaryMs = 86_400_000
const pageSize = 25

export class DisplayError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
function check(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new DisplayError(status, message)
}
const inaccessible = 'Dokument lub stanowisko jest niedostępne.'
const changed = 'Prezentacja uległa zmianie. Odśwież ekran.'
const until = (ms: number) => new Date(Date.now() + ms)
const past = (date: Date) => date.getTime() <= Date.now()
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const randomToken = () => randomBytes(32).toString('base64url')
function derive(scope: string, value: string) {
  const secret = process.env.NEXTAUTH_SECRET
  check(secret, 503, 'Brak konfiguracji Ekranu klienta.')
  return createHmac('sha256', secret)
    .update('customer-display/' + scope + '/' + value)
    .digest('base64url')
}
const deviceToken = (pairingId: string) => 'device.' + derive('device', pairingId)
const grantToken = (id: string) => derive('download', id)
const assertCenter = (center: string): Center => {
  check(center === 'PUL' || center === 'JAG', 400, 'Wybierz salon.')
  return center
}
async function access(db: Prisma.TransactionClient, userId: string) {
  try {
    return await actor(db, userId)
  } catch (error) {
    if (error instanceof LoanError) throw new DisplayError(403, error.message)
    throw error
  }
}
type Access = Awaited<ReturnType<typeof access>>
function canManage(user: Access, center: string) {
  return (
    user.role === 'ADMIN' ||
    (user.role === 'MANAGER' && user.home === center && (!user.centerId || user.centerId === center))
  )
}
function canRead(user: Access, doc: Pick<CustomerDocument, 'centerId' | 'authorId' | 'source'>) {
  return (
    (!user.centerId || user.centerId === doc.centerId) &&
    (doc.source === 'loan' || canManage(user, doc.centerId) || user.staff.actorId === doc.authorId)
  )
}
function centerFor(user: Access, requested?: Center) {
  const center = assertCenter(requested ?? user.centerId ?? (user.home === 'JAG' ? 'JAG' : 'PUL'))
  check(!user.centerId || user.centerId === center, 403, 'Wybierz swój salon.')
  return center
}
async function isEnabled(db: Prisma.TransactionClient, centerId: string) {
  return Boolean((await db.displaySalon.findUnique({ where: { centerId } }))?.enabled)
}
async function requireEnabled(db: Prisma.TransactionClient, center: string) {
  check(await isEnabled(db, center), 403, 'Ekran klienta jest wyłączony w tym salonie.')
}
function online(station: DisplayStation) {
  return Boolean(
    station.deviceTokenHash && station.lastSeenAt && Date.now() - station.lastSeenAt.getTime() < onlineMs,
  )
}
function handleError(error: unknown): never {
  if (error instanceof DisplayFileError) throw new DisplayError(error.status, error.message)
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    ['P1008', 'P2002', 'P2024', 'P2028', 'P2034'].includes(error.code)
  )
    throw new DisplayError(409, 'Stanowisko jest w trakcie zmiany. Odśwież i spróbuj ponownie.')
  throw error
}
async function transaction<T>(db: PrismaClient, run: (tx: Prisma.TransactionClient) => Promise<T>) {
  try {
    return await db.$transaction(run)
  } catch (error) {
    handleError(error)
  }
}
type Event = {
  centerId: string
  stationId?: string
  documentId?: string
  actorId?: string
  sessionId?: string
}
async function event(db: Prisma.TransactionClient, context: Event, action: string) {
  await db.displayEvent.create({ data: { ...context, action } })
}
const sessionEvent = (s: DisplaySession & { document: CustomerDocument }) => ({
  centerId: s.document.centerId,
  stationId: s.stationId,
  documentId: s.documentId,
  sessionId: s.id,
  actorId: s.actorId,
})
const activeInclude = {
  document: true,
  confirmation: { select: { signer: true, signedAt: true, status: true } },
  grants: { where: { revokedAt: null, redeemedAt: null }, orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.DisplaySessionInclude
type Session = Prisma.DisplaySessionGetPayload<{ include: typeof activeInclude }>
type Signed = Pick<DocumentConfirmation, 'signer' | 'signedAt' | 'status'>
function docView(doc: CustomerDocument, signed?: Signed | null): Doc {
  return {
    id: doc.id,
    title: doc.title,
    center: assertCenter(doc.centerId),
    purpose: doc.purpose as Purpose,
    statement: doc.statement,
    pages: doc.pageCount,
    hash: doc.previewHash,
    createdAt: doc.createdAt.toISOString(),
    author: doc.authorName,
    loan: doc.loanId ?? undefined,
    version: doc.loanVersion ?? undefined,
    signer: signed?.status === 'signed' ? signed.signer : undefined,
    signedAt: signed?.status === 'signed' ? signed.signedAt.toISOString() : undefined,
    status: signed?.status ?? 'prepared',
  }
}
async function activeView(
  db: Prisma.TransactionClient,
  session: Session,
  exposeGrant: boolean,
): Promise<Active> {
  const grant = session.grants[0]
  let confirmation = session.confirmation
  if (session.status === 'signed' && !confirmation) {
    const signed = await loadSigned(db, session.documentId)
    if (signed) confirmation = { status: 'signed', signer: signed.signer, signedAt: signed.signedAt }
  }
  return {
    id: session.id,
    revision: session.revision,
    phase: session.status as Phase,
    doc: docView(session.document, confirmation),
    expiresAt: session.expiresAt.toISOString(),
    shownAt: session.shownAt?.toISOString(),
    grant:
      exposeGrant && grant && !past(grant.expiresAt)
        ? { token: grantToken(grant.id), expiresAt: grant.expiresAt.toISOString() }
        : undefined,
  }
}
async function stationById(db: Prisma.TransactionClient, centerId: string, id: string) {
  const station = await db.displayStation.findFirst({ where: { id, centerId } })
  check(station, 404, inaccessible)
  return station
}
async function documentById(db: Prisma.TransactionClient, user: Access, centerId: string, id: string) {
  const doc = await db.customerDocument.findFirst({ where: { id, centerId } })
  check(doc && canRead(user, doc), 404, inaccessible)
  return doc
}
async function findActive(db: Prisma.TransactionClient, stationId: string) {
  return db.displaySession.findUnique({ where: { activeSlot: stationId }, include: activeInclude })
}
async function close(db: Prisma.TransactionClient, session: Session, status: Phase, actorId?: string) {
  const updated = await db.displaySession.updateMany({
    where: { id: session.id, activeSlot: session.stationId, revision: session.revision },
    data: { activeSlot: null, closedAt: new Date(), status, revision: { increment: 1 } },
  })
  check(updated.count, 409, changed)
  await db.downloadGrant.updateMany({
    where: { sessionId: session.id, redeemedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  })
  await event(db, { ...sessionEvent(session), actorId }, status)
}
async function currentLoan(db: Prisma.TransactionClient, doc: CustomerDocument) {
  if (doc.source !== 'loan') return true
  const loan = await db.sampleLoan.findFirst({
    where: { id: doc.loanId!, centerId: doc.centerId },
    select: { version: true },
  })
  return loan?.version === doc.loanVersion
}
async function expireIfNecessary(db: Prisma.TransactionClient, session: Session) {
  if (past(session.expiresAt)) {
    await close(db, session, 'expired')
    return true
  }
  if (session.status === 'sign' && !(await currentLoan(db, session.document))) {
    await close(db, session, 'cancelled')
    return true
  }
  return false
}
function editable(user: Access, session: Session) {
  return user.staff.actorId === session.actorId || canManage(user, session.document.centerId)
}
async function ackGuard(db: Prisma.TransactionClient, id: string, revision: number) {
  const session = await db.displaySession.findUnique({ where: { id }, include: activeInclude })
  check(session?.activeSlot && session.revision === revision && !past(session.expiresAt), 409, changed)
  return session
}
const loanInclude = {
  items: { orderBy: { id: 'asc' } },
  events: { orderBy: { version: 'asc' } },
} satisfies Prisma.SampleLoanInclude
function loanStatement(loan: Prisma.SampleLoanGetPayload<{ include: typeof loanInclude }>, version: number) {
  const { event, returned } = snapshot(loan, version)
  if (!event)
    return 'Potwierdzam odbiór wymienionych wzorników i uzgodniony termin zwrotu oraz warunki kaucji podane w dokumencie.'
  if (event.newDue) return 'Potwierdzam nowy termin zwrotu wzorników wskazany w dokumencie.'
  if (returned.length > 0)
    return 'Potwierdzam zwrot wskazanych wzorników oraz rozliczenie wskazane w dokumencie.'
  return 'Potwierdzam rozliczenie kaucji wskazane w dokumencie.'
}
const statements: Record<Purpose, string> = {
  preview: '',
  receipt: 'Potwierdzam odbiór opisany w przedstawionym dokumencie.',
  order: 'Akceptuję przedstawioną wersję zamówienia wraz z jej treścią i warunkami.',
}
const subject = (doc: CustomerDocument) =>
  doc.source === 'loan' ? 'loan/' + doc.loanId + '/' + doc.loanVersion : 'pdf/' + doc.id
async function openSession(
  db: Prisma.TransactionClient,
  station: DisplayStation,
  doc: CustomerDocument,
  user: Access,
  mode: Mode,
) {
  check(online(station), 409, 'Tablet jest niepołączony.')
  const previous = await findActive(db, station.id)
  if (previous && !(await expireIfNecessary(db, previous))) {
    check(
      previous.actorId === user.staff.actorId && previous.status !== 'saving',
      409,
      'Stanowisko jest zajęte.',
    )
    await close(db, previous, 'closed', user.staff.actorId)
  }
  if (mode === 'sign') {
    check(doc.purpose !== 'preview', 400, 'Dokument przygotowano do podglądu.')
    check(await currentLoan(db, doc), 409, 'Wypożyczenie ma nowszą wersję. Wybierz aktualne potwierdzenie.')
    check(
      !(await db.documentConfirmation.findUnique({ where: { subject: subject(doc) }, select: { id: true } })),
      409,
      'To potwierdzenie zostało już przyjęte do podpisania. Otwórz je w historii.',
    )
  }
  const session = await db.displaySession.create({
    data: {
      stationId: station.id,
      activeSlot: station.id,
      documentId: doc.id,
      actorId: user.staff.actorId,
      actorName: user.staff.staff,
      statement: doc.statement,
      status: mode === 'sign' ? 'sign' : 'sent',
      expiresAt: until(presentationMs),
    },
    include: activeInclude,
  })
  await event(db, sessionEvent(session), session.status)
  return session
}

const archiveInclude = {
  sessions: {
    where: { confirmation: { isNot: null } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    include: { confirmation: { select: { signer: true, signedAt: true, status: true } } },
  },
} satisfies Prisma.CustomerDocumentInclude

async function panel(
  db: PrismaClient,
  user: Access,
  center: Center,
  search?: string,
  offset = 0,
): Promise<Panel> {
  const agentId = user.staff.actorId
  const manage = canManage(user, center)
  const [enabled, stations, docs] = await Promise.all([
    isEnabled(db, center),
    db.displayStation.findMany({ where: { centerId: center }, orderBy: { name: 'asc' } }),
    db.customerDocument.findMany({
      where: {
        centerId: center,
        ...(manage ? {} : { authorId: agentId }),
        ...(search ? { OR: [{ title: { contains: search } }, { reference: { contains: search } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: offset,
      take: pageSize + 1,
      include: archiveInclude,
    }),
  ])
  return {
    centers: user.centerId ? [assertCenter(user.centerId)] : centers,
    center,
    enabled,
    manage,
    admin: user.role === 'ADMIN',
    more: docs.length > pageSize,
    stations: await Promise.all(
      stations.map(async (station) => {
        const current = enabled ? await findActive(db, station.id) : null
        const busy = Boolean(current && !past(current.expiresAt))
        const previous = !busy
          ? await db.displaySession.findFirst({
              where: {
                stationId: station.id,
                ...(manage ? {} : { actorId: agentId }),
              },
              orderBy: { createdAt: 'desc' },
              include: activeInclude,
            })
          : null
        const session = busy ? current : previous
        const retryable = ['saving', 'failed'].includes(session?.confirmation?.status ?? '')
        const reportable =
          retryable ||
          (session?.closedAt &&
            Date.now() - session.closedAt.getTime() < presentationMs &&
            ['correction', 'refused', 'expired', 'cancelled'].includes(session.status))
        const detail =
          session && editable(user, session) && canRead(user, session.document) && (busy || reportable)
            ? await activeView(db, session, busy)
            : undefined
        if (!busy && retryable && detail) detail.phase = 'saving'
        return {
          id: station.id,
          name: station.name,
          online: enabled && online(station),
          paired: !!station.deviceTokenHash,
          busy,
          active: detail,
        }
      }),
    ),
    docs: docs.slice(0, pageSize).map((doc) => docView(doc, doc.sessions[0]?.confirmation)),
  }
}

export async function enabledCenters(db: PrismaClient, userId: string): Promise<Center[]> {
  const user = await access(db, userId)
  const enabled = await db.displaySalon.findMany({ where: { enabled: true }, select: { centerId: true } })
  return centers.filter(
    (center) => (!user.centerId || user.centerId === center) && enabled.some((s) => s.centerId === center),
  )
}

export async function loanSignatures(
  db: PrismaClient,
  userId: string,
  loans: { id: number }[],
): Promise<Record<string, Doc>> {
  const user = await access(db, userId)
  const ids = [...new Set(loans.map((loan) => loan.id))]
  const statuses: Record<string, Doc> = {}
  for (let start = 0; start < ids.length; start += 100) {
    const docs = await db.customerDocument.findMany({
      where: {
        source: 'loan',
        loanId: { in: ids.slice(start, start + 100) },
        ...(user.centerId ? { centerId: user.centerId } : {}),
        sessions: { some: { confirmation: { isNot: null } } },
      },
      include: archiveInclude,
    })
    for (const doc of docs) {
      if (canRead(user, doc))
        statuses[doc.loanId + ':' + doc.loanVersion] = docView(doc, doc.sessions[0]?.confirmation)
    }
  }
  return statuses
}

async function prepare(
  db: PrismaClient,
  userId: string,
  cmd: Extract<StaffCommand, { op: 'loan' | 'upload' }>,
  file?: Uint8Array,
) {
  const user = await access(db, userId)
  const center = centerFor(user, cmd.center)
  await requireEnabled(db, center)
  const loanId = cmd.loan
  const loan = loanId
    ? await db.sampleLoan.findFirst({ where: { id: loanId, centerId: center }, include: loanInclude })
    : null
  check(!loanId || loan, 404, 'Nie znaleziono wypożyczenia w tym salonie.')

  const base = { centerId: center, authorId: userId, authorName: user.staff.staff }
  let source: Pick<
    CustomerDocument,
    'source' | 'title' | 'reference' | 'purpose' | 'statement' | 'loanId' | 'loanVersion'
  >
  let prepared: Awaited<ReturnType<typeof prepareUploadedPdf>> | Awaited<ReturnType<typeof prepareLoanPdf>>
  if (cmd.op === 'loan') {
    check(loan && cmd.version >= 0 && cmd.version <= loan.version, 404, 'Nie znaleziono wersji wypożyczenia.')
    const existing = await db.customerDocument.findFirst({
      where: { source: 'loan', centerId: center, loanId, loanVersion: cmd.version, authorId: userId },
      include: archiveInclude,
      orderBy: { createdAt: 'desc' },
    })
    if (existing) return docView(existing, existing.sessions[0]?.confirmation)
    const number = numberOf(loan) + (cmd.version ? ' / ' + cmd.version : '')
    source = {
      source: 'loan',
      title: 'Potwierdzenie ' + number,
      reference: number,
      purpose: 'receipt',
      statement: loanStatement(loan, cmd.version),
      loanId: loan.id,
      loanVersion: cmd.version,
    }
    prepared = await prepareLoanPdf(loan, cmd.version)
  } else {
    check(file, 400, 'Wybierz plik PDF.')
    source = {
      source: 'pdf',
      title: cmd.title.trim(),
      reference: loan ? numberOf(loan) : null,
      purpose: cmd.purpose,
      statement: statements[cmd.purpose],
      loanId: loan?.id ?? null,
      loanVersion: null,
    }
    prepared = await prepareUploadedPdf(file, { allowSignedPreview: cmd.purpose === 'preview' })
  }
  return transaction(db, async (tx) => {
    centerFor(await access(tx, userId), center)
    await requireEnabled(tx, center)
    const doc = await tx.customerDocument.create({
      data: {
        ...base,
        ...source,
        originalHash: prepared.originalHash,
        previewHash: prepared.hash,
        pageCount: prepared.pages,
      },
    })
    await event(tx, { centerId: center, actorId: userId, documentId: doc.id }, 'prepared')
    return docView(doc)
  })
}

async function allowDownload(
  db: Prisma.TransactionClient,
  session: Session,
  pdfHash: string,
  purpose: 'signed' | 'preview',
) {
  const now = new Date()
  const id = randomUUID()
  const expiresAt = until(qrMs)
  await db.downloadGrant.updateMany({
    where: { session: { documentId: session.documentId }, redeemedAt: null, revokedAt: null },
    data: { revokedAt: now },
  })
  await db.downloadGrant.create({
    data: {
      id,
      sessionId: session.id,
      tokenHash: digest(grantToken(id)),
      pdfHash,
      purpose,
      expiresAt,
    },
  })
  await db.displaySession.update({
    where: { id: session.id },
    data: { expiresAt, revision: { increment: 1 } },
  })
  await event(db, sessionEvent(session), purpose === 'signed' ? 'signed-qr' : 'preview-qr')
}

async function loadSigned(db: Prisma.TransactionClient, docId: string) {
  return db.documentConfirmation.findFirst({
    where: { session: { documentId: docId }, status: 'signed', signedHash: { not: null } },
    select: { signedHash: true, signer: true, signedAt: true },
    orderBy: { signedAt: 'desc' },
  })
}

async function staffQr(db: PrismaClient, userId: string, cmd: Extract<StaffCommand, { op: 'qr' }>) {
  const user = await access(db, userId)
  const center = centerFor(user, cmd.center)
  await requireEnabled(db, center)
  const doc = await documentById(db, user, center, cmd.doc)
  const signed = await loadSigned(db, doc.id)
  check(signed?.signedHash || doc.purpose === 'preview', 409, 'Udostępnienie wymaga zapisania podpisu.')
  const hash =
    signed?.signedHash ??
    (await previewDownloadHash({
      hash: doc.previewHash,
      pages: doc.pageCount,
      title: doc.title,
      id: doc.id,
    }))
  await transaction(db, async (tx) => {
    const user = await access(tx, userId)
    centerFor(user, center)
    await requireEnabled(tx, center)
    await documentById(tx, user, center, doc.id)
    const station = await stationById(tx, center, cmd.station)
    check(online(station), 409, 'Tablet jest niepołączony.')
    let active = await findActive(tx, station.id)
    if (active && (await expireIfNecessary(tx, active))) active = null
    if (active && (active.actorId !== userId || active.status === 'saving'))
      throw new DisplayError(409, 'Stanowisko jest zajęte.')
    if (!active || active.documentId !== doc.id || (signed && active.status !== 'signed')) {
      check(signed, 409, 'Najpierw pokaż klientowi niepodpisany dokument.')
      const opened = await openSession(tx, station, doc, user, 'show')
      active = await tx.displaySession.update({
        where: { id: opened.id },
        data: { status: 'signed' },
        include: activeInclude,
      })
    }
    check(signed || active.status === 'sent' || active.status === 'shown', 409, changed)
    await allowDownload(tx, active, hash, signed ? 'signed' : 'preview')
  })
}

export async function staff(
  db: PrismaClient,
  userId: string,
  cmd: StaffCommand,
  file?: Uint8Array,
): Promise<Panel | Doc | { ok: true }> {
  const ok = { ok: true as const }
  try {
    if (cmd.op === 'panel') {
      const user = await access(db, userId)
      return panel(db, user, centerFor(user, cmd.center), cmd.search, cmd.offset)
    }
    if (cmd.op === 'loan' || cmd.op === 'upload') return await prepare(db, userId, cmd, file)
    if (cmd.op === 'qr') {
      await staffQr(db, userId, cmd)
      return ok
    }
    if (cmd.op === 'retry') {
      const work = await transaction(db, async (tx) => {
        const user = await access(tx, userId)
        const center = centerFor(user, cmd.center)
        const station = await stationById(tx, center, cmd.station)
        const session = await tx.displaySession.findFirst({
          where: { id: cmd.session, stationId: station.id },
          include: activeInclude,
        })
        check(session && editable(user, session) && canRead(user, session.document), 404, inaccessible)
        check(session.revision === cmd.revision, 409, changed)
        return claimWork(tx, session.id)
      })
      if (work) await completeSignature(db, work)
      return ok
    }
    await transaction(db, async (tx) => {
      const user = await access(tx, userId)
      const center = centerFor(user, cmd.center)
      if (cmd.op === 'enable') {
        check(user.role === 'ADMIN', 403, 'Zmiana dostępności wymaga administratora.')
        await tx.displaySalon.upsert({
          where: { centerId: center },
          create: { centerId: center, enabled: cmd.enabled },
          update: { enabled: cmd.enabled },
        })
        if (!cmd.enabled) {
          const sessions = await tx.displaySession.findMany({
            where: { document: { centerId: center }, activeSlot: { not: null } },
            include: activeInclude,
          })
          for (const session of sessions) await close(tx, session, 'cancelled', userId)
          await tx.downloadGrant.updateMany({
            where: { session: { document: { centerId: center } }, revokedAt: null },
            data: { revokedAt: new Date() },
          })
        }
        await event(tx, { centerId: center, actorId: userId }, cmd.enabled ? 'enabled' : 'disabled')
        return
      }
      if (cmd.op === 'revoke') {
        const doc = await documentById(tx, user, center, cmd.doc)
        await tx.downloadGrant.updateMany({
          where: { session: { documentId: doc.id }, revokedAt: null },
          data: { revokedAt: new Date() },
        })
        await event(tx, { centerId: center, documentId: doc.id, actorId: userId }, 'download-revoked')
        return
      }
      if (cmd.op === 'create') {
        check(canManage(user, center), 403, 'Stanowiska tworzy kierownik lub administrator.')
        const station = await tx.displayStation.create({ data: { name: cmd.name.trim(), centerId: center } })
        await event(tx, { centerId: center, stationId: station.id, actorId: userId }, 'station-created')
        return
      }
      check('station' in cmd, 400, 'Wybierz stanowisko.')
      const station = await stationById(tx, center, cmd.station)
      if (cmd.op === 'pair' || cmd.op === 'disconnect') {
        check(canManage(user, center), 403, 'Tablety paruje kierownik lub administrator.')
        if (cmd.op === 'pair') await requireEnabled(tx, center)
        const active = await findActive(tx, station.id)
        if (active) await close(tx, active, 'cancelled', userId)
        await tx.displayPairing.deleteMany({ where: { stationId: station.id } })
        await tx.displayStation.update({
          where: { id: station.id },
          data: { deviceTokenHash: null, lastSeenAt: null },
        })
        if (cmd.op === 'pair') {
          const matched = await tx.displayPairing.updateMany({
            where: { codeHash: derive('code', cmd.code), stationId: null, expiresAt: { gt: new Date() } },
            data: { stationId: station.id, pairedAt: new Date() },
          })
          check(matched.count === 1, 400, 'Kod parowania jest nieprawidłowy lub wygasł.')
        }
        await event(
          tx,
          { centerId: center, stationId: station.id, actorId: userId },
          cmd.op === 'pair' ? 'pair-approved' : 'device-disconnected',
        )
        return
      }
      if (cmd.op === 'clear') {
        const active = await findActive(tx, station.id)
        if (active) {
          check(editable(user, active), 409, 'Stanowisko jest zajęte.')
          await close(tx, active, 'cancelled', userId)
        }
        return
      }
      await requireEnabled(tx, center)
      if (cmd.op === 'send') {
        const doc = await documentById(tx, user, center, cmd.doc)
        await openSession(tx, station, doc, user, cmd.mode)
        return
      }
      check(cmd.op === 'request', 400, 'Wybierz polecenie.')
      const active = await ackGuard(tx, cmd.session, cmd.revision)
      check(active.stationId === station.id && active.actorId === userId && online(station), 409, changed)
      check(active.status === 'sent' || active.status === 'shown', 409, changed)
      check(active.document.purpose !== 'preview', 400, 'Dokument przygotowano do podglądu.')
      check(
        await currentLoan(tx, active.document),
        409,
        'Wypożyczenie ma nowszą wersję. Wybierz aktualne potwierdzenie.',
      )
      check(
        !(await tx.documentConfirmation.findUnique({
          where: { subject: subject(active.document) },
          select: { id: true },
        })),
        409,
        'To potwierdzenie zostało już przyjęte do podpisania. Otwórz je w historii.',
      )
      await tx.displaySession.update({
        where: { id: active.id },
        data: { status: 'sign', revision: { increment: 1 }, expiresAt: until(presentationMs) },
      })
      await event(tx, sessionEvent(active), 'sign')
    })
    return ok
  } catch (error) {
    handleError(error)
  }
}

async function beginPairing(db: PrismaClient) {
  // Common preflight cleanup plus unique hashes prevent code reuse during the pairing window.
  await db.displayPairing.deleteMany({ where: { expiresAt: { lte: new Date() } } })
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    const token = 'claim.' + randomToken()
    const expiresAt = until(pairingMs)
    try {
      await db.displayPairing.create({
        data: { claimHash: digest(token), codeHash: derive('code', code), expiresAt },
      })
      return { data: { paired: false, code, expiresAt: expiresAt.toISOString() }, token }
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error
    }
  }
  throw new DisplayError(503, 'Spróbuj ponownie za chwilę.')
}

async function pairClaim(db: PrismaClient, claim: string) {
  return transaction(db, async (tx) => {
    const pair = await tx.displayPairing.findUnique({
      where: { claimHash: digest(claim) },
      include: { station: true },
    })
    if (!pair || past(pair.expiresAt)) return { data: { paired: false } }
    // The tablet already renders the local code from pairStart, so only expiry is needed while waiting.
    if (!pair.station || !(await isEnabled(tx, pair.station.centerId)))
      return { data: { paired: false, expiresAt: pair.expiresAt.toISOString() } }
    const token = deviceToken(pair.id)
    const deviceTokenHash = digest(token)
    if (!pair.redeemedAt) {
      await tx.displayPairing.update({ where: { id: pair.id }, data: { redeemedAt: new Date() } })
      await tx.displayStation.update({
        where: { id: pair.station.id },
        data: { deviceTokenHash, lastSeenAt: new Date() },
      })
      await event(tx, { centerId: pair.station.centerId, stationId: pair.station.id }, 'device-paired')
    } else if (pair.station.deviceTokenHash !== deviceTokenHash) {
      return { data: { paired: false } }
    }
    return {
      data: { paired: true, center: assertCenter(pair.station.centerId), station: pair.station.name },
      token,
    }
  })
}

async function boundStation(db: Prisma.TransactionClient, token?: string) {
  if (!token?.startsWith('device.')) return null
  return db.displayStation.findUnique({ where: { deviceTokenHash: digest(token) } })
}
async function sessionAuthorized(db: Prisma.TransactionClient, session: Session) {
  try {
    return canRead(await access(db, session.actorId), session.document)
  } catch (error) {
    if (error instanceof DisplayError && error.status === 403) return false
    throw error
  }
}
async function tabletProjection(db: Prisma.TransactionClient, station: DisplayStation): Promise<Tablet> {
  const projection = { paired: true, center: assertCenter(station.centerId), station: station.name }
  if (!(await isEnabled(db, station.centerId))) return projection
  const active = await findActive(db, station.id)
  if (!active || (await expireIfNecessary(db, active))) return projection
  if (!(await sessionAuthorized(db, active))) {
    await close(db, active, 'cancelled')
    return projection
  }
  return { ...projection, active: await activeView(db, active, true) }
}

async function claimWork(db: Prisma.TransactionClient, sessionId: string) {
  const confirmation = await db.documentConfirmation.findUnique({
    where: { sessionId },
    include: { session: { include: { document: true } } },
  })
  if (!confirmation || confirmation.status === 'signed' || !confirmation.signature) return null
  const processingId = randomUUID()
  const changed = await db.documentConfirmation.updateMany({
    where: {
      id: confirmation.id,
      status: { in: ['saving', 'failed'] },
      OR: [{ processingUntil: null }, { processingUntil: { lte: new Date() } }],
    },
    data: { status: 'saving', processingId, processingUntil: until(processingMs) },
  })
  return changed.count ? { ...confirmation, processingId, signature: confirmation.signature } : null
}
type Work = NonNullable<Awaited<ReturnType<typeof claimWork>>>
async function completeSignature(db: PrismaClient, work: Work) {
  const { session } = work
  const doc = session.document
  let signedHash: string
  try {
    signedHash = await finishDisplayPdf({
      hash: doc.previewHash,
      pages: doc.pageCount,
      title: doc.title,
      id: doc.id,
      name: work.signer,
      statement: work.statement,
      signedAt: work.signedAt,
      center: doc.centerId,
      author: session.actorName,
      signature: work.signature,
    })
  } catch {
    // Keep the accepted evidence so a retry never requires the customer to sign again.
    await db.documentConfirmation.updateMany({
      where: { id: work.id, processingId: work.processingId, status: 'saving' },
      data: { status: 'failed', processingUntil: until(20_000), processingId: null },
    })
    return
  }
  await transaction(db, async (tx) => {
    const updated = await tx.documentConfirmation.updateMany({
      where: { id: work.id, processingId: work.processingId, status: 'saving' },
      data: { signedHash, status: 'signed', processingId: null, processingUntil: null, signature: null },
    })
    if (!updated.count) return
    const active = await findActive(tx, session.stationId)
    if (
      active &&
      active.id === session.id &&
      !past(active.expiresAt) &&
      (await isEnabled(tx, doc.centerId))
    ) {
      await tx.displaySession.update({ where: { id: active.id }, data: { status: 'signed' } })
      await allowDownload(tx, active, signedHash, 'signed')
    }
    await event(tx, sessionEvent(session), 'signed')
  })
}

export async function tablet(
  db: PrismaClient,
  token: string | undefined,
  cmd: TabletCommand,
): Promise<{ data: Tablet; token?: string }> {
  try {
    if (cmd.op === 'pairStart' || cmd.op === 'poll') {
      if (cmd.op === 'poll' && token?.startsWith('claim.')) return await pairClaim(db, token)
      const station = await boundStation(db, token)
      if (!station) return cmd.op === 'pairStart' ? await beginPairing(db) : { data: { paired: false } }
      return {
        data: await transaction(db, async (tx) => {
          const station = await boundStation(tx, token)
          if (!station) return { paired: false }
          if (Date.now() - (station.lastSeenAt?.getTime() ?? 0) > 4000)
            await tx.displayStation.update({
              where: { id: station.id },
              data: { lastSeenAt: new Date() },
            })
          return tabletProjection(tx, station)
        }),
      }
    }
    // Authorize before decoding a potentially expensive input and revalidate in the mutation.
    const station = await boundStation(db, token)
    check(station, 401, 'Sparuj tablet ze stanowiskiem.')
    check('session' in cmd, 400, 'Wybierz prezentację.')
    const signature = cmd.op === 'sign' ? await validateSignature(cmd.signature) : undefined
    const work = await transaction(db, async (tx) => {
      const station = await boundStation(tx, token)
      check(station, 401, 'Sparuj tablet ze stanowiskiem.')
      await requireEnabled(tx, station.centerId)
      const s = await ackGuard(tx, cmd.session, cmd.revision)
      check(s.stationId === station.id && (await sessionAuthorized(tx, s)), 404, inaccessible)
      if (cmd.op === 'shown') {
        if (s.ackRevision !== s.revision && ['sent', 'shown', 'sign'].includes(s.status)) {
          await tx.displaySession.update({
            where: { id: s.id },
            data: {
              shownAt: new Date(),
              ackRevision: s.revision,
              status: s.status === 'sent' ? 'shown' : s.status,
            },
          })
          await event(tx, sessionEvent(s), 'shown')
        }
        return null
      }
      if (cmd.op === 'extend') {
        check(['sent', 'shown', 'sign'].includes(s.status), 409, changed)
        await tx.displaySession.update({ where: { id: s.id }, data: { expiresAt: until(presentationMs) } })
        return null
      }
      if (cmd.op === 'close') {
        check(s.status !== 'saving', 409, 'Trwa zapisywanie podpisu.')
        await close(tx, s, 'closed')
        return null
      }
      if (cmd.op === 'correct' || cmd.op === 'refuse') {
        check(['sent', 'shown', 'sign'].includes(s.status), 409, changed)
        await close(tx, s, cmd.op === 'correct' ? 'correction' : 'refused')
        return null
      }
      if (cmd.op === 'retry') {
        check(s.status === 'saving', 409, changed)
        return claimWork(tx, s.id)
      }
      check(
        cmd.op === 'sign' && signature && s.status === 'sign' && s.ackRevision === s.revision,
        409,
        changed,
      )
      check(
        await currentLoan(tx, s.document),
        409,
        'Wypożyczenie ma nowszą wersję. Poproś o aktualne potwierdzenie.',
      )
      check(s.statement && s.document.purpose !== 'preview', 409, 'Dokument przygotowano do podglądu.')
      await tx.documentConfirmation.create({
        data: {
          sessionId: s.id,
          subject: subject(s.document),
          signer: cmd.signer.trim(),
          statement: s.statement,
          previewHash: s.document.previewHash,
          signature,
          status: 'saving',
        },
      })
      await tx.displaySession.update({
        where: { id: s.id },
        data: { status: 'saving', revision: { increment: 1 }, expiresAt: until(presentationMs) },
      })
      await event(tx, sessionEvent(s), 'signature-accepted')
      return claimWork(tx, s.id)
    })
    if (work) await completeSignature(db, work)
    return {
      data: await transaction(db, async (tx) => {
        const checked = await boundStation(tx, token)
        return checked ? tabletProjection(tx, checked) : { paired: false }
      }),
    }
  } catch (error) {
    handleError(error)
  }
}

async function phoneGrant(db: Prisma.TransactionClient, token?: string) {
  if (!token?.startsWith('phone.')) return null
  return db.downloadGrant.findFirst({
    where: { phoneTokenHash: digest(token), phoneExpiresAt: { gt: new Date() }, revokedAt: null },
    include: { session: { include: { document: true } } },
  })
}
export async function phone(
  db: PrismaClient,
  token: string | undefined,
  cmd: PhoneCommand,
): Promise<{ data: Phone; token?: string }> {
  const credential = token?.startsWith('phone.') ? token : 'phone.' + randomToken()
  if (cmd.op === 'status') {
    const current = await phoneGrant(db, credential)
    return {
      data: { ready: !!current, expiresAt: current?.phoneExpiresAt?.toISOString() },
      token: credential !== token ? credential : undefined,
    }
  }
  return transaction(db, async (tx) => {
    const grant = await tx.downloadGrant.findUnique({ where: { tokenHash: digest(cmd.token) } })
    const hash = digest(credential)
    check(grant && !grant.revokedAt, 410, 'Kod QR jest niedostępny. Poproś o nowy kod.')
    if (grant.redeemedAt) {
      check(
        grant.phoneTokenHash === hash && grant.phoneExpiresAt && !past(grant.phoneExpiresAt),
        410,
        'Kod QR został wykorzystany. Poproś o nowy kod.',
      )
      return { data: { ready: true, expiresAt: grant.phoneExpiresAt.toISOString() } }
    }
    check(!past(grant.expiresAt), 410, 'Kod QR wygasł. Poproś o nowy kod.')
    const expiresAt = until(phoneMs)
    await tx.downloadGrant.updateMany({
      where: { phoneTokenHash: hash },
      data: { revokedAt: new Date(), phoneTokenHash: null },
    })
    const updated = await tx.downloadGrant.updateMany({
      where: { id: grant.id, redeemedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { phoneTokenHash: hash, phoneExpiresAt: expiresAt, redeemedAt: new Date() },
    })
    check(updated.count, 410, 'Kod QR został wykorzystany. Poproś o nowy kod.')
    const session = await tx.displaySession.findUniqueOrThrow({
      where: { id: grant.sessionId },
      include: { document: true },
    })
    await event(tx, { ...sessionEvent(session), actorId: undefined }, 'qr-redeemed')
    return {
      data: { ready: true, expiresAt: expiresAt.toISOString() },
      token: credential !== token ? credential : undefined,
    }
  })
}

function filename(title: string, suffix: string) {
  return title.replace(/[\u0000-\u001f\u007f/\\]/g, '-').slice(0, 120) + suffix
}
export async function asset(
  db: PrismaClient,
  role: 'staff' | 'tablet' | 'phone',
  credential: string,
  requested?: Asset,
): Promise<Download> {
  try {
    if (role === 'phone') {
      const current = await phoneGrant(db, credential)
      check(current, 410, 'Pobranie jest niedostępne. Poproś o nowy kod QR.')
      return {
        bytes: await readDisplayFile(current.pdfHash, 'pdf'),
        mime: 'application/pdf',
        name: filename(
          current.session.document.title,
          current.purpose === 'signed' ? '-podpis.pdf' : '-podglad.pdf',
        ),
      }
    }
    check(requested, 400, 'Wybierz dokument.')
    let doc: CustomerDocument
    if (role === 'staff') {
      const user = await access(db, credential)
      const row = await db.customerDocument.findUnique({ where: { id: requested.doc } })
      check(row && canRead(user, row), 404, inaccessible)
      doc = row
    } else {
      const station = await boundStation(db, credential)
      check(station && (await isEnabled(db, station.centerId)), 404, inaccessible)
      const session = await findActive(db, station.id)
      check(
        session &&
          !past(session.expiresAt) &&
          session.documentId === requested.doc &&
          ['sent', 'shown', 'sign'].includes(session.status) &&
          requested.kind === 'page',
        404,
        inaccessible,
      )
      check(await sessionAuthorized(db, session), 404, inaccessible)
      if (session.status === 'sign') check(await currentLoan(db, session.document), 404, inaccessible)
      doc = session.document
    }
    if (requested.kind === 'page') {
      check(
        requested.page &&
          Number.isInteger(requested.page) &&
          requested.page > 0 &&
          requested.page <= doc.pageCount,
        404,
        'Nie znaleziono strony.',
      )
      return {
        bytes: await readDisplayFile(doc.previewHash, 'page', requested.page),
        mime: 'image/png',
        name: filename(doc.title, '-' + requested.page + '.png'),
      }
    }
    if (requested.kind === 'original') {
      check(doc.originalHash, 404, 'Nie znaleziono oryginalnego pliku.')
      return {
        bytes: await readDisplayFile(doc.originalHash, 'original'),
        mime: 'application/pdf',
        name: filename(doc.title, '-oryginal.pdf'),
      }
    }
    const confirmation = await loadSigned(db, doc.id)
    return {
      bytes: await readDisplayFile(confirmation?.signedHash ?? doc.previewHash, 'pdf'),
      mime: 'application/pdf',
      name: filename(doc.title, confirmation ? '-podpis.pdf' : '-podglad.pdf'),
    }
  } catch (error) {
    handleError(error)
  }
}

export async function cleanup(db: PrismaClient) {
  const now = new Date()
  const expiredBefore = until(-temporaryMs)
  await db.displayPairing.deleteMany({ where: { expiresAt: { lte: now } } })
  // Preserve accepted signatures. Expired presentations and draft uploads do not need to remain on disk.
  const expired = await db.displaySession.findMany({
    where: { expiresAt: { lte: now }, activeSlot: { not: null } },
    select: { id: true },
    take: 100,
  })
  for (const { id } of expired) {
    await transaction(db, async (tx) => {
      const active = await tx.displaySession.findUnique({ where: { id }, include: activeInclude })
      if (active?.activeSlot && active.expiresAt <= now) await close(tx, active, 'expired')
    })
  }
  const unsigned = await db.customerDocument.findMany({
    where: {
      createdAt: { lt: expiredBefore },
      sessions: {
        none: {
          OR: [
            { activeSlot: { not: null } },
            { confirmation: { isNot: null } },
            {
              grants: {
                some: { revokedAt: null, OR: [{ expiresAt: { gt: now } }, { phoneExpiresAt: { gt: now } }] },
              },
            },
          ],
        },
      },
    },
    select: { id: true },
    take: 100,
  })
  for (const { id } of unsigned) {
    await transaction(db, async (tx) => {
      const blockers = await tx.displaySession.count({
        where: {
          documentId: id,
          OR: [
            { activeSlot: { not: null } },
            { confirmation: { isNot: null } },
            {
              grants: {
                some: {
                  revokedAt: null,
                  OR: [{ expiresAt: { gt: new Date() } }, { phoneExpiresAt: { gt: new Date() } }],
                },
              },
            },
          ],
        },
      })
      if (blockers) return
      await tx.downloadGrant.deleteMany({ where: { session: { documentId: id } } })
      await tx.displaySession.deleteMany({ where: { documentId: id } })
      await tx.customerDocument.deleteMany({ where: { id } })
    })
  }
  const unfinished = await db.documentConfirmation.findMany({
    where: {
      status: { in: ['failed', 'saving'] },
      OR: [{ processingUntil: null }, { processingUntil: { lte: now } }],
    },
    select: { sessionId: true },
    take: 5,
    orderBy: [{ processingUntil: 'asc' }, { signedAt: 'asc' }],
  })
  for (const { sessionId } of unfinished) {
    const work = await transaction(db, (tx) => claimWork(tx, sessionId))
    if (work) await completeSignature(db, work)
  }
  await db.downloadGrant.deleteMany({
    where: {
      createdAt: { lt: expiredBefore },
      OR: [{ phoneExpiresAt: null }, { phoneExpiresAt: { lte: now } }],
      expiresAt: { lte: now },
    },
  })
  await cleanupDisplayFiles(
    async (hash) =>
      Boolean(
        (await db.customerDocument.findFirst({
          where: { OR: [{ originalHash: hash }, { previewHash: hash }] },
          select: { id: true },
        })) ||
          (await db.documentConfirmation.findFirst({ where: { signedHash: hash }, select: { id: true } })) ||
          (await db.downloadGrant.findFirst({ where: { pdfHash: hash }, select: { id: true } })),
      ),
    expiredBefore,
  )
}
