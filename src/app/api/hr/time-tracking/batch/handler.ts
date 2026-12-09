import { NextRequest, NextResponse } from 'next/server'
import type { Session } from 'next-auth'
import type { PrismaClient } from '@/generated/prisma'
import { canViewEmployeeRecord } from '@/lib/hr/access'
import {
  getWarsawBusinessDate,
  getWarsawBusinessDateQueryRange,
  toWarsawBusinessDateUtcMidnight,
} from '@/lib/hr/business-date'
import { timeEntryBatchMutationSchema } from '@/lib/hr/schemas'
import {
  calculateBatchOvertimeMinutes,
  validateTimeMutationRow,
} from '@/lib/hr/time-tracking/batch-policy'
import { getHrSettings } from '@/lib/hr/hr-settings'
import { overtimeMinutesFor } from '@/lib/hr/overtime-eligibility'
import {
  OWN_HOURS_FORBIDDEN_ERROR,
  OWN_HOURS_LOCKED_ERROR,
  OWN_HOURS_WINDOW_ERROR,
  canEnterOwnHours,
  isLockedForOwner,
  isWithinOwnHoursWindow,
} from '@/lib/hr/own-hours'
import { notifyOwnHoursPending } from '@/lib/hr/own-hours-notification'
import {
  runSerializableTransactionWithRetry,
  SerializableTransactionConflictError,
} from '@/lib/hr/serializable-transaction'

const DUPLICATE_DATE_ERROR = 'Data występuje w żądaniu więcej niż raz'
const ENTRY_OWNERSHIP_ERROR = 'Wpis nie istnieje lub nie należy do wybranego pracownika'
const ENTRY_DATE_ERROR = 'Wskazany wpis należy do innej daty'
const ENTRY_EXISTS_ERROR = 'Wpis dla tego pracownika i dnia już istnieje'
const APPROVED_LEAVE_ERROR = 'Zatwierdzony urlop blokuje utworzenie wpisu dla tego dnia'
const SERIALIZABLE_CONFLICT_ERROR =
  'Zmiany czasu pracy nie zostały zapisane z powodu równoczesnej zmiany. Spróbuj ponownie.'

type BatchRow = {
  entryId?: string
  date: string
  clockIn: string
  clockOut: string
  breakMinutes: number
}

type ValidRow = {
  index: number
  row: BatchRow
  clockIn: Date
  clockOut: Date
  canonicalDate: Date
  totalMinutes: number
  breakMinutes: number
  overtimeMinutes: number
}

type SavedRow = {
  index: number
  date: string
  entryId: string
}

export interface TimeEntryBatchHandlerDependencies {
  prisma: PrismaClient
  getSession: () => Promise<Session | null>
  getHrSettings: typeof getHrSettings
}

class TimeEntryUniqueConflictError extends Error {
  constructor(readonly rowIndex: number) {
    super('Time entry employee/date uniqueness conflict')
  }
}

function isTimeEntryDateUniqueConstraintError(error: unknown): boolean {
  if (
    typeof error !== 'object' ||
    error === null ||
    !('code' in error) ||
    error.code !== 'P2002' ||
    !('meta' in error) ||
    typeof error.meta !== 'object' ||
    error.meta === null
  ) {
    return false
  }

  const meta = error.meta
  if (!('modelName' in meta) || meta.modelName !== 'TimeEntry') return false
  if (!('target' in meta)) return false

  const target = meta.target
  return (
    Array.isArray(target) &&
    target.length === 2 &&
    target[0] === 'employeeId' &&
    target[1] === 'date'
  )
}

