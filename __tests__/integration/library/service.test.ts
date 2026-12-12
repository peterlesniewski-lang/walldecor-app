// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { confirmCopies } from '@/lib/library/confirm'
import { change } from '@/lib/library/service'
import { setShelf } from '@/lib/library/shelf'
import { receiptModel } from '@/lib/loans/receipt-model'
import { checkout, parseIds } from '@/lib/loans/cart'
import { needsReminder, plusDays, reminderText, smsUrl } from '@/lib/loans/reminders'
import { today } from '@/lib/loans/model'
import { addContact, resolveBasket, returnDays, record, register } from '@/lib/loans/service'
import { itemLabel, registerLabel, snapshot } from '@/lib/loans/model'

const dir = mkdtempSync(join(tmpdir(), 'wd-library-service-'))
const file = join(dir, 'isolated.db')
const url = 'file:' + file
const db = new PrismaClient({ datasources: { db: { url } } })
const issue = {
  kind: 'issue',
  centerId: 'PUL',
  customer: 'Test',
  phone: '000000000',
  issued: '2024-04-01',
  deposit: 40000,
  method: 'Karta',
  items: ['Stara nazwa 1', 'Stara nazwa 2', 'Już oddany'],
}
const admin = (op: unknown) => change(db, 'admin', op)
async function revision(id: number) {
  const row = await db.libraryCollection.findUniqueOrThrow({ where: { id } })
  return { id, updated: row.updatedAt.toISOString() }
}
const create = async () => (await admin({ kind: 'new', name: 'Arte Lanai', brand: 'Arte' }))!
const activate = (links: Record<string, number>) => ({
  kind: 'activate',
  center: 'PUL',
  confirm: 'yes',
  links,
})

beforeAll(async () => {
  writeFileSync(file, '')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  for (const id of ['PUL', 'JAG']) await db.costCenter.create({ data: { id, name: id } })
  for (const [id, role, costCenterId] of [
    ['admin', 'ADMIN', ''],
    ['staff', 'EMPLOYEE', 'PUL'],
    ['manager', 'MANAGER', 'PUL'],
    ['other', 'MANAGER', 'JAG'],
    ['installer', 'INSTALLER', 'PUL'],
    ['inactive', 'MANAGER', 'PUL'],
  ]) {
    if (costCenterId)
      await db.employee.create({
        data: {
          id,
          firstName: 'Jan',
          lastName: id,
          email: id + '@employee.test',
          position: 'Salon',
          costCenterId,
          startDate: new Date(),
          active: id !== 'inactive',
        },
      })
    await db.user.create({
      data: {
        id,
        name: id,
        role,
        email: id + '@example.test',
        passwordHash: 'unused',
        employeeId: costCenterId ? id : null,
      },
    })
  }
}, 60000)
beforeEach(async () => {
  await db.sampleLoanContact.deleteMany()
  await db.sampleLoanEvent.deleteMany()
  await db.sampleLoanItem.deleteMany()
  await db.sampleLoan.deleteMany()
  await db.librarySource.deleteMany()
  await db.libraryCopy.deleteMany()
  await db.libraryCollection.deleteMany()
  await db.libraryCenter.deleteMany()
  await db.libraryRequest.deleteMany()
  await db.libraryAudit.deleteMany()
})
afterAll(async () => {
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})

async function legacy() {
  const id = await create()
  const r = await record(db, 'staff', issue)
  const partial = await record(db, 'staff', {
    kind: 'return',
    id: r.id,
    version: 0,
    day: issue.issued,
    items: [r.items[2].id],
    refund: 10000,
    method: 'Gotówka',
  })
  const [a, b, foreign, pending] = await Promise.all(
    ['A', 'B', 'C', 'D'].map((code, i) =>
      db.libraryCopy.create({
        data: {
          collectionId: id,
          code,
          centerId: i === 2 ? 'JAG' : 'PUL',
          status: i === 3 ? 'pending' : 'ready',
        },
      }),
    ),
  )
  const [one, two] = r.items
  return { id, partial, a, b, foreign, pending, one, two, links: { [one.id]: a.id, [two.id]: b.id } }
}

