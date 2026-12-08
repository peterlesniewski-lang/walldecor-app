// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { asset, cleanup, enabledCenters, loanSignatures, phone, staff, tablet } from '@/lib/display/core'
import type { Center, Doc, Panel } from '@/lib/display/contract'
import { finishDisplayPdf } from '@/lib/display/files'
import { record } from '@/lib/loans/service'

vi.mock('@/lib/display/files', () => ({
  DisplayFileError: class extends Error {},
  cleanupDisplayFiles: vi.fn(),
  finishDisplayPdf: vi.fn(async () => 'signed-hash'),
  prepareLoanPdf: vi.fn(async () => ({ originalHash: null, hash: 'loan-hash', pages: 2 })),
  prepareUploadedPdf: vi.fn(async () => ({ originalHash: 'source-hash', hash: 'preview-hash', pages: 3 })),
  previewDownloadHash: vi.fn(async () => 'unsigned-hash'),
  readDisplayFile: vi.fn(async (hash: string) => Buffer.from(hash)),
  validateSignature: vi.fn(async () => Buffer.from('test normalized PNG')),
}))

const dir = mkdtempSync(join(tmpdir(), 'wd-display-core-'))
const database = join(dir, 'display.db')
const url = 'file:' + database
const db = new PrismaClient({ datasources: { db: { url } } })
const panel = async (id: string, center: Center = 'PUL') =>
  (await staff(db, id, { op: 'panel', center })) as Panel
const now = () => new Date()

beforeAll(async () => {
  vi.stubEnv('NEXTAUTH_SECRET', 'local-only-unit-test-secret')
  writeFileSync(database, '')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  for (const id of ['PUL', 'JAG'])
    await db.costCenter.upsert({ where: { id }, create: { id, name: id }, update: {} })
  for (const [id, role, center] of [
    ['admin', 'ADMIN', ''],
    ['manager', 'MANAGER', 'PUL'],
    ['staff', 'EMPLOYEE', 'PUL'],
    ['peer', 'EMPLOYEE', 'PUL'],
    ['other', 'MANAGER', 'JAG'],
    ['dual', 'EMPLOYEE', 'JAG'],
  ]) {
    if (center)
      await db.employee.create({
        data: {
          id,
          costCenterId: center,
          firstName: 'Test',
          lastName: id,
          email: id + '@employee.test',
          position: 'Salon',
          startDate: now(),
        },
      })
    await db.user.create({
      data: {
        id,
        role,
        name: id,
        email: id + '@example.test',
        passwordHash: 'unused',
        employeeId: center ? id : null,
        salonAccess: id === 'dual' ? 'BOTH' : undefined,
      },
    })
  }
}, 60000)

beforeEach(async () => {
  vi.clearAllMocks()
  await db.downloadGrant.deleteMany()
  await db.documentConfirmation.deleteMany()
  await db.displaySession.deleteMany()
  await db.customerDocument.deleteMany()
  await db.displayPairing.deleteMany()
  await db.displayStation.deleteMany()
  await db.displaySalon.deleteMany()
  await db.displayEvent.deleteMany()
  await db.sampleLoanItem.deleteMany()
  await db.sampleLoanEvent.deleteMany()
  await db.sampleLoan.deleteMany()
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})

async function pairing(center: Center = 'PUL') {
  await staff(db, 'admin', { op: 'enable', center, enabled: true })
  const manager = center === 'PUL' ? 'manager' : 'other'
  await staff(db, manager, { op: 'create', center, name: 'Lada 1' })
  const station = (await panel(manager, center)).stations[0].id
  const started = await tablet(db, undefined, { op: 'pairStart' })
  expect(started.data.code).toMatch(/^\d{6}$/)
  expect((await tablet(db, started.token, { op: 'poll' })).data.paired).toBe(false)
  await staff(db, manager, { op: 'pair', center, station, code: started.data.code! })
  const paired = await tablet(db, started.token, { op: 'poll' })
  expect(paired.data).toMatchObject({ paired: true, center, station: 'Lada 1' })
  expect((await panel(manager, center)).stations[0].online).toBe(true)
  return { station, token: paired.token!, claim: started.token! }
}
async function upload(purpose: 'preview' | 'order' | 'receipt' = 'order') {
  return (await staff(
    db,
    'staff',
    { op: 'upload', center: 'PUL', title: 'Zamówienie A', purpose },
    Buffer.from('%PDF'),
  )) as Doc
}
async function startSign(station: string, token: string, doc: string) {
  await staff(db, 'staff', { op: 'send', center: 'PUL', station, doc, mode: 'sign' })
  const { active } = (await tablet(db, token, { op: 'poll' })).data
  expect(active?.phase).toBe('sign')
  await tablet(db, token, { op: 'shown', session: active!.id, revision: active!.revision })
  return { session: active!.id, revision: active!.revision }
}
const ink = 'data:image/png;base64,test'
const loanIssue = () =>
  record(
    db,
    'staff',
    {
      kind: 'issue',
      centerId: 'PUL',
      customer: 'Klient próbny',
      phone: '00000000',
      issued: '2026-12-01',
      deposit: 40000,
      method: 'Karta',
      items: ['Testowy wzornik'],
    },
    'PUL',
  )
