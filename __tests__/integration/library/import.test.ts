// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PrismaClient } from '@/generated/prisma'
import { preview, previewImport, applyImport, reportCsv } from '@/lib/library/import'

const dir = mkdtempSync(join(tmpdir(), 'library-import-'))
const url = 'file:' + join(dir, 'isolated.db')
const db = new PrismaClient({ datasourceUrl: url })
beforeAll(() => {
  writeFileSync(join(dir, 'isolated.db'), '')
  execFileSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'],
    { env: { ...process.env, DATABASE_URL: url } },
  )
}, 30000)
afterAll(async () => {
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})
beforeEach(async () => {
  await db.librarySource.deleteMany()
  await db.libraryCopy.deleteMany()
  await db.libraryCollection.deleteMany()
  await db.libraryAudit.deleteMany()
})
const head = Array<string>(24).fill('')
Object.assign(head, {
  0: 'Nazwa',
  1: 'Puławska',
  2: 'Jagiellońska',
  6: 'dodany na stronę',
  19: 'AUDYT MENU item_id',
  23: 'AUTO producent',
})
const tasks = [['źródłowy wiersz', 'nazwa wzornika']]
const sample = {
  tapety: [head, ['Dreamland', 'TAK x 2', 'TAK'], ['Album 7', 'wycofany', 'NIE']],
  tasks: [...tasks, ['999', 'dreamland', 'link']],
  metadata: { 'tapety:3': { note: 'miesiąc 12.2023' } },
}
it('validates layout, preserves editions, reports each source and neutralizes CSV formulas', () => {
  expect(() => preview({ ...sample, tapety: [['wrong'], ['a']] })).toThrow(/nagłówki/)
  const r = preview({ tapety: [head, ['=1+1', '??'], ['Album 6'], ['Album 7'], [null]], tasks })
  expect(r.counts).toMatchObject({ collections: 3, conflicts: 2, unnamed: 1 })
  expect(reportCsv(r.report)).toContain('"\'=1+1"')
})
it('stages pending copies, preserves metadata, matches tasks by name and replays reordered rows without overwrites', async () => {
  const result = await applyImport(db, sample, 'admin')
  expect(result.counts).toMatchObject({ createdCopies: 3, createdSources: 3, attachedTasks: 1 })
  expect(result.report[2].collectionId).toBe(result.report[0].collectionId)
  expect((await db.libraryCopy.findMany()).map((c) => c.status)).toEqual([
    'pending',
    'pending',
    'pending',
  ])
  expect(await db.libraryCollection.findFirst({ where: { name: 'Album 7' } })).toMatchObject({
    pul: 'retired',
    jag: 'no',
  })
  expect((await db.librarySource.findFirst({ where: { row: 3 } }))?.raw).toContain('12.2023')
  await db.libraryCollection.updateMany({ data: { name: 'Ręczna korekta' } })
  const reversed = {
    ...sample,
    tapety: [head, sample.tapety[2], sample.tapety[1]],
    metadata: { 'tapety:4': sample.metadata['tapety:3'] },
  }
  for (const data of [sample, reversed])
    expect((await applyImport(db, data, 'admin')).counts).toMatchObject({
      createdCollections: 0,
      createdCopies: 0,
      createdSources: 0,
      missingSources: 0,
    })
  expect(await db.libraryCollection.count({ where: { name: 'Ręczna korekta' } })).toBe(2)
})
it('keeps duplicate originals, ambiguous tasks and conflicts without adding their counts', async () => {
  const data = {
    tapety: [
      head,
      ['Palatino', 'TAK', '', '', '', '', 'nie'],
      [' PALATINO ', 'TAK', '', '', '', '', 'tak'],
    ],
    tasks: [...tasks, ['3', 'Palatino'], ['3', 'Palatino']],
  }
  const r = await applyImport(db, data, 'admin')
  expect(r.counts).toMatchObject({
    duplicateGroups: 1,
    attachedTasks: 0,
    createdCopies: 0,
    createdSources: 4,
  })
  expect(r.report[0].collectionId).toBe(r.report[1].collectionId)
  expect((await db.libraryCollection.findFirst())?.webHint).toBe('')
  expect((await applyImport(db, data, 'admin')).counts.createdSources).toBe(0)
})
it('flags changed and missing rows without deleting stock or creating a possible rename', async () => {
  await applyImport(db, sample, 'admin')
  const data = { tapety: [head, ['Dreamland', 'NIE'], ['Album 8']], tasks }
  const check = await previewImport(db, data)
  expect(check.counts).toMatchObject({ createdCopies: 0, createdCollections: 0, missingSources: 3 })
  expect(await db.librarySource.count()).toBe(3)
  await applyImport(db, data, 'admin')
  expect(await db.libraryCopy.count()).toBe(3)
  expect(await db.librarySource.count()).toBe(5)
})
it('rolls back the entire batch if a code is already in use', async () => {
  const old = await db.libraryCollection.create({ data: { name: 'Istniejąca' } })
  await db.libraryCopy.create({
    data: { collectionId: old.id, centerId: 'PUL', code: 'W' + (old.id + 1) + '-P1' },
  })
  await expect(applyImport(db, sample, 'admin')).rejects.toThrow()
  expect(await db.libraryCollection.count()).toBe(1)
  expect(await db.librarySource.count()).toBe(0)
  expect(await db.libraryAudit.count()).toBe(0)
})

it('rejects a stale preview inside the write transaction', async () => {
  const proposal = await previewImport(db, sample)
  await db.libraryCollection.create({ data: { name: 'Dreamland' } })
  await expect(applyImport(db, sample, 'admin', proposal)).rejects.toThrow(/Powtórz podgląd/)
  expect(await db.librarySource.count()).toBe(0)
  expect(await db.libraryAudit.count()).toBe(0)
})
