import { describe, expect, it } from 'vitest'
import {
  calcMonthlyReportSummary,
  type MonthlyReportEmployee,
  type MonthlyReportTimeEntry,
} from '@/lib/hr/monthly-report-summary'

// November 2026: the 10th is a Tuesday, the 14th a Saturday, the 15th a Sunday. Noon UTC keeps the
// local day of the week stable in every timezone the suite may run in.
const at = (day: string) => new Date(`${day}T12:00:00Z`)
const TUESDAY = at('2026-11-10')
const SATURDAY = at('2026-11-14')
const SUNDAY = at('2026-11-15')

function person(
  employmentType: string | null,
  timeEntries: MonthlyReportTimeEntry[],
  leaveRequests: MonthlyReportEmployee['leaveRequests'] = []
): MonthlyReportEmployee {
  return { id: 'emp-1', firstName: 'Testowy', lastName: 'Pracownik', employmentType, timeEntries, leaveRequests }
}

const saturdayShift: MonthlyReportTimeEntry = { date: SATURDAY, totalMinutes: 180, overtimeMinutes: 180 }
const weekdayWithOvertime: MonthlyReportTimeEntry = { date: TUESDAY, totalMinutes: 540, overtimeMinutes: 60 }

describe('calcMonthlyReportSummary — person on umowa zlecenie (no overtime)', () => {
  it('should report 0 overtime for a Saturday entry', () => {
    const summary = calcMonthlyReportSummary(person('UZ', [saturdayShift]), 2026, 11)
    expect(summary.overtimeMinutes).toBe(0)
  })

  it('should count Saturday minutes as standard hours', () => {
    const summary = calcMonthlyReportSummary(person('UZ', [saturdayShift]), 2026, 11)
    expect(summary.standardMinutes).toBe(180)
  })

  it('should ignore overtime stored on a weekday entry before the rule existed', () => {
    const summary = calcMonthlyReportSummary(person('UZ', [weekdayWithOvertime]), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 540, overtimeMinutes: 0 })
  })

  it('should count Sunday minutes as standard hours (every worked hour is paid)', () => {
    const summary = calcMonthlyReportSummary(
      person('UZ', [{ date: SUNDAY, totalMinutes: 120, overtimeMinutes: 0 }]),
      2026,
      11
    )
    expect(summary.standardMinutes).toBe(120)
  })

  it('should flag the person as not tracking overtime', () => {
    expect(calcMonthlyReportSummary(person('UZ', []), 2026, 11).tracksOvertime).toBe(false)
  })

  it('should add weekday and Saturday minutes into one standard total for a full month mix', () => {
    const summary = calcMonthlyReportSummary(person('UZ', [weekdayWithOvertime, saturdayShift]), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 720, overtimeMinutes: 0 })
  })
})

describe('calcMonthlyReportSummary — person with overtime (unchanged behaviour)', () => {
  it('should count a Saturday entry of a UoP person fully as overtime', () => {
    const summary = calcMonthlyReportSummary(person('UoP', [saturdayShift]), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 0, overtimeMinutes: 180, tracksOvertime: true })
  })

  it('should count a weekday entry of a UoP person as standard hours plus its stored overtime', () => {
    const summary = calcMonthlyReportSummary(person('UoP', [weekdayWithOvertime]), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 540, overtimeMinutes: 60 })
  })

  it('should keep Saturday overtime for a card without an employment type', () => {
    const summary = calcMonthlyReportSummary(person(null, [saturdayShift]), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 0, overtimeMinutes: 180, tracksOvertime: true })
  })

  it('should keep weekday overtime for a card without an employment type', () => {
    const summary = calcMonthlyReportSummary(person(null, [weekdayWithOvertime]), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 540, overtimeMinutes: 60 })
  })

  it('should still leave a Sunday entry of a UoP person out of both totals', () => {
    const summary = calcMonthlyReportSummary(
      person('UoP', [{ date: SUNDAY, totalMinutes: 120, overtimeMinutes: 120 }]),
      2026,
      11
    )
    expect(summary).toMatchObject({ standardMinutes: 0, overtimeMinutes: 0 })
  })
})

describe('calcMonthlyReportSummary — edge cases shared by every contract', () => {
  it('should return zeros for a month without entries', () => {
    const summary = calcMonthlyReportSummary(person('UoP', []), 2026, 11)
    expect(summary).toMatchObject({ standardMinutes: 0, overtimeMinutes: 0, leaveDays: 0 })
  })

  it('should treat an entry without totalMinutes as 0 minutes', () => {
    const summary = calcMonthlyReportSummary(
      person('UZ', [{ date: TUESDAY, totalMinutes: null, overtimeMinutes: 0 }]),
      2026,
      11
    )
    expect(summary.standardMinutes).toBe(0)
  })

  it('should count leave days the same way for a person on umowa zlecenie', () => {
    // Local-midnight dates, the way the calculation builds its own calendar days.
    const leave = [{ startDate: new Date(2026, 10, 9), endDate: new Date(2026, 10, 15) }]
    const summary = calcMonthlyReportSummary(person('UZ', [], leave), 2026, 11)
    expect(summary.leaveDays).toBe(5)
  })

  it('should build the name from first and last name', () => {
    expect(calcMonthlyReportSummary(person('UZ', []), 2026, 11).name).toBe('Testowy Pracownik')
  })
})
