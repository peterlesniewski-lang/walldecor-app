import type { ReportRow } from './import-report'
export { reportCsv } from './import-report'
export type { ReportRow } from './import-report'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Prisma, PrismaClient } from '@/generated/prisma'

const TAP = 'Tapety '
const TASK = 'Wzorniki do dodania'
const cells = z.array(z.string().max(100000).nullable())
const schema = z.object({
  tapety: z.array(cells.max(30)).min(2),
  tasks: z.array(cells.max(15)).min(1),
  metadata: z.record(z.string(), z.unknown()).optional(),
})
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const clean = (s?: string | null) => (s ?? '').trim().replace(/\s+/g, ' ')
const keyOf = (s?: string | null) => clean(s).normalize('NFC').toLowerCase()
const fold = (s: string) =>
  keyOf(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
const norm = (row: (string | null)[]) => {
  const values = row.map((v) => v ?? '')
  while (!values.at(-1) && values.length) values.pop()
  return values
}
function stock(raw: string) {
  const v = fold(raw || '')
  const match = /^tak(?:\s*[x×]\s*([1-9]\d?))?$/.exec(v)
  if (match) return { status: 'yes', count: Number(match[1] ?? 1), issue: '' }
  if (v === 'nie') return { status: 'no', count: 0, issue: '' }
  if (/^wycofan[aye]$/.test(v)) return { status: 'retired', count: 0, issue: '' }
  return { status: 'unknown', count: 0, issue: v ? 'Nieznany stan „' + raw + '”' : '' }
}

type Existing = {
  collections: { id: number; name: string; sourceKey: string | null }[]
  sources: { key: string; sheet: string; row: number; reason: string; collectionId: number | null }[]
}
async function existing(db: Prisma.TransactionClient): Promise<Existing> {
  return {
    collections: await db.libraryCollection.findMany({
      select: { id: true, name: true, sourceKey: true },
    }),
    sources: await db.librarySource.findMany({
      where: { sheet: { in: [TAP, TASK] } },
      select: { key: true, sheet: true, row: true, reason: true, collectionId: true },
    }),
  }
}
function parse(input: unknown) {
  const parsed = schema.safeParse(input)
  if (!parsed.success)
    throw Error(
      'Niepoprawna kopia arkusza. Wymagane są tablice tapety A2:AD i tasks A1:O z nagłówkami oraz tekstem lub null w komórkach. Pole ' +
        parsed.error.issues[0].path.join('.'),
    )
  const { tapety, tasks, metadata } = parsed.data
  const batch = hash(parsed.data)
  const seen = new Map<string, number>()
  const th = norm(tapety[0]),
    wh = norm(tasks[0])
  const taskName = 1
  if (
    !/^nazwa/.test(fold(th[0])) ||
    !/pul/.test(fold(th[1])) ||
    !/jag/.test(fold(th[2])) ||
    !/^nazwa/.test(fold(wh[taskName])) ||
    !/dodany/.test(fold(th[6])) ||
    !/item_id/.test(fold(th[19])) ||
    !/producent/.test(fold(th[23]))
  )
    throw Error(
      'Sprawdź nagłówki. Wymagane są nazwa, Puławska i Jagiellońska w A–C oraz nazwa wzornika w zadaniach.',
    )
  function rows(sheet: string, headers: string[], data: (string | null)[][]) {
    const tap = sheet === TAP
    return data.slice(1).map((raw, i) => {
      const values = norm(raw.slice(0, tap ? 28 : 15))
      const name = clean(values[tap ? 0 : taskName])
      const extra = metadata?.[(tap ? 'tapety:' : 'tasks:') + (i + (tap ? 3 : 2))]
      const digest = hash([sheet, headers.slice(0, tap ? 28 : 15), values, extra])
      const ordinal = (seen.get(digest) ?? 0) + 1
      seen.set(digest, ordinal)
      const key = digest + '-' + ordinal
      const menuHint = tap ? (clean(values[19]).match(/^\d+$/)?.[0] ?? '') : ''
      const line: ReportRow = {
        sheet,
        row: i + (tap ? 3 : 2),
        name,
        reason: '',
        action: '',
        collectionId: null,
        pul: tap ? clean(values[1]) : '',
        jag: tap ? clean(values[2]) : '',
        webHint: tap ? clean(values[6]) : '',
        menuHint,
      }
      return {
        key,
        line,
        values,
        raw: JSON.stringify({
          headers: headers.slice(0, tap ? 28 : 15),
          values: raw.slice(0, tap ? 28 : 15),
          metadata: extra,
        }),
        target: '',
      }
    })
  }
  return { batch, metadata, tap: rows(TAP, th, tapety), tasks: rows(TASK, wh, tasks) }
}

function plan(input: unknown, db: Existing = { collections: [], sources: [] }) {
  const { batch, tap, tasks } = parse(input)
  const all = [...tap, ...tasks]
  const byKey = new Map(db.sources.map((s) => [s.key, s]))
  const incoming = new Set(all.map((s) => s.key))
  const absent = db.sources.filter((s) => !incoming.has(s.key))
  const groups = new Map<string, typeof tap>()
  const create = new Map<
    string,
    { data: Prisma.LibraryCollectionCreateInput; pul: number; jag: number }
  >()
  const counts = {
    tapety: tap.length,
    tasks: tasks.length,
    collections: 0,
    pul: 0,
    jag: 0,
    copies: 0,
    conflicts: 0,
    missingLinks: 0,
    unnamed: 0,
    duplicateGroups: 0,
    attachedTasks: 0,
    createdCollections: 0,
    createdCopies: 0,
    createdSources: 0,
    missingSources: absent.length,
  }
  function restore(s: (typeof tap)[number]) {
    const old = byKey.get(s.key)
    if (!old) return false
    Object.assign(s.line, { collectionId: old.collectionId, reason: old.reason, action: 'Bez zmian' })
    return true
  }
  for (const s of tap) {
    counts.pul += stock(s.line.pul).count
    counts.jag += stock(s.line.jag).count
    if (!s.values.some((v) => /https?:\/\//i.test(v)) && !/https?:\/\//i.test(s.raw))
      counts.missingLinks++
    const k = keyOf(s.line.name)
    if (!k) {
      counts.unnamed++
      if (!restore(s)) Object.assign(s.line, { reason: 'Brak nazwy', action: 'Do rozstrzygnięcia' })
      continue
    }
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(s)
  }
  counts.copies = counts.pul + counts.jag
  counts.collections = groups.size
  const incomingNames = new Set([...groups.keys()].map((k) => hash([TAP, k])))
  const oldNames = new Map(db.collections.map((c) => [c.id, c.sourceKey]))
  const lostNames = absent.some(
    (s) => s.sheet === TAP && s.collectionId && !incomingNames.has(oldNames.get(s.collectionId) ?? ''),
  )
  for (const [k, group] of groups) {
    const sourceKey = hash([TAP, k])
    const duplicate = group.length > 1
    if (duplicate) counts.duplicateGroups++
    const fresh = group.filter((s) => !restore(s))
    if (!fresh.length) continue
    const matches = db.collections.filter((c) => c.sourceKey === sourceKey || keyOf(c.name) === k)
    if (matches.length || fresh.length !== group.length || lostNames) {
      for (const s of fresh) {
        const target = matches.length === 1 && matches[0].sourceKey === sourceKey ? matches[0].id : null
        Object.assign(s.line, {
          collectionId: target,
          action: 'Do rozstrzygnięcia',
          reason:
            matches.length || fresh.length !== group.length
              ? 'Zmienione dane lub zgodna nazwa w bazie. Porównaj źródła przed aktualizacją.'
              : 'W kopii zniknęła wcześniejsza nazwa. Sprawdź możliwą zmianę nazwy.',
        })
      }
      continue
    }
    const first = group[0].line
    const pul = stock(first.pul),
      jag = stock(first.jag)
    const common = (read: (s: (typeof tap)[number]) => string, fallback = '') =>
      group.every((s) => read(s) === read(group[0])) ? read(group[0]) : fallback
    const candidate = common((s) => clean(s.values[23]))
    const brand =
      candidate && (fold(first.name) + ' ').startsWith(fold(candidate) + ' ') ? candidate : ''
    const review = duplicate
      ? 'Powtórzona nazwa. Porównaj wpisy i ustal liczbę sztuk w każdym salonie.'
      : [pul.issue && 'PUL ' + pul.issue, jag.issue && 'JAG ' + jag.issue].filter(Boolean).join('. ')
    const data = {
      sourceKey,
      name: first.name,
      brand,
      review,
      pul: duplicate ? 'unknown' : pul.status,
      jag: duplicate ? 'unknown' : jag.status,
      webHint: common((s) => s.line.webHint),
      menuHint: common((s) => s.line.menuHint),
    }
    create.set(sourceKey, { data, pul: duplicate ? 0 : pul.count, jag: duplicate ? 0 : jag.count })
    for (const s of group) {
      s.target = sourceKey
      Object.assign(s.line, {
        action: duplicate ? 'Wspólna karta do przeglądu' : 'Nowa kolekcja',
        reason: review,
      })
    }
  }
  for (const s of tasks) {
    if (!restore(s)) {
      const matches = groups.get(keyOf(s.line.name)) ?? []
      const only = matches.length === 1 ? matches[0] : undefined
      if (
        only?.line.collectionId &&
        absent.some((old) => old.sheet === TASK && old.collectionId === only.line.collectionId)
      ) {
        Object.assign(s.line, {
          action: 'Do rozstrzygnięcia',
          reason: 'Zadanie mogło się zmienić. Porównaj z wcześniejszym wpisem.',
        })
      } else if (only && (only.target || only.line.collectionId)) {
        s.target = only.target
        Object.assign(s.line, { action: 'Dołącz zadanie', collectionId: only.line.collectionId })
      } else
        Object.assign(s.line, {
          action: 'Do rozstrzygnięcia',
          reason: matches.length ? 'Niejednoznaczna kolekcja' : 'Brak zgodnej nazwy kolekcji',
        })
    }
    if (s.target || s.line.collectionId) counts.attachedTasks++
  }
  const names = new Map(db.collections.map((c) => [c.id, c.name]))
  const report: ReportRow[] = [
    ...all.map((s) => s.line),
    ...absent.map((s) => ({
      sheet: s.sheet,
      row: s.row,
      name: names.get(s.collectionId ?? -1) ?? '',
      collectionId: s.collectionId,
      reason: 'Brak wcześniejszego wpisu w tej kopii',
      action: 'Zachowaj historię',
      pul: '',
      jag: '',
      webHint: '',
      menuHint: '',
    })),
  ]
  const conflicts = report.filter((r) => r.reason)
  counts.conflicts = conflicts.length
  counts.createdCollections = create.size
  counts.createdCopies = [...create.values()].reduce((n, c) => n + c.pul + c.jag, 0)
  const fresh = all.filter((s) => !byKey.has(s.key))
  counts.createdSources = fresh.length
  return { result: { batch, counts, report, conflicts }, create, fresh, all }
}

export function preview(input: unknown) {
  return plan(input).result
}
export async function previewImport(db: PrismaClient, input: unknown) {
  return plan(input, await existing(db)).result
}
export async function applyImport(
  db: PrismaClient,
  input: unknown,
  actorId: string,
  expectedPreview?: ReturnType<typeof preview>,
) {
  if (!actorId.trim()) throw Error('Wymagany autor importu.')
  return db.$transaction(
    async (tx) => {
      const { result, create, fresh, all } = plan(input, await existing(tx))
      if (expectedPreview && hash(expectedPreview) !== hash(result))
        throw Error('Dane zmieniły się. Powtórz podgląd importu.')
      const targets = new Map<string, number>()
      const copies: Prisma.LibraryCopyCreateManyInput[] = []
      for (const [key, { data, pul, jag }] of create) {
        const { id } = await tx.libraryCollection.create({ data, select: { id: true } })
        targets.set(key, id)
        for (const [centerId, count] of [
          ['PUL', pul],
          ['JAG', jag],
        ] as const) {
          for (let i = 1; i <= count; i++)
            copies.push({
              code: 'W' + id + '-' + centerId[0] + i,
              centerId,
              status: 'pending',
              collectionId: id,
            })
        }
      }
      const sources = fresh.map((s) => {
        if (s.target) {
          const id = targets.get(s.target)
          if (!id) throw Error('Brak docelowej kolekcji.')
          s.line.collectionId = id
        }
        const { sheet, row, reason, collectionId } = s.line
        return { key: s.key, batch: result.batch, sheet, row, reason, collectionId, raw: s.raw }
      })
      if (copies.length) await tx.libraryCopy.createMany({ data: copies })
      if (sources.length) await tx.librarySource.createMany({ data: sources })
      await tx.libraryAudit.create({
        data: {
          actorId,
          action: 'import',
          detail: JSON.stringify({
            batch: result.batch,
            counts: result.counts,
            rows: all.map((s) => [s.line.sheet, s.line.row, s.key, s.line.collectionId]),
          }),
        },
      })
      return result
    },
    { timeout: 120000 },
  )
}
