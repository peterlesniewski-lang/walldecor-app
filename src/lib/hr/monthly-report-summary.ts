import { tracksOvertime } from '@/lib/hr/overtime-eligibility'

// Per-person numbers of the monthly PDF report (/api/hr/reports/monthly-pdf). Pure calculation, kept
// outside the route file so it can be unit-tested (a Next.js route module may only export handlers).

export type MonthlyReportTimeEntry = {
  date: Date
  totalMinutes: number | null
  overtimeMinutes: number | null
}

export type MonthlyReportLeaveRequest = {
  startDate: Date
  endDate: Date
}

export type MonthlyReportEmployee = {
  id: string
  firstName: string
  lastName: string
  employmentType: string | null
  timeEntries: MonthlyReportTimeEntry[]
  leaveRequests: MonthlyReportLeaveRequest[]
}

export type MonthlyReportSummary = {
  name: string
  standardMinutes: number
  overtimeMinutes: number
  leaveDays: number
  /** False for a person without overtime (umowa zlecenie): the report shows "—" instead of a value. */
  tracksOvertime: boolean
}

export const NO_OVERTIME_LABEL = '—'

export function calcMonthlyReportSummary(
  employee: MonthlyReportEmployee,
  year: number,
  month: number
): MonthlyReportSummary {
  const hasOvertime = tracksOvertime(employee)
  let standardMinutes = 0
  let overtimeMinutes = 0

  for (const entry of employee.timeEntries) {
    const d = new Date(entry.date)
    const dow = d.getDay() // 0=Sun, 6=Sat
    const mins = entry.totalMinutes ?? 0

    if (!hasOvertime) {
      // Flat hourly rate: every worked minute is a standard one, whatever the day of the week, and
      // the stored overtimeMinutes (possibly non-zero from before the rule) are ignored.
      standardMinutes += mins
    } else if (dow === 6) {
      // Saturday = overtime
      overtimeMinutes += mins
    } else if (dow !== 0) {
      // Mon–Fri: standard hours + any overtime field
      standardMinutes += mins
      overtimeMinutes += entry.overtimeMinutes ?? 0
    }
  }

  // Count working days (Mon–Fri) covered by approved leave requests
  const daysInMonth = new Date(year, month, 0).getDate()
  let leaveDays = 0

  for (let day = 1; day <= daysInMonth; day++) {
    const dateObj = new Date(year, month - 1, day)
    const dow = dateObj.getDay()
    if (dow === 0 || dow === 6) continue // skip weekends

    const covered = employee.leaveRequests.some((lr) => {
      const s = new Date(lr.startDate)
      const e = new Date(lr.endDate)
      s.setHours(0, 0, 0, 0)
      e.setHours(23, 59, 59, 999)
      return dateObj >= s && dateObj <= e
    })
    if (covered) leaveDays++
  }

  return {
    name: `${employee.firstName} ${employee.lastName}`,
    standardMinutes,
    overtimeMinutes,
    leaveDays,
    tracksOvertime: hasOvertime,
  }
}
