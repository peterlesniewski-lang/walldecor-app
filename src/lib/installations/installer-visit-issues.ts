import { z } from 'zod'
import type { Prisma, PrismaClient } from '@/generated/prisma'
import { canEditInstallationOrder, type InstallationOrderViewer } from './access'

const reported = 'INSTALLATION_VISIT_ISSUE_REPORTED'
const resolved = 'INSTALLATION_VISIT_ISSUE_RESOLVED'
const visitKey = (visitId: string) => JSON.stringify({ visitId })

export const issueHold = 'Wizyta wstrzymana. Przed zakończeniem prac salon musi wyjaśnić zgłoszony problem.'
export type VisitIssue = {
  id: string
  visitId: string
  message: string
  reportedAt: string
  resolution: string | null
}

type ReadDb = Pick<Prisma.TransactionClient, 'installationAuditEvent'>

/** Call with the visit IDs from the caller's authorized projection only.
 * A resolution points to a specific report. Dates alone cannot pair concurrent events. */
export async function listVisitIssues(db: ReadDb, orderId: string, visitIds: string[]) {
  if (!visitIds.length) return []
  const keys = new Map(visitIds.map((id) => [visitKey(id), id]))
  const events = await db.installationAuditEvent.findMany({
    where: { orderId, action: { in: [reported, resolved] }, metadataJson: { in: [...keys.keys()] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, action: true, metadataJson: true, afterJson: true, createdAt: true },
  })
  const decisions = new Map<string, string>()
  const issues: VisitIssue[] = []
  for (const event of events) {
    const visitId = keys.get(event.metadataJson!)
    if (!visitId) continue
    const data = JSON.parse(event.afterJson!) as { message: string; issueId?: string }
    if (event.action === resolved && data.issueId) {
      decisions.set(visitId + ':' + data.issueId, data.message)
    } else if (event.action === reported) {
      issues.push({
        id: event.id,
        visitId,
        message: data.message,
        reportedAt: event.createdAt.toISOString(),
        resolution: null,
      })
    }
  }
  for (const issue of issues) issue.resolution = decisions.get(issue.visitId + ':' + issue.id) ?? null
  return issues
}

export async function hasVisitIssue(db: ReadDb, orderId: string, visitId: string) {
  return (await listVisitIssues(db, orderId, [visitId])).some((issue) => !issue.resolution)
}

export class VisitIssueError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const fields = z
  .object({
    expectedRevision: z.number().int().positive(),
    message: z.string().trim().min(3).max(1000),
  })
  .strict()
const decision = fields.extend({ issueId: z.string().trim().min(1).max(128) })

export async function changeVisitIssue(
  db: PrismaClient,
  args: {
    orderId: string
    visitId: string
    userId: string
    viewer: InstallationOrderViewer
    action: 'REPORT' | 'RESOLVE'
    body: unknown
  },
) {
  const { viewer, userId, orderId, visitId, action } = args
  const report = action === 'REPORT'
  if (
    viewer.authorized !== true ||
    (viewer.role === 'INSTALLER') !== report ||
    (report && (!viewer.employeeId || !viewer.employeeActive))
  )
    throw new VisitIssueError(403, 'Brak dostępu.')
  const input = (report ? fields : decision).safeParse(args.body)
  if (!input.success) throw new VisitIssueError(400, 'Sprawdź dane wizyty i wpisz od 3 do 1000 znaków.')
  const { message, expectedRevision } = input.data
  return db.$transaction(async (tx) => {
    const actor = await tx.user.findFirst({
      where: {
        id: userId,
        isActive: true,
        role: viewer.role,
        ...(['EMPLOYEE', 'INSTALLER'].includes(viewer.role)
          ? { employeeId: viewer.employeeId!, employee: { active: true } }
          : {}),
      },
      select: { id: true },
    })
    if (!actor) throw new VisitIssueError(403, 'Brak dostępu.')
    const visit = await tx.installationVisit.findFirst({
      where: {
        id: visitId,
        orderId,
        order: { archivedAt: null, status: { not: 'ARCHIVED' } },
        ...(report
          ? {
              scopes: {
                some: {
                  orderId,
                  scope: {
                    assignments: {
                      some: { orderId, employeeId: viewer.employeeId!, employee: { active: true } },
                    },
                  },
                },
              },
            }
          : {}),
      },
      select: { revision: true, status: true },
    })
    if (!visit) throw new VisitIssueError(404, 'Wizyta niedostępna.')
    if (!report) {
      const current = await tx.installationOrder.findUnique({
        where: { id: orderId },
        select: {
          archivedAt: true,
          status: true,
          primaryEmployeeId: true,
          backupEmployeeId: true,
          delegations: { select: { delegateEmployeeId: true, startsAt: true, endsAt: true, endedAt: true } },
        },
      })
      if (
        !current ||
        !canEditInstallationOrder(viewer, { ...current, installerAssignments: [], scopeAssignments: [] })
      )
        throw new VisitIssueError(403, 'Brak dostępu.')
    }
    if (visit.revision !== expectedRevision || (report && visit.status !== 'CONFIRMED'))
      throw new VisitIssueError(409, 'Wizyta uległa zmianie. Odśwież kartę.')
    const open = (await listVisitIssues(tx, orderId, [visitId])).find((issue) => !issue.resolution)
    if (report && open) throw new VisitIssueError(409, 'Problem został już zgłoszony. Odśwież kartę.')
    if (!report && (!open || !('issueId' in input.data) || input.data.issueId !== open.id))
      throw new VisitIssueError(409, 'Zgłoszenie jest nieaktualne. Odśwież kartę.')
    return tx.installationAuditEvent.create({
      data: {
        actorId: userId,
        action: report ? reported : resolved,
        orderId,
        metadataJson: visitKey(visitId),
        afterJson: JSON.stringify(report ? { message } : { issueId: open!.id, message }),
      },
      select: { id: true },
    })
  })
}
