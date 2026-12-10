import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getWarsawBusinessDate } from '@/lib/hr/business-date'
import { OWN_HOURS_FORBIDDEN_ERROR, canEnterOwnHours, ownHoursWindow } from '@/lib/hr/own-hours'
import { getPlainCalendarMonthRange, parseMonthParam } from '@/lib/hr/time-tracking/month'
import { loadTimeTrackingRange } from '@/lib/hr/time-tracking/range-loader'

// "Moje godziny": the month of the logged-in person on a contract of mandate, with the status of
// every entry. Rows are saved through POST /api/hr/time-tracking/batch (own-hours mode).

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const employeeId = session.user.employeeId
  const employee = employeeId
    ? await prisma.employee.findUnique({
        where: { id: employeeId },
        select: { id: true, active: true, employmentType: true },
      })
    : null
  if (!employee || !employee.active || !canEnterOwnHours(employee)) {
    return NextResponse.json({ error: OWN_HOURS_FORBIDDEN_ERROR }, { status: 403 })
  }

  const today = getWarsawBusinessDate().isoDate
  const month = new URL(req.url).searchParams.get('month') ?? today.slice(0, 7)
  const parsedMonth = parseMonthParam(month)
  if (!parsedMonth || parsedMonth.year < 1000) {
    return NextResponse.json({ error: 'Invalid month format. Use YYYY-MM' }, { status: 400 })
  }

  const { start, end } = getPlainCalendarMonthRange(parsedMonth.year, parsedMonth.month)
  // The loader is always scoped to this one card, whatever the role of the account.
  const data = await loadTimeTrackingRange({
    session: { user: { role: 'EMPLOYEE', employeeId: employee.id } },
    start,
    end,
    employeeId: employee.id,
  })
  const row = data.employees[0]
  if (!row) return NextResponse.json({ error: OWN_HOURS_FORBIDDEN_ERROR }, { status: 403 })

  const totals = { approvedMinutes: 0, pendingMinutes: 0, rejectedMinutes: 0 }
  for (const entry of Object.values(row.entries)) {
    if (!entry.id || entry.clockOut == null) continue
    const net = Math.max(0, (entry.totalMinutes ?? 0) - (entry.breakMinutes ?? 0))
    if (entry.status === 'approved') totals.approvedMinutes += net
    else if (entry.status === 'rejected') totals.rejectedMinutes += net
    else totals.pendingMinutes += net
  }

  return NextResponse.json(
    {
      month,
      today,
      window: ownHoursWindow(today),
      days: data.days,
      employee: row,
      holidays: data.holidays,
      saturdayWorkable: data.saturdayWorkable,
      standardClockIn: data.standardClockIn,
      standardClockOut: data.standardClockOut,
      totals,
    },
    { headers: { 'Cache-Control': 'no-store, private' } }
  )
}