it('switches only the reconciled salon, preserves historical receipts, and unlocks a returned copy', async () => {
  const { id, partial, a, b, one, links } = await legacy()
  const other = await record(db, 'other', { ...issue, centerId: 'JAG' })
  await expect(change(db, 'manager', activate(links))).rejects.toThrow(/uprawnień/)
  await admin(activate(links))
  await expect(admin(activate(links))).rejects.toThrow(/już/)
  const view = await register(db, 'staff')
  expect(view.enabled).toEqual(['PUL'])
  const current = view.loans[0]
  expect(current.items.map((i) => i.copyId)).toEqual([a.id, b.id, null])
  expect(current.items.map((i) => i.activeKey)).toEqual(['copy:' + a.id, 'copy:' + b.id, null])
  expect(current.items.map(itemLabel)).toEqual(issue.items)
  expect(registerLabel(current.items[0])).toBe('Stara nazwa 1 · A')
  expect(current.events).toEqual(partial.events)
  expect(snapshot(current).balance).toBe(30000)
  expect(view.copies.filter((c) => c.busy)).toHaveLength(2)
  expect((await register(db, 'other')).loans).toEqual([{ ...other, contacts: [] }])
  await expect(record(db, 'staff', issue)).rejects.toThrow(/Tryb/)
  await expect(record(db, 'staff', { ...issue, items: [a.id] })).rejects.toThrow()
  await expect(admin({ kind: 'archive', ...(await revision(id)), archive: 'yes' })).rejects.toThrow(/zwroty/)
  for (const [center, status] of [
    ['JAG', 'ready'],
    ['PUL', 'retired'],
  ]) {
    await expect(
      admin({ kind: 'copy', ...(await revision(id)), copy: a.id, center, status }),
    ).rejects.toThrow(/zwrot/)
  }
  await record(db, 'staff', {
    kind: 'return',
    id: current.id,
    version: 1,
    day: issue.issued,
    items: [one.id],
    refund: 0,
    method: null,
  })
  const next = await record(db, 'staff', { ...issue, items: [a.id] })
  expect(next.items[0]).toMatchObject({ name: 'Arte Lanai', copyCode: 'A', copyId: a.id })
  expect(await db.libraryAudit.count({ where: { action: 'library.activate', actorId: 'admin' } })).toBe(1)
})

it('rejects stale or ambiguous links and rolls back all assignments if activation fails at the audit write', async () => {
  const { partial, a, foreign, pending, one, two, links } = await legacy()
  for (const invalid of [
    { [one.id]: a.id },
    { ...links, [two.id]: a.id },
    { ...links, [two.id]: foreign.id },
    { ...links, [two.id]: pending.id },
    { ...links, [partial.items[2].id]: foreign.id },
  ])
    await expect(admin(activate(invalid))).rejects.toThrow()
  // Inject a late failure after both assignments and the mode switch, in this disposable database only.
  await db.$executeRawUnsafe(
    "CREATE TRIGGER fail_activation BEFORE INSERT ON LibraryAudit WHEN NEW.action='library.activate' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END",
  )
  try {
    await expect(admin(activate(links))).rejects.toThrow()
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER fail_activation')
  }
  expect((await register(db, 'staff')).loans).toEqual([{ ...partial, contacts: [] }])
  expect(await db.libraryCenter.count({ where: { enabled: true } })).toBe(0)
  expect(await db.libraryAudit.count({ where: { action: 'library.activate' } })).toBe(0)
  await admin(activate(links))
  expect((await register(db, 'staff')).enabled).toEqual(['PUL'])
})

it('lets salon staff create shared cards and add pending copies only at their own salon', async () => {
  const card = { kind: 'new', name: 'Lanai', brand: 'Arte' }
  for (const who of [undefined, 'inactive', 'installer'])
    await expect(change(db, who, card)).rejects.toThrow()
  const id = (await change(db, 'staff', card))!
  await expect(change(db, 'manager', card)).rejects.toThrow(/już istnieje/)
  await change(db, 'manager', { ...card, name: 'Selva' })
  const add = { kind: 'add', ...(await revision(id)), code: '' }
  await expect(change(db, 'staff', { ...add, center: 'JAG' })).rejects.toThrow(/uprawnień/)
  await change(db, 'staff', { ...add, center: 'PUL' })
  const copy = await db.libraryCopy.findFirstOrThrow({ where: { collectionId: id } })
  expect(copy).toMatchObject({ centerId: 'PUL', status: 'pending', code: expect.stringMatching(/^W-/) })
  const rev = { ...(await revision(id)), center: 'PUL' }
  for (const op of [
    { ...rev, kind: 'verify' },
    { ...rev, kind: 'copy', copy: copy.id, status: 'ready' },
    { ...rev, kind: 'archive', archive: 'yes' },
  ])
    await expect(change(db, 'staff', op)).rejects.toThrow(/uprawnień/)
  expect(
    (await db.libraryAudit.findMany({ where: { actorId: 'staff' }, orderBy: { id: 'asc' } })).map(
      (row) => row.action,
    ),
  ).toEqual(['library.new', 'library.add'])
})

