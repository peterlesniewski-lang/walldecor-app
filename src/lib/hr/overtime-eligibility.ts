import type { Prisma } from '@/generated/prisma'

// The single place that says who has overtime at all (owner decision, 2026-12-09): a person on a
// contract of mandate (umowa zlecenie, employment type UZ) is paid a flat hourly rate for every
// worked hour — no overtime, no Saturday premium, no "payout or time off" decision. Everybody else,
// including cards without an employment type, keeps overtime (nobody loses it because of missing data).

export const NO_OVERTIME_EMPLOYMENT_TYPE = 'UZ'

type WithEmploymentType = { employmentType?: string | null }

/** A person on a contract of mandate (umowa zlecenie): paid by the hour, no overtime. */
export function isMandateContract(employee: WithEmploymentType | null | undefined): boolean {
  return employee?.employmentType === NO_OVERTIME_EMPLOYMENT_TYPE
}

export function tracksOvertime(employee: WithEmploymentType | null | undefined): boolean {
  return !isMandateContract(employee)
}

/** Overtime minutes to store or show for a person: always 0 when the person has no overtime. */
export function overtimeMinutesFor(employee: WithEmploymentType | null | undefined, minutes: number): number {
  return tracksOvertime(employee) ? minutes : 0
}

/**
 * People who have overtime. Prisma's `{ not: 'UZ' }` alone would also drop NULL rows, hence the
 * explicit OR. When a query already has its own `OR`, combine via `AND: [OVERTIME_ELIGIBLE_WHERE, …]`.
 */
export const OVERTIME_ELIGIBLE_WHERE = {
  OR: [
    { employmentType: null },
    { employmentType: { not: NO_OVERTIME_EMPLOYMENT_TYPE } },
  ],
} satisfies Prisma.EmployeeWhereInput
