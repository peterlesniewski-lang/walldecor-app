import { createHash, randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { Prisma, PrismaClient } from '@/generated/prisma'
import { isClientVisitFeeActive } from './delegation-service'
import { createVisitFeeSnapshotDigest } from './visit-fee-snapshot'
import { decryptClientLinkToken, encryptClientLinkToken } from './client-link-crypto'
import { installationPublicUrl } from './public-url'
import { sendEmail, type OutboundEmail } from '@/lib/email/outbound-email'

const CLIENT_LINK_SECRET_BYTES = 32
const CLIENT_LINK_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/

/** A 256-bit, URL-safe secret. Public authentication uses its SHA-256 digest. */
export function createClientLinkSecret(): string {
  return randomBytes(CLIENT_LINK_SECRET_BYTES).toString('base64url')
}

export function isWellFormedClientLinkSecret(secret: string): boolean {
  return CLIENT_LINK_SECRET_PATTERN.test(secret)
}

export function hashClientLinkSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex')
}

/** Keep unknown, expired and revoked client links deliberately indistinguishable. */
export function publicClientLinkNotFound() {
  return NextResponse.json(
    { error: 'Nie znaleziono strony.' },
    { status: 404, headers: { 'Cache-Control': 'no-store' } },
  )
}

type InstallationDb = PrismaClient | Prisma.TransactionClient

export class InstallationClientLinkNotFoundError extends Error {
  constructor() {
    super('Nie znaleziono strony.')
    this.name = 'InstallationClientLinkNotFoundError'
  }
}

export class InstallationClientLinkValidationError extends Error {
  constructor(public readonly fieldErrors: Record<string, string>) {
    super('Link klienta jest niepoprawny.')
    this.name = 'InstallationClientLinkValidationError'
  }
}

/** An internal generation prerequisite; it is never exposed on a public link path. */
export class InstallationClientLinkPrerequisiteError extends Error {
  constructor() {
    super('Przed utworzeniem linku przypnij dokładnie jeden formularz klienta.')
    this.name = 'InstallationClientLinkPrerequisiteError'
  }
}

/** The order card has no client e-mail address, so nothing can be sent. */
export class InstallationClientEmailMissingError extends Error {
  constructor() {
    super('Karta nie ma adresu e-mail klienta.')
    this.name = 'InstallationClientEmailMissingError'
  }
}

/** Outbound delivery failed; the link was deliberately left unmarked. */
export class InstallationClientLinkDeliveryError extends Error {
  constructor() {
    super('Nie udało się wysłać wiadomości. Link nie został oznaczony jako wysłany.')
    this.name = 'InstallationClientLinkDeliveryError'
  }
}

type PublicSubmission = {
  status: 'DRAFT' | 'SUBMITTED'
  revisionNumber: number
  draftVersion: number
  submittedAt: string | null
  answers: Array<{ questionKey: string; value: string | string[]; isUnknown: boolean }>
}

type PublicVisitFee = {
  grossAmount: string
  clauseText: string
  clauseVersion: number
  snapshotDigest: string
  clientAcceptedAt: string | null
}

/** Client-supplied files by question: names only, never ids, hashes or download paths. */
type PublicClientFile = { questionKey: string; originalFilename: string; createdAt: string }

const DEFAULT_CLIENT_LINK_TTL_DAYS = 21

function dateInFuture(value: Date) {
  return Number.isFinite(value.getTime()) && value.getTime() > Date.now()
}

async function getActiveOrderSnapshot(db: InstallationDb, orderId: string, forLinkGeneration = false) {
  const order = await db.installationOrder.findUnique({
    where: { id: orderId },
    include: {
      formSnapshots: { select: { id: true, templateVersion: true, schemaJson: true } },
      rooms: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          measurements: {
            orderBy: { createdAt: 'asc' },
            select: { value: true, secondaryValue: true, unit: true },
          },
          scopes: {
            orderBy: { sortOrder: 'asc' },
            select: {
              name: true,
              scopeProducts: {
                orderBy: { sortOrder: 'asc' },
                select: {
                  productNameSnapshot: true,
                  productCodeSnapshot: true,
                  manufacturerSnapshot: true,
                  collectionSnapshot: true,
                },
              },
            },
          },
        },
      },
    },
  })
  if (!order || order.archivedAt || order.status === 'ARCHIVED') {
    throw new InstallationClientLinkNotFoundError()
  }
  if (order.formSnapshots.length !== 1) {
    if (forLinkGeneration) throw new InstallationClientLinkPrerequisiteError()
    throw new InstallationClientLinkNotFoundError()
  }
  return order
}