it('enforces both sides of transfers, invalidates shelf checks, and restores an archived collection', async () => {
  const id = await create()
  const add = { kind: 'add', ...(await revision(id)), center: 'PUL', code: 'wd-1' }
  for (const who of [undefined, 'other', 'installer', 'inactive'])
    await expect(change(db, who, add)).rejects.toThrow()
  await change(db, 'manager', add)
  const copy = await db.libraryCopy.findUniqueOrThrow({ where: { code: 'WD-1' } })
  expect(copy.status).toBe('pending')
  const verify = async (center: string) => ({ kind: 'verify', ...(await revision(id)), center })
  await expect(change(db, 'manager', await verify('PUL'))).rejects.toThrow(/sztukę/)
  const move = async (center: string, status: string) => ({
    kind: 'copy',
    ...(await revision(id)),
    copy: copy.id,
    center,
    status,
  })
  for (const status of ['ready', 'repair', 'retired', 'ready']) {
    await change(db, 'manager', await move('PUL', status))
    expect((await db.libraryCopy.findUniqueOrThrow({ where: { id: copy.id } })).status).toBe(status)
  }
  await change(db, 'manager', await verify('PUL'))
  await change(db, 'other', await verify('JAG'))
  const read = () => db.libraryCollection.findUniqueOrThrow({ where: { id } })
  expect(await read()).toMatchObject({ pulVerified: true, jagVerified: true })
  const transfer = await move('JAG', 'ready')
  for (const who of ['manager', 'other']) await expect(change(db, who, transfer)).rejects.toThrow()
  await admin(transfer)
  expect(await read()).toMatchObject({ pulVerified: false, jagVerified: false })
  expect(await db.libraryCopy.findUniqueOrThrow({ where: { id: copy.id } })).toMatchObject({
    centerId: 'JAG',
    code: 'WD-1',
  })
  const archive = { kind: 'archive', ...(await revision(id)), archive: 'yes' }
  await expect(change(db, 'other', archive)).rejects.toThrow()
  await admin(archive)
  await expect(admin(await move('JAG', 'ready'))).rejects.toThrow(/przywróć/)
  await admin({ kind: 'archive', ...(await revision(id)), archive: 'no' })
  expect((await read()).archived).toBe(false)
})

it('keeps aliases, rejects stale edits and requires resolution before confirming a disputed copy', async () => {
  const id = await create()
  await db.libraryCollection.update({ where: { id }, data: { review: 'Duplikat' } })
  await admin({ kind: 'add', ...(await revision(id)), center: 'PUL', code: 'A' })
  const copy = await db.libraryCopy.findUniqueOrThrow({ where: { code: 'A' } })
  const ready = { kind: 'copy', ...(await revision(id)), center: 'PUL', copy: copy.id, status: 'ready' }
  await expect(admin(ready)).rejects.toThrow(/uwagi/)
  const edit = {
    kind: 'edit',
    ...(await revision(id)),
    name: 'Arte Lanai II',
    brand: 'Arte',
    aliases: 'Lanai, lanai',
    tags: 'Haft, haft',
    editorial: 'Sprawdzono',
    resolve: 'yes',
  }
  await expect(change(db, 'manager', edit)).rejects.toThrow()
  await admin(edit)
  await expect(admin({ ...edit, updated: '2000-01-01T00:00:00.000Z' })).rejects.toThrow(/zmieniła/)
  expect(await db.libraryCollection.findUniqueOrThrow({ where: { id } })).toMatchObject({
    aliases: expect.stringMatching(/^lanai, Arte Lanai$/i),
    tags: expect.stringMatching(/^haft$/i),
    review: '',
  })
  await change(db, 'manager', { ...ready, ...(await revision(id)) })
})

