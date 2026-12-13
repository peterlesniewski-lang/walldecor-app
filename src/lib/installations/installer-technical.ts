import { Prisma } from '@/generated/prisma'
import { technicalDecisions } from './technical-decisions'
import { tileLibrary, specialTileNames } from './tile-template'

const yes = ['YES', 'NO', 'UNKNOWN']
const fields = {
  primed: ['Gruntowanie pod tapetę', 'YES_NO_UNKNOWN', yes],
  surface: [
    'Podłoże',
    'SINGLE',
    ['Gładka, pomalowana', 'Nowa po remoncie', 'Stara tapeta', 'Surowa', 'Inna', 'Nie wiem'],
  ],
  items: ['Na ścianie', 'MULTI', [...specialTileNames, ...tileLibrary.map((tile) => tile.name)]],
  door: ['Drzwi', 'SINGLE', ['Standardowe', 'Ukryte', 'Nie wiem']],
  paperDoor: ['Tapetowanie skrzydła', 'YES_NO_UNKNOWN', yes],
  count: ['Liczba okien', 'SINGLE', ['1', '2', '3', '4 lub więcej', 'Nie wiem']],
  recess: ['Tapetowanie wnęk', 'YES_NO_UNKNOWN', yes],
  depth: ['Głębokość wnęk', 'DIMENSION', []],
  height: ['Wysokość', 'DIMENSION', []],
  damage: ['Uszkodzenia', 'SINGLE', ['Pęknięcie', 'Ubytek', 'Inne', 'Nie wiem']],
  remove: ['Demontaż elementów', 'SINGLE', ['Wszystkie', 'Część', 'Nie', 'Nie wiem']],
} as const
const allowed = JSON.stringify(fields)
const canonicalNames = JSON.stringify(Object.fromEntries(tileLibrary.map((tile) => [tile.kind, tile.name])))
type Field = keyof typeof fields
export type InstallerTechnicalAnswer = {
  roomId: string
  key: Field
  label: string
  value: string
  highlight?: boolean
  decision?: string
}
const yesLabels: Record<string, string> = { YES: 'Tak', NO: 'Nie', UNKNOWN: 'Nie wiem' }

/**
 * Bind snapshot indexes to immutable room IDs, never to room ordering or names.
 * Select only enumerated technical values and numeric dimensions in SQL. Neither
 * full snapshot data nor free-text answers enter the installer request trace.
 */
export async function installerTechnicalAnswers(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  orderId: string,
  employeeId: string,
): Promise<InstallerTechnicalAnswer[]> {
  const values = await db.$queryRaw<
    Array<{ roomId: string; field: Field; value: string; highlight: bigint; decision: string | null }>
  >(Prisma.sql`
    WITH latest AS (
      SELECT id, formSnapshotId FROM InstallationFormSubmission
      WHERE orderId = ${orderId} AND status = 'SUBMITTED' AND submittedAt IS NOT NULL
      ORDER BY revisionNumber DESC LIMIT 1
    ), rooms AS (
      SELECT DISTINCT r.id
        FROM InstallationRoom r JOIN InstallationScope s ON s.roomId = r.id
        JOIN InstallationScopeAssignment a ON a.scopeId = s.id AND a.orderId = r.orderId
        JOIN Employee e ON e.id = a.employeeId AND e.active = 1
        JOIN InstallationVisitScope vs ON vs.scopeId = s.id AND vs.orderId = r.orderId
        JOIN InstallationVisit v ON v.id = vs.visitId AND v.orderId = r.orderId
        JOIN InstallationOrder o ON o.id = r.orderId AND o.archivedAt IS NULL AND o.status <> 'ARCHIVED'
        WHERE r.orderId = ${orderId} AND e.id = ${employeeId} AND v.status = 'CONFIRMED'
    ), options AS (
      SELECT json_extract(q.value,'$.key') AS questionKey, opt.value AS label, canonical.value AS name,
        CASE WHEN json_extract(meta.value,'$.highlight') = 1 THEN 1 ELSE 0 END AS highlight
      FROM latest l JOIN InstallationOrderFormSnapshot snap ON snap.id = l.formSnapshotId AND snap.orderId = ${orderId}
      JOIN json_each(CASE WHEN json_valid(snap.schemaJson) THEN snap.schemaJson ELSE '{}' END, '$.questions') q
      JOIN json_each(q.value, '$.options') opt
      JOIN json_each(q.value, '$.tileMeta') meta ON opt.key = meta.key
      JOIN json_each(${canonicalNames}) canonical ON canonical.key = json_extract(meta.value,'$.kind')
      WHERE json_extract(q.value,'$.type') = 'MULTI'
    )
    SELECT r.id AS roomId, f.key AS field, CAST(COALESCE(opt.name, choice.value) AS TEXT) AS value,
      COALESCE(opt.highlight,0) AS highlight,
      (SELECT option.value FROM InstallationClarification c
        JOIN json_each(${JSON.stringify(technicalDecisions)}) allowed ON allowed.key = f.key
        JOIN json_each(allowed.value) option ON option.value = c.resolution
        WHERE c.orderId = ${orderId} AND c.sourceSubmissionId = l.id AND c.questionKey = a.questionKey
          AND c.status = 'RESOLVED' ORDER BY c.resolvedAt DESC LIMIT 1) AS decision
    FROM latest l JOIN InstallationOrderFormSnapshot snap ON snap.id = l.formSnapshotId AND snap.orderId = ${orderId}
    JOIN json_each(CASE WHEN json_valid(snap.schemaJson) THEN snap.schemaJson ELSE '{}' END, '$.tileRooms') tile
    JOIN rooms r ON r.id = CASE WHEN tile.type = 'object' THEN json_extract(tile.value, '$.id') END
    JOIN json_each(${allowed}) f
    JOIN InstallationAnswer a ON a.submissionId = l.id AND a.questionKey = 'wd_r' || tile.key || '_' || f.key
      AND a.questionType = json_extract(f.value, '$[1]')
    JOIN json_each(CASE WHEN json_valid(a.valueJson) THEN a.valueJson ELSE '{}' END, '$.value') choice
    LEFT JOIN options opt ON f.key='items' AND opt.questionKey=a.questionKey AND opt.label=choice.value
    WHERE typeof(tile.key) = 'integer' AND choice.type = 'text' AND (
      opt.name IS NOT NULL OR choice.value IN (SELECT value FROM json_each(f.value, '$[2]'))
      OR (f.key IN ('depth', 'height') AND length(choice.value) BETWEEN 1 AND 4
        AND choice.value NOT GLOB '*[^0-9]*' AND CAST(choice.value AS INTEGER) >= CASE WHEN f.key = 'height' THEN 281 ELSE 1 END)
    )
  `)
  const result: InstallerTechnicalAnswer[] = []
  for (const { roomId, field, value, highlight, decision } of values) {
    const [label, type] = fields[field]
    const formatted =
      type === 'YES_NO_UNKNOWN' ? yesLabels[value] : type === 'DIMENSION' ? value + ' cm' : value
    const existing = result.find((row) => row.roomId === roomId && row.key === field)
    if (!existing) result.push({ roomId, key: field, label, value: formatted, highlight: Boolean(highlight), ...(decision && { decision }) })
    else if (type === 'MULTI') {
      existing.value += ', ' + formatted
      existing.highlight ||= Boolean(highlight)
    }
  }
  return result
}