/** Creates one current link and revokes earlier current links without auditing the secret. */
export async function createClientLink(
  db: PrismaClient,
  input: { orderId: string; createdById: string; expiresAt: Date },
) {
  if (!dateInFuture(input.expiresAt)) {
    throw new InstallationClientLinkValidationError({ expiresAt: 'Data wygaśnięcia musi być w przyszłości.' })
  }
  const token = createClientLinkSecret()
  const tokenHash = hashClientLinkSecret(token)
  // Configuration/encryption must succeed before any predecessor can be revoked.
  const tokenCiphertext = encryptClientLinkToken(token, { orderId: input.orderId, tokenHash })
  const now = new Date()
  const link = await db.$transaction(async (tx) => {
    await getActiveOrderSnapshot(tx, input.orderId, true)
    await tx.installationClientLink.updateMany({
      where: { orderId: input.orderId, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    })
    const created = await tx.installationClientLink.create({
      data: { orderId: input.orderId, tokenHash, tokenCiphertext, expiresAt: input.expiresAt, createdById: input.createdById },
    })
    await tx.installationAuditEvent.create({
      data: {
        orderId: input.orderId,
        actorId: input.createdById,
        action: 'INSTALLATION_CLIENT_LINK_CREATED',
        metadataJson: JSON.stringify({ linkId: created.id, expiresAt: created.expiresAt.toISOString() }),
      },
    })
    return created
  })
  return { token, link }
}

/** Internal editor-only retrieval. Never use this result in list or RSC DTOs. */
export async function retrieveCurrentClientLink(db: InstallationDb, orderId: string) {
  const link = await db.installationClientLink.findFirst({
    where: { orderId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  if (!link) return { link: null, token: null, reason: 'NO_ACTIVE_LINK' as const }
  if (!link.tokenCiphertext) return { link, token: null, reason: 'LEGACY_HASH_ONLY' as const }
  return { link, token: decryptClientLinkToken(link.tokenCiphertext, { orderId, tokenHash: link.tokenHash }), reason: null }
}

export async function revokeClientLink(db: PrismaClient, linkId: string, actorId: string, expectedOrderId?: string) {
  return db.$transaction(async (tx) => {
    const link = await tx.installationClientLink.findUnique({ where: { id: linkId } })
    if (!link || (expectedOrderId && link.orderId !== expectedOrderId)) throw new InstallationClientLinkNotFoundError()
    const revokedAt = link.revokedAt ?? new Date()
    const updated = await tx.installationClientLink.update({ where: { id: linkId }, data: { revokedAt } })
    if (!link.revokedAt) {
      await tx.installationAuditEvent.create({
        data: { orderId: link.orderId, actorId, action: 'INSTALLATION_CLIENT_LINK_REVOKED', metadataJson: JSON.stringify({ linkId }) },
      })
    }
    return updated
  })
}

export async function extendClientLink(db: PrismaClient, linkId: string, expiresAt: Date, actorId: string, expectedOrderId?: string) {
  if (!dateInFuture(expiresAt)) throw new InstallationClientLinkValidationError({ expiresAt: 'Data wygaśnięcia musi być w przyszłości.' })
  return db.$transaction(async (tx) => {
    const link = await tx.installationClientLink.findUnique({ where: { id: linkId } })
    if (!link || link.revokedAt || (expectedOrderId && link.orderId !== expectedOrderId)) throw new InstallationClientLinkNotFoundError()
    const updated = await tx.installationClientLink.update({ where: { id: linkId }, data: { expiresAt } })
    await tx.installationAuditEvent.create({
      data: { orderId: link.orderId, actorId, action: 'INSTALLATION_CLIENT_LINK_EXTENDED', metadataJson: JSON.stringify({ linkId, expiresAt: expiresAt.toISOString() }) },
    })
    return updated
  })
}

/** Records the first staff hand-off without exposing or storing the plaintext link token. */
export async function markClientLinkSent(db: PrismaClient, linkId: string, actorId: string, expectedOrderId?: string) {
  return db.$transaction(async (tx) => {
    const now = new Date()
    const link = await tx.installationClientLink.findUnique({ where: { id: linkId } })
    if (!link || link.revokedAt || link.expiresAt <= now || (expectedOrderId && link.orderId !== expectedOrderId)) {
      throw new InstallationClientLinkNotFoundError()
    }

    const marked = await tx.installationClientLink.updateMany({
      where: {
        id: linkId,
        ...(expectedOrderId ? { orderId: expectedOrderId } : {}),
        sentAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { sentAt: now, sentById: actorId },
    })
    if (marked.count === 1) {
      const sent = await tx.installationClientLink.findUnique({ where: { id: linkId } })
      if (!sent) throw new InstallationClientLinkNotFoundError()
      await tx.installationAuditEvent.create({
        data: {
          orderId: link.orderId,
          actorId,
          action: 'INSTALLATION_CLIENT_LINK_SENT',
          metadataJson: JSON.stringify({ linkId, sentAt: now.toISOString() }),
        },
      })
      return sent
    }

    const current = await tx.installationClientLink.findUnique({ where: { id: linkId } })
    if (!current || current.revokedAt || current.expiresAt <= now || !current.sentAt || (expectedOrderId && current.orderId !== expectedOrderId)) {
      throw new InstallationClientLinkNotFoundError()
    }
    return current
  })
}

/** Mirrors the panel default: a freshly e-mailed link stays valid for three weeks. */
export function defaultClientLinkExpiry(now = new Date()) {
  const expiresAt = new Date(now)
  expiresAt.setDate(expiresAt.getDate() + DEFAULT_CLIENT_LINK_TTL_DAYS)
  return expiresAt
}

function formatPolishDateTime(value: Date) {
  return value.toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function clientLinkEmailContent(input: { url: string; expiresAt: Date }): Pick<OutboundEmail, 'subject' | 'text'> {
  const contact = publicWallDecorContact()
  return {
    subject: 'Formularz przed montażem WallDecor',
    text: [
      'Dzień dobry,',
      '',
      'Przed montażem prosimy o wypełnienie krótkiego formularza. Kilka odpowiedzi pomoże nam dobrze przygotować prace:',
      input.url,
      '',
      `Link jest ważny do ${formatPolishDateTime(input.expiresAt)}. Formularz zapisuje odpowiedzi automatycznie, można do niego wrócić w dowolnej chwili.`,
      '',
      `W razie pytań prosimy o kontakt: ${contact.email}`,
      '',
      'Pozdrawiamy,',
      'WallDecor',
    ].join('\n'),
  }
}

/**
 * Sends the current client link (or a fresh one) to the client e-mail from the
 * order card and records the hand-off only after delivery succeeded. A link
 * that existed before the attempt is never revoked here; a link created for
 * this attempt is revoked when delivery fails, so no unsent secret lingers.
 */
export async function sendClientLinkEmail(
  db: PrismaClient,
  input: {
    orderId: string
    actorId: string
    origin?: string
    expiresAt?: Date
    emailSender?: (email: OutboundEmail) => Promise<void>
  },
) {
  const emailSender = input.emailSender ?? sendEmail
  const order = await db.installationOrder.findUnique({
    where: { id: input.orderId },
    select: { archivedAt: true, status: true, client: { select: { email: true } } },
  })
  if (!order || order.archivedAt || order.status === 'ARCHIVED') throw new InstallationClientLinkNotFoundError()
  const recipient = order.client.email.trim()
  if (!recipient) throw new InstallationClientEmailMissingError()

  const current = await retrieveCurrentClientLink(db, input.orderId)
  const reused = current.link && current.token ? { link: current.link, token: current.token } : null
  const target = reused ?? await createClientLink(db, {
    orderId: input.orderId,
    createdById: input.actorId,
    expiresAt: input.expiresAt ?? defaultClientLinkExpiry(),
  })
  const url = installationPublicUrl(`/m/${target.token}`, input.origin)
  try {
    await emailSender({ to: recipient, ...clientLinkEmailContent({ url, expiresAt: target.link.expiresAt }) })
  } catch {
    if (!reused) await revokeClientLink(db, target.link.id, input.actorId, input.orderId).catch(() => undefined)
    throw new InstallationClientLinkDeliveryError()
  }
  const link = await markClientLinkSent(db, target.link.id, input.actorId, input.orderId)
  return { link, token: target.token, url, sentTo: recipient, created: !reused }
}

/** Hashes every candidate before lookup so malformed, revoked and unknown links share the public failure path. */
export async function resolveActiveClientLink(db: InstallationDb, token: string) {
  const tokenHash = hashClientLinkSecret(token)
  const link = await db.installationClientLink.findUnique({ where: { tokenHash } })
  const now = new Date()
  if (!isWellFormedClientLinkSecret(token) || !link || link.revokedAt || link.expiresAt <= now) {
    throw new InstallationClientLinkNotFoundError()
  }
  const touched = await db.installationClientLink.updateMany({
    where: { id: link.id, revokedAt: null, expiresAt: { gt: now } },
    data: { lastOpenedAt: now },
  })
  if (touched.count !== 1) throw new InstallationClientLinkNotFoundError()
  return { ...link, lastOpenedAt: now }
}

/** A request goes to the salon's clarification queue; no SMS, email or call is sent. */
export async function requestInstallationContact(db: PrismaClient, token: string) {
  return db.$transaction(async tx => {
    const link = await resolveActiveClientLink(tx, token)
    const order = await getActiveOrderSnapshot(tx, link.orderId)
    const snapshot = order.formSnapshots[0]
    if (!Array.isArray(JSON.parse(snapshot.schemaJson).tileRooms)) throw new InstallationClientLinkNotFoundError()
    const draft = await tx.installationFormSubmission.findUnique({
      where: { draftKey: order.id }, select: { id: true, formSnapshotId: true, status: true },
    })
    if (!draft || draft.formSnapshotId !== snapshot.id || draft.status !== 'DRAFT') throw new InstallationClientLinkNotFoundError()
    const key = { sourceSubmissionId: draft.id, questionKey: 'wd_contact', reasonCode: 'CALL_REQUEST' }
    const previous = await tx.installationClarification.findUnique({
      where: { sourceSubmissionId_questionKey_reasonCode: key }, select: { status: true },
    })
    if (previous?.status === 'OPEN') return { requested: true }
    if (previous) return { requested: false }
    await tx.installationClarification.create({
      data: { ...key, orderId: order.id, reason: 'Klient prosi o telefon w sprawie montażu.', isBlocking: true },
    })
    return { requested: true }
  })
}

async function ensureCurrentDraft(db: InstallationDb, orderId: string, formSnapshotId: string) {
  const existing = await db.installationFormSubmission.findUnique({
    where: { draftKey: orderId },
    include: { answers: { orderBy: { questionKey: 'asc' } } },
  })
  if (existing) return existing
  const latest = await db.installationFormSubmission.findFirst({
    where: { orderId, status: 'SUBMITTED' }, orderBy: { revisionNumber: 'desc' }, select: { revisionNumber: true },
  })
  try {
    return await db.installationFormSubmission.create({
      data: {
        orderId,
        formSnapshotId,
        revisionNumber: (latest?.revisionNumber ?? 0) + 1,
        status: 'DRAFT',
        draftKey: orderId,
      },
      include: { answers: { orderBy: { questionKey: 'asc' } } },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const raced = await db.installationFormSubmission.findUnique({
        where: { draftKey: orderId }, include: { answers: { orderBy: { questionKey: 'asc' } } },
      })
      if (raced) return raced
    }
    throw error
  }
}

function publicSubmission(submission: {
  status: string; revisionNumber: number; draftVersion: number; submittedAt: Date | null
  answers: Array<{ questionKey: string; valueJson: string; isUnknown: boolean }>
}): PublicSubmission {
  return {
    status: submission.status === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT',
    revisionNumber: submission.revisionNumber,
    draftVersion: submission.draftVersion,
    submittedAt: submission.submittedAt?.toISOString() ?? null,
    answers: submission.answers.map((answer) => {
      const parsed = JSON.parse(answer.valueJson) as { value?: unknown }
      return {
        questionKey: answer.questionKey,
        value: Array.isArray(parsed.value) ? parsed.value.filter((value): value is string => typeof value === 'string') : String(parsed.value ?? ''),
        isUnknown: answer.isUnknown,
      }
    }),
  }
}

function publicWallDecorContact() {
  const email = process.env.WALLDECOR_PUBLIC_CONTACT_EMAIL?.trim() || 'info@walldecor.pl'
  return { label: 'WallDecor' as const, email }
}

function publicVisitFee(order: {
  visitFeePolicyId: string | null
  visitFeeStatus: string
  visitFeeGrossAmount: Prisma.Decimal | null
  visitFeeClauseText: string | null
  visitFeeClauseVersion: number | null
  visitFeeLegalApprovedAt: Date | null
  visitFeeClientAcceptedAt: Date | null
}): PublicVisitFee | null {
  const grossAmount = order.visitFeeGrossAmount?.toFixed(2) ?? null
  if (!isClientVisitFeeActive({
    status: order.visitFeeStatus,
    grossAmount,
    clauseText: order.visitFeeClauseText,
    clauseVersion: order.visitFeeClauseVersion,
    legalApprovedAt: order.visitFeeLegalApprovedAt,
  })) return null
  const snapshotDigest = createVisitFeeSnapshotDigest({
    policyId: order.visitFeePolicyId,
    status: order.visitFeeStatus,
    grossAmount,
    clauseText: order.visitFeeClauseText,
    clauseVersion: order.visitFeeClauseVersion,
    legalApprovedAt: order.visitFeeLegalApprovedAt,
  })
  return {
    grossAmount: grossAmount!,
    clauseText: order.visitFeeClauseText!,
    clauseVersion: order.visitFeeClauseVersion!,
    snapshotDigest,
    clientAcceptedAt: order.visitFeeClientAcceptedAt?.toISOString() ?? null,
  }
}

/** The only public projection: no client/staff PII or joinable database IDs. */
export async function loadPublicInstallationProjection(db: PrismaClient, token: string) {
  const link = await resolveActiveClientLink(db, token)
  const order = await getActiveOrderSnapshot(db, link.orderId)
  const snapshot = order.formSnapshots[0]
  const draft = await db.installationFormSubmission.findUnique({
    where: { draftKey: order.id }, include: { answers: { orderBy: { questionKey: 'asc' } } },
  })
  const latestSubmitted = draft ? null : await db.installationFormSubmission.findFirst({
    where: { orderId: order.id, status: 'SUBMITTED' },
    orderBy: { revisionNumber: 'desc' },
    include: { answers: { orderBy: { questionKey: 'asc' } } },
  })
  const submission = draft ?? latestSubmitted ?? await ensureCurrentDraft(db, order.id, snapshot.id)
  const schema = JSON.parse(snapshot.schemaJson) as { questions?: unknown[]; tileRooms?: { id: string; name: string }[] }
  const files = await listPublicClientFiles(db, order.id)
  // Keep the original question-to-room mapping even if the coordinator reorders
  // rooms. Never expose the internal IDs or measurement authors to a bearer link.
  const rooms = schema.tileRooms?.map(saved => {
    const current = order.rooms.find(room => room.id === saved.id)
    return { name: saved.name, measurements: current?.measurements ?? [], scopes: current?.scopes ?? [] }
  }) ?? order.rooms
  const contactRequested = schema.tileRooms && Boolean(await db.installationClarification.findFirst({
    where: { orderId: order.id, reasonCode: 'CALL_REQUEST', status: 'OPEN' }, select: { id: true },
  }))
  return {
    brand: 'WallDecor' as const,
    ...(schema.tileRooms ? { contactRequested } : {}),
    number: order.number,
    contact: publicWallDecorContact(),
    rooms: rooms.map((room) => ({
      name: room.name,
      ...(schema.tileRooms ? { measurements: room.measurements.map(m => {
        const parts = [m.value, m.secondaryValue].filter(v => v !== null).map(v => String(v).replace('.', ','))
        return parts.join(' × ') + ' ' + m.unit
      }) } : {}),
      scopes: room.scopes.map((scope) => ({
        name: scope.name,
        products: scope.scopeProducts.map((product) => ({
          name: product.productNameSnapshot ?? 'Produkt bez nazwy',
          code: product.productCodeSnapshot,
          manufacturer: product.manufacturerSnapshot,
          collection: product.collectionSnapshot,
        })),
      })),
    })),
    form: { templateVersion: snapshot.templateVersion, questions: schema.questions ?? [] },
    submission: publicSubmission(submission),
    canStartCorrection: submission.status === 'SUBMITTED',
    visitFee: publicVisitFee(order),
    files,
  }
}

/** Same scope as the public file listing: READY, not soft-deleted client files of this order. */
async function listPublicClientFiles(db: PrismaClient, orderId: string): Promise<PublicClientFile[]> {
  const files = await db.installationFile.findMany({
    where: { orderId, purpose: 'CLIENT_QUESTION', questionKey: { not: null }, status: 'READY', softDeletedAt: null },
    select: { questionKey: true, originalFilename: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  })
  return files.flatMap((file) => file.questionKey
    ? [{ questionKey: file.questionKey, originalFilename: file.originalFilename, createdAt: file.createdAt.toISOString() }]
    : [])
}

export async function listClientLinkStatuses(db: InstallationDb, orderId: string) {
  return db.installationClientLink.findMany({
    where: { orderId },
    select: { id: true, expiresAt: true, revokedAt: true, createdAt: true, lastOpenedAt: true, sentAt: true, sentById: true },
    orderBy: { createdAt: 'desc' },
  })
}