it('retains source evidence and records the admin decision for linking and excluding a row', async () => {
  const id = await create()
  const source = await db.librarySource.create({
    data: { key: 'row', batch: 'batch', sheet: 'Tapety ', row: 7, raw: '["Lanai"]', reason: 'Niejasne' },
  })
  const link = { kind: 'source', id: source.id, target: id, reason: 'Porównano wydanie' }
  await expect(change(db, 'manager', link)).rejects.toThrow()
  await expect(admin({ ...link, reason: ' ' })).rejects.toThrow()
  await admin(link)
  const read = () => db.librarySource.findUniqueOrThrow({ where: { id: source.id } })
  expect((await read()).collectionId).toBe(id)
  await admin({ ...link, target: null, reason: 'Inny rocznik' })
  expect(await read()).toMatchObject({ collectionId: null, raw: source.raw, key: source.key })
  const audit = await db.libraryAudit.findMany({
    where: { action: 'library.source', actorId: 'admin' },
    orderBy: { id: 'asc' },
  })
  expect(audit).toHaveLength(2)
  expect(JSON.parse(audit[1].detail)).toMatchObject({
    before: { collectionId: id },
    change: { reason: 'Inny rocznik', target: null },
  })
})

it('lets staff request a missing book only for their salon and logs who closed the request', async () => {
  const request = { kind: 'request', center: 'PUL', name: 'Brakujący katalog' }
  await expect(change(db, 'other', request)).rejects.toThrow()
  await change(db, 'staff', request)
  const row = await db.libraryRequest.findFirstOrThrow()
  expect(row).toMatchObject({ centerId: 'PUL', name: request.name, closed: false })
  const close = { kind: 'close', id: row.id }
  await expect(change(db, 'staff', close)).rejects.toThrow()
  await admin(close)
  expect((await db.libraryRequest.findUniqueOrThrow({ where: { id: row.id } })).closed).toBe(true)
  expect(
    await db.libraryAudit.findMany({ select: { actorId: true, action: true }, orderBy: { id: 'asc' } }),
  ).toEqual([
    { actorId: 'staff', action: 'library.request' },
    { actorId: 'admin', action: 'library.close' },
  ])
})

import { countStock, inventory } from '@/lib/library/count'
it('stages staff counts, enforces location and approval, preserves both salon inventories and rejects replay', async () => {
  const id = await create()
  const input = async (center = 'PUL', quantity = 2, approve = true) => ({
    center,
    approve,
    rows: (await inventory(db, center)).map(({ id, version }) => ({ id, version, quantity })),
  })
  await expect(countStock(db, 'staff', await input())).rejects.toThrow(/uprawnień/)
  await expect(countStock(db, 'staff', await input('JAG', 1, false))).rejects.toThrow(/uprawnień/)
  await countStock(db, 'staff', await input('PUL', 2, false))
  expect((await inventory(db, 'PUL'))[0]).toMatchObject({
    pending: true,
    verified: false,
    by: 'staff',
    quantity: 2,
    copies: [],
  })
  const batch = await input()
  await countStock(db, 'other', await input('JAG', 1))
  await countStock(db, 'manager', batch)
  await expect(countStock(db, 'manager', batch)).rejects.toThrow(/zmienił/)
  expect((await inventory(db, 'PUL'))[0]).toMatchObject({
    pending: false,
    verified: true,
    by: 'staff',
    approved: 'manager',
    quantity: 2,
  })
  await expect(countStock(db, 'manager', await input('PUL', 1))).rejects.toThrow(/kody/)
  await countStock(db, 'manager', await input('PUL', 0))
  expect(await db.libraryCopy.count({ where: { collectionId: id, status: 'retired' } })).toBe(2)
  expect((await inventory(db, 'JAG'))[0].copies).toHaveLength(1)
})
it('protects linked loans and repairs, rolls back a whole stale batch', async () => {
  const { id, links, pending } = await legacy()
  await admin(activate(links))
  await db.libraryCopy.update({ where: { id: pending.id }, data: { status: 'repair' } })
  const rows = await inventory(db, 'PUL')
  await expect(
    countStock(db, 'admin', { center: 'PUL', approve: true, rows: [{ ...rows[0], quantity: 2 }] }),
  ).rejects.toThrow(/naprawy/)
  await countStock(db, 'admin', { center: 'PUL', approve: true, rows })
  const copies = (await inventory(db, 'PUL'))[0].copies
  expect(Object.fromEntries(copies.map((c) => [c.code, [c.busy, c.status]]))).toEqual({
    A: [true, 'ready'],
    B: [true, 'ready'],
    D: [false, 'repair'],
  })
  await db.libraryCollection.create({ data: { name: 'Arte AAA', brand: 'Arte' } })
  const batch = await inventory(db, 'PUL')
  await db.libraryCollection.update({ where: { id }, data: { review: 'check' } })
  await expect(countStock(db, 'admin', { center: 'PUL', approve: true, rows: batch })).rejects.toThrow(
    /zmienił/,
  )
  expect(await db.libraryCount.count()).toBe(1)
})