const read = (download: { bytes: Uint8Array }) => Buffer.from(download.bytes).toString()

it('isolates station pairing and staff documents by salon and employee', async () => {
  expect(await enabledCenters(db, 'admin')).toEqual([])
  await expect(staff(db, 'staff', { op: 'enable', center: 'PUL', enabled: true })).rejects.toMatchObject({
    status: 403,
  })
  const { station, token, claim } = await pairing()
  await expect(panel('other', 'PUL')).rejects.toMatchObject({ status: 403 })
  expect((await panel('staff')).centers).toEqual(['PUL'])
  expect((await panel('dual')).centers).toEqual(['PUL', 'JAG'])
  const doc = await upload()
  await staff(db, 'staff', { op: 'send', center: 'PUL', station, doc: doc.id, mode: 'show' })
  const peer = (await panel('peer')).stations[0]
  expect(peer).toMatchObject({ busy: true, active: undefined })
  expect((await panel('peer')).docs).toEqual([])
  await expect(asset(db, 'staff', 'peer', { doc: doc.id, kind: 'page', page: 1 })).rejects.toMatchObject({
    status: 404,
  })
  await expect(staff(db, 'peer', { op: 'clear', center: 'PUL', station })).rejects.toMatchObject({
    status: 409,
  })
  expect(read(await asset(db, 'tablet', token, { doc: doc.id, kind: 'page', page: 1 }))).toBe('preview-hash')
  await expect(asset(db, 'tablet', token, { doc: doc.id, kind: 'original' })).rejects.toMatchObject({
    status: 404,
  })
  await staff(db, 'manager', { op: 'disconnect', center: 'PUL', station })
  expect((await tablet(db, token, { op: 'poll' })).data.paired).toBe(false)
  expect((await tablet(db, claim, { op: 'poll' })).data.paired).toBe(false)
  await expect(asset(db, 'tablet', token, { doc: doc.id, kind: 'page', page: 1 })).rejects.toMatchObject({
    status: 404,
  })
})

it('binds an immutable signature to the loan version without replaying the loan', async () => {
  const { station, token } = await pairing()
  const loan = await loanIssue()
  const doc = (await staff(db, 'staff', { op: 'loan', center: 'PUL', loan: loan.id, version: 0 })) as Doc
  const sign = await startSign(station, token, doc.id)
  const completed = (await tablet(db, token, { op: 'sign', ...sign, signer: 'Gość', signature: ink })).data
    .active
  expect(completed).toMatchObject({
    phase: 'signed',
    doc: { status: 'signed', signer: 'Gość', hash: 'loan-hash' },
  })
  expect(await db.sampleLoan.count()).toBe(1)
  expect(await db.sampleLoanEvent.count()).toBe(0)
  expect(await db.documentConfirmation.findFirst()).toMatchObject({
    signature: null,
    signedHash: 'signed-hash',
    previewHash: 'loan-hash',
  })
  await expect(
    tablet(db, token, { op: 'sign', ...sign, signer: 'Inny gość', signature: ink }),
  ).rejects.toMatchObject({ status: 409 })
  expect(await db.documentConfirmation.count()).toBe(1)
  const peer = await loanSignatures(db, 'peer', [loan])
  expect(peer[loan.id + ':0']).toMatchObject({ status: 'signed' })
  expect(read(await asset(db, 'staff', 'peer', { doc: doc.id, kind: 'pdf' }))).toBe('signed-hash')
  expect(await loanSignatures(db, 'other', [loan])).toEqual({})
})

it('protects against stale loan version and reports customer corrections only to permitted staff', async () => {
  const { station, token } = await pairing()
  const loan = await loanIssue()
  const doc = (await staff(db, 'staff', { op: 'loan', center: 'PUL', loan: loan.id, version: 0 })) as Doc
  const sign = await startSign(station, token, doc.id)
  await record(db, 'staff', { kind: 'deadline', id: loan.id, version: 0, due: '2026-12-15' }, 'PUL')
  await expect(
    tablet(db, token, { op: 'sign', ...sign, signer: 'Gość', signature: ink }),
  ).rejects.toMatchObject({ status: 409 })
  expect(await db.documentConfirmation.count()).toBe(0)
  expect((await tablet(db, token, { op: 'poll' })).data.active).toBeUndefined()
  const uploadDoc = await upload()
  const session = await startSign(station, token, uploadDoc.id)
  await tablet(db, token, { op: 'correct', ...session })
  expect((await tablet(db, token, { op: 'poll' })).data.active).toBeUndefined()
  expect((await panel('staff')).stations[0]).toMatchObject({ busy: false, active: { phase: 'correction' } })
  expect((await panel('peer')).stations[0].active).toBeUndefined()
})