function getCounts(values: Array<string | undefined>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const value of values) {
    if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

function getRequestedDateRange(dates: string[]): { gte: Date; lte: Date } {
  const sortedDates = [...dates].sort()
  const firstDate = new Date(`${sortedDates[0]}T00:00:00.000Z`)
  const lastDate = new Date(`${sortedDates.at(-1)}T00:00:00.000Z`)

  return {
    gte: getWarsawBusinessDateQueryRange(firstDate).gte,
    lte: getWarsawBusinessDateQueryRange(lastDate).lte,
  }
}

function leaveOverlapsDate(
  leave: {
    startDate: Date
    endDate: Date
    isRemoteWork: boolean
    isDelegation: boolean
  },
  date: string
): boolean {
  if (leave.isRemoteWork || leave.isDelegation) return false

  const startDate = getWarsawBusinessDate(leave.startDate).isoDate
  const endDate = getWarsawBusinessDate(leave.endDate).isoDate
  return startDate <= date && date <= endDate
}

async function saveValidRows(
  db: PrismaClient,
  employeeId: string,
  rows: ValidRow[],
  failedByIndex: Map<number, string>,
  // "Moje godziny": the person saves their own rows. An approved entry stays untouched and a
  // corrected (also a rejected) one goes back to waiting for approval.
  ownHours: boolean
): Promise<SavedRow[]> {
  let pendingRows = rows

  while (pendingRows.length > 0) {
    try {
      const result = await runSerializableTransactionWithRetry(() =>
        db.$transaction(async (tx) => {
          const createRows = pendingRows.filter((candidate) => !candidate.row.entryId)
          const createDateRange =
            createRows.length > 0
              ? getRequestedDateRange(createRows.map((candidate) => candidate.row.date))
              : null
          const approvedLeaves = createDateRange
            ? await tx.leaveRequestNew.findMany({
                where: {
                  employeeId,
                  status: 'approved',
                  isRemoteWork: false,
                  isDelegation: false,
                  startDate: { lte: createDateRange.lte },
                  endDate: { gte: createDateRange.gte },
                },
                select: {
                  startDate: true,
                  endDate: true,
                  isRemoteWork: true,
                  isDelegation: true,
                },
              })
            : []
          const saved: SavedRow[] = []
          const rowFailures: Array<{ index: number; error: string }> = []

          for (const candidate of pendingRows) {
            if (
              !candidate.row.entryId &&
              approvedLeaves.some((leave) =>
                leaveOverlapsDate(leave, candidate.row.date)
              )
            ) {
              rowFailures.push({
                index: candidate.index,
                error: APPROVED_LEAVE_ERROR,
              })
              continue
            }

            const data = {
              date: candidate.canonicalDate,
              clockIn: candidate.clockIn,
              clockOut: candidate.clockOut,
              totalMinutes: candidate.totalMinutes,
              breakMinutes: candidate.breakMinutes,
              overtimeMinutes: candidate.overtimeMinutes,
              source: 'bulk',
            }

            if (candidate.row.entryId && ownHours) {
              // The status is checked inside the transaction: an entry approved a moment ago is not overwritten.
              const updated = await tx.timeEntry.updateMany({
                where: { id: candidate.row.entryId, employeeId, status: { not: 'approved' } },
                data: { ...data, status: 'pending', approvedById: null },
              })
              if (updated.count === 0) {
                rowFailures.push({ index: candidate.index, error: OWN_HOURS_LOCKED_ERROR })
                continue
              }
              saved.push({
                index: candidate.index,
                date: candidate.row.date,
                entryId: candidate.row.entryId,
              })
              continue
            }

            try {
              const entry = candidate.row.entryId
                ? await tx.timeEntry.update({
                    where: { id: candidate.row.entryId },
                    data,
                    select: { id: true },
                  })
                : await tx.timeEntry.create({
                    data: {
                      employeeId,
                      ...data,
                      status: 'pending',
                    },
                    select: { id: true },
                  })

              saved.push({
                index: candidate.index,
                date: candidate.row.date,
                entryId: entry.id,
              })
            } catch (error) {
              if (isTimeEntryDateUniqueConstraintError(error)) {
                throw new TimeEntryUniqueConflictError(candidate.index)
              }
              throw error
            }
          }

          return { saved, rowFailures }
        }, { isolationLevel: 'Serializable' })
      )

      for (const failure of result.rowFailures) {
        failedByIndex.set(failure.index, failure.error)
      }
      return result.saved
    } catch (error) {
      if (!(error instanceof TimeEntryUniqueConflictError)) throw error

      failedByIndex.set(error.rowIndex, ENTRY_EXISTS_ERROR)
      pendingRows = pendingRows.filter((candidate) => candidate.index !== error.rowIndex)
    }
  }

  return []
}

async function handleTimeEntryBatch(
  req: NextRequest,
  {
    prisma: db,
    getSession,
    getHrSettings: loadHrSettings,
  }: TimeEntryBatchHandlerDependencies
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // "Moje godziny": an EMPLOYEE may save rows, but only for their own card on a contract of mandate
  // (checked once the card is loaded).
  const ownHours = session.user.role === 'EMPLOYEE'
  if (session.user.role !== 'ADMIN' && session.user.role !== 'MANAGER' && !ownHours) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
  }

  const parsed = timeEntryBatchMutationSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid input', details: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const { employeeId, rows } = parsed.data
  const [targetEmployee, viewerEmployee] = await Promise.all([
    db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, firstName: true, lastName: true, divisionId: true, active: true, employmentType: true },
    }),
    session.user.role === 'MANAGER' && session.user.employeeId
      ? db.employee.findUnique({
          where: { id: session.user.employeeId },
          select: { id: true, divisionId: true, active: true },
        })
      : Promise.resolve(null),
  ])
  if (!targetEmployee) {
    return session.user.role === 'ADMIN'
      ? NextResponse.json({ error: 'Employee not found' }, { status: 404 })
      : NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  if (!canViewEmployeeRecord(session, targetEmployee, viewerEmployee)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (ownHours && (!canEnterOwnHours(targetEmployee) || targetEmployee.active === false)) {
    return NextResponse.json({ error: OWN_HOURS_FORBIDDEN_ERROR }, { status: 403 })
  }
  const today = getWarsawBusinessDate().isoDate

  const [timeRule, hrSettings] = await Promise.all([
    targetEmployee.divisionId
      ? db.timeTrackingRule.findFirst({
          where: { divisionId: targetEmployee.divisionId },
          orderBy: { id: 'asc' },
          select: { overtimeThreshold: true },
        })
      : Promise.resolve(null),
    loadHrSettings(),
  ])
  const ruleThresholdMinutes = timeRule
    ? Math.round(timeRule.overtimeThreshold * 60)
    : null
  const overtimeThresholdMinutes =
    ruleThresholdMinutes !== null &&
    Number.isFinite(ruleThresholdMinutes) &&
    ruleThresholdMinutes >= 0
      ? ruleThresholdMinutes
      : hrSettings.overtimeThresholdMinutes

  const dateCounts = getCounts(rows.map((row) => row.date))
  const requestedDateRange = getRequestedDateRange(rows.map((row) => row.date))
  const referencedEntryIds = rows
    .map((row) => row.entryId)
    .filter((entryId): entryId is string => entryId !== undefined)

  const existingEntries = await db.timeEntry.findMany({
    where: {
      OR: [
        ...(referencedEntryIds.length > 0
          ? [{ id: { in: referencedEntryIds } }]
          : []),
        {
          employeeId,
          date: requestedDateRange,
        },
      ],
    },
    select: {
      id: true,
      employeeId: true,
      date: true,
      status: true,
    },
  })

  const entriesById = new Map(existingEntries.map((entry) => [entry.id, entry]))
  const entriesByDate = new Map<string, typeof existingEntries>()
  for (const entry of existingEntries) {
    if (entry.employeeId !== employeeId) continue
    const date = getWarsawBusinessDate(entry.date).isoDate
    const entries = entriesByDate.get(date) ?? []
    entries.push(entry)
    entriesByDate.set(date, entries)
  }

  const failedByIndex = new Map<number, string>()
  const validRows: ValidRow[] = []

  rows.forEach((row, index) => {
    if ((dateCounts.get(row.date) ?? 0) > 1) {
      failedByIndex.set(index, DUPLICATE_DATE_ERROR)
      return
    }
    const validation = validateTimeMutationRow(row)
    if (!validation.valid) {
      failedByIndex.set(index, validation.error)
      return
    }
    if (ownHours && !isWithinOwnHoursWindow(row.date, today)) {
      failedByIndex.set(index, OWN_HOURS_WINDOW_ERROR)
      return
    }

    const existingForDate = entriesByDate.get(row.date) ?? []
    if (row.entryId) {
      const referencedEntry = entriesById.get(row.entryId)
      if (!referencedEntry || referencedEntry.employeeId !== employeeId) {
        failedByIndex.set(index, ENTRY_OWNERSHIP_ERROR)
        return
      }
      if (getWarsawBusinessDate(referencedEntry.date).isoDate !== row.date) {
        failedByIndex.set(index, ENTRY_DATE_ERROR)
        return
      }
      if (existingForDate.some((entry) => entry.id !== row.entryId)) {
        failedByIndex.set(index, ENTRY_EXISTS_ERROR)
        return
      }
      if (ownHours && isLockedForOwner(referencedEntry.status)) {
        failedByIndex.set(index, OWN_HOURS_LOCKED_ERROR)
        return
      }
    } else {
      if (existingForDate.length > 0) {
        failedByIndex.set(index, ENTRY_EXISTS_ERROR)
        return
      }
    }

    const clockIn = new Date(row.clockIn)
    validRows.push({
      index,
      row,
      clockIn,
      clockOut: new Date(row.clockOut),
      canonicalDate: toWarsawBusinessDateUtcMidnight(clockIn),
      totalMinutes: validation.totalMinutes,
      breakMinutes: validation.breakMinutes,
      // A person on a contract of mandate (UZ) has no overtime, Saturdays included.
      overtimeMinutes: overtimeMinutesFor(
        targetEmployee,
        calculateBatchOvertimeMinutes({
          date: row.date,
          totalMinutes: validation.totalMinutes,
          breakMinutes: validation.breakMinutes,
          overtimeThresholdMinutes,
        })
      ),
    })
  })

  let savedRows: SavedRow[]
  try {
    savedRows = await saveValidRows(db, employeeId, validRows, failedByIndex, ownHours)
  } catch (error) {
    if (error instanceof SerializableTransactionConflictError) {
      return NextResponse.json(
        { error: SERIALIZABLE_CONFLICT_ERROR },
        { status: 409 }
      )
    }
    throw error
  }
  const saved = savedRows
    .sort((left, right) => left.index - right.index)
    .map(({ date, entryId }) => ({ date, entryId }))
  const failed = rows.flatMap((row, index) => {
    const error = failedByIndex.get(index)
    return error ? [{ date: row.date, error }] : []
  })

  if (ownHours && saved.length > 0) {
    // The hours are saved whatever happens here: a failed notice must not turn the save into an error.
    try {
      await notifyOwnHoursPending(db, targetEmployee, saved.map((row) => row.date))
    } catch (error) {
      console.error('[own-hours] could not notify the owner about hours waiting for approval', error)
    }
  }

  return NextResponse.json({ saved, failed })
}

export function createTimeEntryBatchHandler(
  dependencies: TimeEntryBatchHandlerDependencies
) {
  return (req: NextRequest) => handleTimeEntryBatch(req, dependencies)
}