it('loads both inventories beyond the SQLite relation parameter limit without losing the last card', async () => {
  await db.libraryCollection.createMany({
    data: Array.from({ length: 1205 }, (_, i) => ({ name: 'Arte Test ' + i })),
  })
  const last = await db.libraryCollection.findFirstOrThrow({ orderBy: { id: 'desc' } })
  await db.libraryCopy.createMany({
    data: [
      { collectionId: last.id, centerId: 'JAG', code: 'LAST' },
      { collectionId: last.id, centerId: 'PUL', code: 'OLD', status: 'retired' },
    ],
  })
  for (const center of ['PUL', 'JAG']) {
    const rows = await inventory(db, center)
    expect(new Set(rows.map((r) => r.id)).size).toBe(1205)
    expect(rows.find((r) => r.id === last.id)?.copies.map((c) => c.code)).toEqual(
      center === 'JAG' ? ['LAST'] : [],
    )
  }
})

it('reads more than the SQLite parameter limit in both salons and sorts across pages', async () => {
  await db.libraryCollection.createMany({
    data: Array.from({ length: 1100 }, (_, i) => ({ name: 'Arte Wzornik ' + (1100 - i), brand: 'Arte' })),
  })
  const first = await db.libraryCollection.findFirstOrThrow({ orderBy: { id: 'desc' } })
  await db.libraryCopy.createMany({
    data: ['PUL', 'JAG'].flatMap((centerId) =>
      ['ready', 'retired'].map((status) => ({
        collectionId: first.id,
        centerId,
        status,
        code: centerId + status,
      })),
    ),
  })
  for (const s of ['PUL', 'JAG']) {
    const rows = await inventory(db, s)
    expect(new Set(rows.map((r) => r.id)).size).toBe(1100)
    expect(rows[0].title).toBe('Wzornik 1')
    expect(rows[0].copies.map((c) => c.code)).toEqual([s + 'ready'])
  }
}, 30000)

import sharp from 'sharp'
import { writeCover } from '@/lib/library/cover'
import { coverName, itemCover } from '@/lib/loans/model'