it('issues one-use QR codes with retry on same phone, archival reissue and explicit revocation', async () => {
  const { station, token } = await pairing()
  const doc = await upload()
  const sign = await startSign(station, token, doc.id)
  const signed = (await tablet(db, token, { op: 'sign', ...sign, signer: 'Gość', signature: ink })).data
    .active!
  const secret = signed.grant!.token
  const first = (await phone(db, undefined, { op: 'status' })).token!
  const second = (await phone(db, undefined, { op: 'status' })).token!
  expect(first).not.toBe(second)
  expect((await phone(db, first, { op: 'redeem', token: secret })).data.ready).toBe(true)
  expect((await phone(db, first, { op: 'redeem', token: secret })).data.ready).toBe(true)
  await expect(phone(db, second, { op: 'redeem', token: secret })).rejects.toMatchObject({ status: 410 })
  await tablet(db, token, { op: 'close', session: signed.id, revision: signed.revision })
  expect(read(await asset(db, 'phone', first))).toBe('signed-hash')
  await staff(db, 'staff', { op: 'qr', center: 'PUL', station, doc: doc.id })
  const archive = (await tablet(db, token, { op: 'poll' })).data.active!
  expect(archive.id).not.toBe(signed.id)
  expect(archive).toMatchObject({ phase: 'signed', doc: { status: 'signed', signer: 'Gość' } })
  expect((await phone(db, second, { op: 'redeem', token: archive.grant!.token })).data.ready).toBe(true)
  await staff(db, 'staff', { op: 'revoke', center: 'PUL', doc: doc.id })
  await expect(asset(db, 'phone', first)).rejects.toMatchObject({ status: 410 })
  await expect(asset(db, 'phone', second)).rejects.toMatchObject({ status: 410 })
  expect(read(await asset(db, 'staff', 'staff', { doc: doc.id, kind: 'pdf' }))).toBe('signed-hash')
})

it('clears incomplete drafts and retries PDF rendering without a new signature', async () => {
  const { station, token } = await pairing()
  const draft = await upload('preview')
  await db.customerDocument.update({ where: { id: draft.id }, data: { createdAt: new Date(0) } })
  const doc = await upload()
  const sign = await startSign(station, token, doc.id)
  vi.mocked(finishDisplayPdf).mockRejectedValueOnce(new Error('disk error'))
  const processing = (await tablet(db, token, { op: 'sign', ...sign, signer: 'Gość', signature: ink })).data
    .active!
  expect(processing).toMatchObject({ phase: 'saving', doc: { status: 'failed' } })
  expect(processing.grant).toBeUndefined()
  let saved = await db.documentConfirmation.findFirstOrThrow()
  expect(saved.signature).not.toBeNull()
  await db.documentConfirmation.update({ where: { id: saved.id }, data: { processingUntil: new Date(0) } })
  await cleanup(db)
  saved = await db.documentConfirmation.findFirstOrThrow()
  expect(saved).toMatchObject({ status: 'signed', signedHash: 'signed-hash', signature: null })
  expect(await db.customerDocument.findUnique({ where: { id: draft.id } })).toBeNull()
})

it('withdraws documents when their presenting operator loses salon access and rejects expired QR codes', async () => {
  const { station, token } = await pairing()
  const doc = await upload('preview')
  await staff(db, 'staff', { op: 'send', center: 'PUL', station, doc: doc.id, mode: 'show' })
  await staff(db, 'staff', { op: 'qr', center: 'PUL', station, doc: doc.id })
  const shown = (await tablet(db, token, { op: 'poll' })).data.active!
  const { token: secret } = shown.grant!
  await db.downloadGrant.updateMany({ data: { expiresAt: new Date(0) } })
  await expect(phone(db, undefined, { op: 'redeem', token: secret })).rejects.toMatchObject({ status: 410 })
  await db.user.update({ where: { id: 'staff' }, data: { isActive: false } })
  try {
    await expect(asset(db, 'tablet', token, { doc: doc.id, kind: 'page', page: 1 })).rejects.toMatchObject({
      status: 404,
    })
    expect((await tablet(db, token, { op: 'poll' })).data.active).toBeUndefined()
    expect((await panel('manager')).stations[0].busy).toBe(false)
  } finally {
    await db.user.update({ where: { id: 'staff' }, data: { isActive: true } })
  }
})

it('accepts at most one signature for the same document when two tablets confirm concurrently', async () => {
  const first = await pairing()
  await staff(db, 'manager', { op: 'create', center: 'PUL', name: 'Lada 2' })
  const station = (await panel('staff')).stations.find((item) => item.name === 'Lada 2')!.id
  const awaiting = await tablet(db, undefined, { op: 'pairStart' })
  await staff(db, 'manager', { op: 'pair', center: 'PUL', station, code: awaiting.data.code! })
  const second = await tablet(db, awaiting.token, { op: 'poll' })
  const doc = await upload()
  const a = await startSign(first.station, first.token, doc.id)
  const b = await startSign(station, second.token!, doc.id)
  const outcomes = await Promise.allSettled([
    tablet(db, first.token, { op: 'sign', ...a, signer: 'Pierwszy podpis', signature: ink }),
    tablet(db, second.token, { op: 'sign', ...b, signer: 'Drugi podpis', signature: ink }),
  ])
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  expect(outcomes.find((result) => result.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
  expect(await db.documentConfirmation.count()).toBe(1)
  expect((await db.documentConfirmation.findFirstOrThrow()).status).toBe('signed')
})
