import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireFinanceAdmin, requireFinanceReportAccess } from '@/lib/finance/finance-access'
import { dashboardToday } from '@/lib/finance/actual-dashboard'
import { prisma } from '@/lib/prisma'

const PeriodSchema = z.object({
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
})
const CloseSchema = PeriodSchema.extend({ note: z.string().trim().max(500).nullish() })

/** Only a month that has already ended in Warsaw can be closed; the current one is still collecting costs. */
function isFinishedMonth(year: number, month: number, now = new Date()) {
  return `${year}-${String(month).padStart(2, '0')}` < dashboardToday(now).slice(0, 7)
}

export async function GET() {
  const auth = await requireFinanceReportAccess()
  if (auth.error) return auth.error

  const periods = await prisma.financePeriodClose.findMany({
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
  })
  return NextResponse.json({ periods })
}

/** ADMIN: confirm that the month's costs are complete. Costs count as confirmed once no document awaits a decision. */
export async function POST(req: NextRequest) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = CloseSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Wybierz rok od 2020 do 2100 i miesiąc od 1 do 12.' }, { status: 400 })
  const { year, month, note } = parsed.data
  if (!isFinishedMonth(year, month)) {
    return NextResponse.json({ error: 'Zamknąć można tylko zakończony miesiąc.' }, { status: 409 })
  }

  const actorId = auth.session.user.id
  const period = await prisma.$transaction(async (tx) => {
    const before = await tx.financePeriodClose.findUnique({ where: { year_month: { year, month } } })
    const after = await tx.financePeriodClose.upsert({
      where: { year_month: { year, month } },
      update: { source: 'MANUAL', closedById: actorId, closedAt: new Date(), note: note ?? null },
      create: { year, month, source: 'MANUAL', closedById: actorId, note: note ?? null },
    })
    await tx.costAuditLog.create({ data: {
      action: 'finance.period.close', actorId,
      beforeJson: before ? JSON.stringify(before) : null, afterJson: JSON.stringify(after),
    } })
    return after
  })

  return NextResponse.json({ period })
}

/** ADMIN: reopen a closed month, e.g. to add a cost that arrived late. */
export async function DELETE(req: NextRequest) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = PeriodSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Wybierz rok od 2020 do 2100 i miesiąc od 1 do 12.' }, { status: 400 })
  const { year, month } = parsed.data

  const actorId = auth.session.user.id
  const removed = await prisma.$transaction(async (tx) => {
    const before = await tx.financePeriodClose.findUnique({ where: { year_month: { year, month } } })
    if (!before) return null
    await tx.financePeriodClose.delete({ where: { id: before.id } })
    await tx.costAuditLog.create({ data: {
      action: 'finance.period.reopen', actorId,
      beforeJson: JSON.stringify(before), afterJson: JSON.stringify({ year, month, state: 'OPEN' }),
    } })
    return before
  })
  if (!removed) return NextResponse.json({ error: 'Ten miesiąc nie jest zamknięty.' }, { status: 404 })
  return NextResponse.json({ reopened: { year, month } })
}