it('shares a private cover across salons without invalidating counts or attaching image bytes to loans', async () => {
  const { id, links } = await legacy()
  const before = (await inventory(db, 'PUL'))[0]
  const photo = await sharp({ create: { width: 1400, height: 900, channels: 3, background: '#345432' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer()
  await expect(writeCover(db, 'inactive', id, '', photo)).rejects.toThrow()
  await expect(writeCover(db, 'staff', id, '', Buffer.from('<svg/>'))).rejects.toThrow()
  const revision = await writeCover(db, 'staff', id, '', photo)
  const saved = await db.libraryCover.findUniqueOrThrow({ where: { collectionId: id } })
  const full = await sharp(saved.photo).metadata(),
    small = await sharp(saved.thumbnail).metadata()
  expect(full.format).toBe('webp')
  expect(full.height).toBe(1000)
  expect(full.exif).toBeUndefined()
  expect(small.height).toBe(160)
  expect((await inventory(db, 'JAG'))[0].cover).toEqual({ revision })
  expect((await inventory(db, 'PUL'))[0].version).toBe(before.version)
  await expect(writeCover(db, 'other', id, '', photo)).rejects.toThrow(/zmienił/)
  const manual = await register(db, 'staff')
  expect(manual.namedCovers).toEqual([{ name: 'Arte Lanai', revision }])
  const index = new Map(manual.namedCovers.map((c) => [coverName(c.name), c]))
  expect(itemCover({ ...manual.loans[0].items[0], name: ' ARTE  Lanai ' }, index)?.revision).toBe(revision)
  expect(itemCover({ ...manual.loans[0].items[0], name: 'Lanai' }, index)).toBeUndefined()
  await admin(activate(links))
  const linked = await register(db, 'staff')
  expect(linked.copies[0].cover).toEqual({ revision })
  expect(itemCover(linked.loans[0].items[0], new Map())).toEqual({ revision })
  const next = await writeCover(db, 'other', id, revision, photo)
  expect(next).not.toBe(revision)
  await expect(writeCover(db, 'staff', id, next, null)).rejects.toThrow()
  await expect(writeCover(db, 'admin', id, revision, null)).rejects.toThrow()
  await writeCover(db, 'admin', id, next, null)
  expect(await db.libraryCover.count()).toBe(0)
  expect(await db.libraryAudit.count({ where: { action: { startsWith: 'library.cover.' } } })).toBe(3)
})

it('mixes names and codes, protects stock and reconciles only outstanding uncoded items', async () => {
  const id = await create()
  const copy = async (code: string, centerId = 'PUL') =>
    db.libraryCopy.create({ data: { collectionId: id, code, centerId, status: 'ready' } })
  const a = await copy('MIX1'),
    b = await copy('MIX2'),
    other = await copy('MIX3', 'JAG')
  const send = (items: (string | number)[]) => record(db, 'staff', { ...issue, transition: true, items })
  const view = await register(db, 'staff')
  expect(view.catalog.map((c) => c.name)).toContain('Arte Lanai')
  expect(view.copies.map((c) => c.id)).toEqual([a.id, b.id])
  await expect(send([other.id])).rejects.toThrow()
  await expect(send([a.id, ' Arte Lanai '])).rejects.toThrow(/kod/)
  await expect(send(['mix1'])).rejects.toThrow(/kod/)
  const loan = await send(['Nowa karta', a.id])
  expect(loan.items.map((i) => [i.name, i.copyId, i.copyCode])).toEqual([
    ['Nowa karta', null, null],
    ['Arte Lanai', a.id, a.code],
  ])
  await expect(send(['Inna', a.id])).rejects.toThrow()
  await expect(admin(activate({ [loan.items[0].id]: a.id }))).rejects.toThrow()
  await admin(activate({ [loan.items[0].id]: b.id }))
  expect((await register(db, 'staff')).loans[0].items.map((i) => i.copyId)).toEqual([b.id, a.id])
  await expect(send(['Inna'])).rejects.toThrow(/Tryb/)
  await record(db, 'staff', {
    kind: 'return',
    id: loan.id,
    version: 0,
    day: issue.issued,
    items: [loan.items[1].id],
    refund: 0,
    method: null,
  })
  expect((await register(db, 'staff')).copies.map((c) => c.busy)).toEqual([false, true])
})

it('blocks an exact outstanding manual name after stock confirmation without guessing its copy', async () => {
  const id = await create()
  await record(db, 'staff', { ...issue, items: ['Arte Lanai'] })
  const copy = await db.libraryCopy.create({
    data: { collectionId: id, centerId: 'PUL', code: 'NOW', status: 'ready' },
  })
  expect((await register(db, 'staff')).copies[0].manualConflict).toBe(true)
  await expect(record(db, 'staff', { ...issue, transition: true, items: [copy.id] })).rejects.toThrow(
    /bez kodu/,
  )
})
it('uses existing producer spelling and keeps genuinely new brands', async () => {
  await create()
  const id = await admin({ kind: 'new', brand: '  aRTE ', name: 'Nowa' })
  expect(await db.libraryCollection.findUnique({ where: { id: id! } })).toMatchObject({
    name: 'Arte Nowa',
    brand: 'Arte',
  })
  const next = await admin({ kind: 'new', brand: 'Nowa   Marka', name: 'Kolekcja' })
  expect(await db.libraryCollection.findUnique({ where: { id: next! } })).toMatchObject({
    brand: 'Nowa Marka',
  })
})

it('keeps optional calendar validity and exact unit cost, including zero and legacy edits', async () => {
  const id = (await change(db, 'staff', {
    kind: 'new',
    name: 'Test',
    brand: '',
    validUntil: '2028-02-29',
    cost: '125,05',
  }))!
  const read = () => db.libraryCollection.findUniqueOrThrow({ where: { id } })
  const edit = async (extra: object) =>
    admin({
      kind: 'edit',
      ...(await revision(id)),
      name: 'Test',
      brand: '',
      aliases: '',
      tags: '',
      editorial: '',
      ...extra,
    })
  await edit({})
  expect(await read()).toMatchObject({ validUntil: '2028-02-29', costCents: 12505 })
  await expect(edit({ validUntil: '2027-02-29' })).rejects.toThrow(/datę/)
  for (const cost of ['-1', '1.123', '1e3', '12345678']) await expect(edit({ cost })).rejects.toThrow(/Koszt/)
  await edit({ validUntil: '', cost: '0.00' })
  expect(await read()).toMatchObject({ validUntil: null, costCents: 0 })
  await edit({ cost: '' })
  expect((await read()).costCents).toBeNull()
})

it('confirms only selected pending copies in one authorized salon and rolls back earlier chunks on a conflict', async () => {
  const collectionId = await create()
  await db.libraryCollection.update({ where: { id: collectionId }, data: { jagVerified: true } })
  await db.libraryCopy.createMany({
    data: Array.from({ length: 202 }, (_, i) => ({
      collectionId,
      centerId: i === 201 ? 'JAG' : 'PUL',
      code: 'B' + i,
    })),
  })
  const { updated } = await revision(collectionId)
  const items = (await db.libraryCopy.findMany({ orderBy: { id: 'asc' } })).map((c) => ({
    id: c.id,
    collectionId,
    updated,
  }))
  const run = (user: string, list: typeof items) => confirmCopies(db, user, { center: 'PUL', items: list })
  for (const user of ['staff', 'other'])
    await expect(run(user, items.slice(0, 1))).rejects.toThrow(/uprawnień/)
  await expect(run('admin', items)).rejects.toThrow(/Niczego/)
  expect(await db.libraryCopy.count({ where: { status: 'ready' } })).toBe(0)
  await db.libraryCopy.update({ where: { id: items[200].id }, data: { status: 'repair' } })
  await expect(run('manager', items.slice(0, 201))).rejects.toThrow(/Niczego/)
  expect(await run('manager', items.slice(0, 199))).toBe(199)
  await expect(run('admin', [items[199]])).rejects.toThrow(/Niczego/)
  expect(await db.libraryCopy.count({ where: { status: 'ready' } })).toBe(199)
  expect(await db.libraryCollection.findUnique({ where: { id: collectionId } })).toMatchObject({
    pulVerified: false,
    jagVerified: true,
  })
  expect(await db.libraryAudit.count({ where: { action: 'library.confirmCopies' } })).toBe(1)
})

it('assigns shelves atomically in one salon, rejects stale edits and clears the shelf on transfer', async () => {
  const { id, a, b, pending, foreign } = await legacy()
  const { updated } = await revision(id)
  const assign = (user: string, ids: number[], shelf: string, old = '') =>
    setShelf(db, user, {
      center: 'PUL',
      items: ids.map((copy) => ({ id: copy, collectionId: id, updated, shelf: old })),
      shelf,
    })
  await expect(assign('other', [a.id], 'S')).rejects.toThrow(/salon/)
  await expect(assign('staff', [a.id, foreign.id], 'S')).rejects.toThrow(/zmianie/)
  await expect(assign('staff', [a.id, a.id], 'S')).rejects.toThrow()
  expect(await assign('staff', [a.id, pending.id], ' A  3 ')).toBe(2)
  await expect(assign('staff', [b.id, a.id], 'B')).rejects.toThrow(/zmianie/)
  const read = (id: number) => db.libraryCopy.findUniqueOrThrow({ where: { id } })
  expect(await read(pending.id)).toMatchObject({ shelf: 'A 3', status: 'pending' })
  expect((await read(b.id)).shelf).toBe('')
  expect(await assign('staff', [pending.id], '', 'A 3')).toBe(1)
  expect((await read(pending.id)).shelf).toBe('')
  await admin({ kind: 'copy', ...(await revision(id)), copy: a.id, center: 'JAG', status: 'ready' })
  expect(await read(a.id)).toMatchObject({ shelf: '', centerId: 'JAG' })
})

it('keeps only available items of one salon in checkout and rejects malformed or obsolete selections', async () => {
  const { a, b, foreign, pending } = await legacy()
  const { copies, catalog } = await register(db, 'staff')
  const from = (v: string) => checkout(v, 'PUL', copies, catalog, false, new Set())
  expect(from([b.id, a.id].join(','))?.copies.map((c) => c.id)).toEqual([b.id, a.id])
  for (const other of [a.id, pending.id, foreign.id, 0, -a.collectionId])
    expect(from([a.id, other].join(','))).toBeNull()
  for (const v of [
    '',
    '01',
    '-0',
    '1.2',
    '1,,2',
    '20000000000',
    Array.from({ length: 101 }, (_, i) => i + 1).join(','),
  ])
    expect(parseIds(v)).toEqual([])
  const mixed = (strict: boolean, open = new Set<string>()) =>
    checkout(String(-a.collectionId), 'PUL', [], catalog, strict, open)
  expect(mixed(false)?.names).toEqual(['Arte Lanai'])
  expect(mixed(true)).toBeNull()
  expect(mixed(false, new Set(['artelanai']))).toBeNull()
  await record(db, 'staff', { ...issue, transition: true, items: [a.id] })
  expect(
    checkout(String(a.id), 'PUL', (await register(db, 'staff')).copies, catalog, false, new Set()),
  ).toBeNull()
})

it('keeps staff notes out of receipts, tracks reminders and exposes only actual remaining copy deadlines', async () => {
  const { id, a, b } = await legacy()
  const issued = await record(db, 'staff', { ...issue, transition: true, items: [a.id, b.id] })
  const current = async () => (await register(db, 'staff')).loans.find((l) => l.id === issued.id)!
  const note = { id: issued.id, version: 0, kind: 'note', body: 'Prywatna uwaga' }
  await expect(addContact(db, 'other', note)).rejects.toThrow()
  await expect(addContact(db, 'staff', { ...note, body: ' ' })).rejects.toThrow()
  await addContact(db, 'staff', note)
  const first = await current()
  expect(first.contacts?.[0].body).toBe(note.body)
  expect(first.version).toBe(0)
  expect(receiptModel(first, 0)).toEqual(receiptModel(issued, 0))
  expect(needsReminder(first, '2024-04-02')).toBe(false)
  expect(needsReminder(first, '2024-04-03')).toBe(true)
  expect(needsReminder(first, '2024-04-04')).toBe(true)
  expect(needsReminder(first, today())).toBe(true)
  const text = reminderText(first, '2024-04-03')
  expect(text).toMatch(/jutro.*2.*Puławska/)
  expect(text).not.toContain(note.body)
  expect(smsUrl('+48 500-000-000', text, true)).toBe('sms:+48500000000&body=' + encodeURIComponent(text))
  expect(smsUrl('500 000 000', text, false)).toBe('sms:500000000?body=' + encodeURIComponent(text))
  await addContact(db, 'staff', { ...note, kind: 'sms', body: '' })
  expect(needsReminder(await current(), today())).toBe(false)
  expect(needsReminder(await current(), plusDays(today(), 1))).toBe(true)
  expect(await returnDays(db, id)).toEqual(
    new Map([
      [a.id, '2024-04-04'],
      [b.id, '2024-04-04'],
    ]),
  )
  await record(db, 'staff', { kind: 'deadline', id: issued.id, version: 0, due: '2024-04-07' })
  expect(needsReminder(await current(), today())).toBe(true)
  await expect(addContact(db, 'staff', note)).rejects.toThrow(/zmieniło/)
  const back = { kind: 'return', id: issued.id, day: '2024-04-02', refund: 0, method: null }
  await record(db, 'staff', { ...back, version: 1, items: [issued.items[0].id] })
  expect(await returnDays(db, id)).toEqual(new Map([[b.id, '2024-04-07']]))
  expect(reminderText(await current(), today())).toContain('wzornika')
  await record(db, 'staff', { ...back, version: 2, items: [issued.items[1].id] })
  expect(await returnDays(db)).toEqual(new Map())
  expect(needsReminder(await current(), today())).toBe(false)
  await expect(addContact(db, 'staff', { ...note, kind: 'call', version: 3 })).rejects.toThrow(/zwrócone/)
})

it('rejects a stale basket by name after the last pending copy in this salon was removed', async () => {
  const id = await create()
  const c = await db.libraryCopy.create({
    data: { collectionId: id, centerId: 'PUL', code: 'PEND', status: 'pending' },
  })
  const list = await register(db, 'staff')
  expect((await resolveBasket(db, String(-id), list))?.names).toEqual(['Arte Lanai'])
  expect(await resolveBasket(db, String(-id), await register(db, 'other'))).toBeNull()
  await db.libraryCopy.update({ where: { id: c.id }, data: { status: 'retired' } })
  expect(await resolveBasket(db, String(-id), list)).toBeNull()
})
