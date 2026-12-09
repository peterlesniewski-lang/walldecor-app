import { isMandateContract } from '@/lib/hr/overtime-eligibility'

// "Moje godziny" (owner decision, 2026-12-09): a person on a contract of mandate enters their own
// worked hours, the owner approves them, and only approved hours reach payroll. This replaces D16 of
// the 2026-11-24 payroll plan ("the ADMIN types the hours"). Everybody else keeps the clock widget and
// the hours typed by ADMIN / MANAGER.

type WithEmploymentType = { employmentType?: string | null }

/** Who may type their own hours on their own account. */
export function canEnterOwnHours(employee: WithEmploymentType | null | undefined): boolean {
  return isMandateContract(employee)
}

/** Statuses of an entry its owner may no longer change: an approved entry is the owner's word. */
export function isLockedForOwner(status: string | null | undefined): boolean {
  return status === 'approved'
}

export type OwnHoursWindow = { from: string; to: string }

/**
 * Days a person may type or correct on their own: from the first day of the previous month up to
 * today (both "YYYY-MM-DD", Europe/Warsaw business dates). No hours in advance, and nothing older
 * than the month that is still being settled.
 */
export function ownHoursWindow(todayIso: string): OwnHoursWindow {
  const [year, month] = todayIso.split('-').map(Number)
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
  return {
    from: `${String(previous.year).padStart(4, '0')}-${String(previous.month).padStart(2, '0')}-01`,
    to: todayIso,
  }
}

export function isWithinOwnHoursWindow(dateIso: string, todayIso: string): boolean {
  const window = ownHoursWindow(todayIso)
  return dateIso >= window.from && dateIso <= window.to
}

export const OWN_HOURS_WINDOW_ERROR = 'Godziny można wpisywać od początku poprzedniego miesiąca do dzisiaj.'
export const OWN_HOURS_LOCKED_ERROR = 'Wpis jest zatwierdzony. Zmianę zgłoś przełożonemu.'
export const OWN_HOURS_FORBIDDEN_ERROR = 'Swoje godziny wpisują tylko osoby na umowie zlecenie.'
