import { describe, expect, it } from 'vitest'
import {
  OWN_HOURS_FORBIDDEN_ERROR,
  OWN_HOURS_LOCKED_ERROR,
  OWN_HOURS_WINDOW_ERROR,
  canEnterOwnHours,
  isLockedForOwner,
  isWithinOwnHoursWindow,
  ownHoursWindow,
} from '@/lib/hr/own-hours'

describe('own hours — who may enter them', () => {
  it('should allow a person on a contract of mandate (UZ)', () => {
    expect(canEnterOwnHours({ employmentType: 'UZ' })).toBe(true)
  })

  it.each(['UoP', 'UOP', 'UoD', 'B2B', 'Zarząd', 'inne', 'uz', ''])(
    'should refuse employment type "%s"',
    (employmentType) => {
      expect(canEnterOwnHours({ employmentType })).toBe(false)
    }
  )

  it('should refuse a card without an employment type', () => {
    expect(canEnterOwnHours({ employmentType: null })).toBe(false)
  })

  it('should refuse a card that does not carry the employment type field', () => {
    expect(canEnterOwnHours({})).toBe(false)
  })

  it('should refuse a missing employee record (null)', () => {
    expect(canEnterOwnHours(null)).toBe(false)
  })

  it('should refuse a missing employee record (undefined)', () => {
    expect(canEnterOwnHours(undefined)).toBe(false)
  })
})

describe('own hours — entries locked for their owner', () => {
  it('should lock an approved entry', () => {
    expect(isLockedForOwner('approved')).toBe(true)
  })

  it.each(['pending', 'rejected', 'leave', 'APPROVED', ''])(
    'should keep an entry with status "%s" editable',
    (status) => {
      expect(isLockedForOwner(status)).toBe(false)
    }
  )

  it('should keep an entry without a status editable (null)', () => {
    expect(isLockedForOwner(null)).toBe(false)
  })

  it('should keep an entry without a status editable (undefined)', () => {
    expect(isLockedForOwner(undefined)).toBe(false)
  })
})

describe('own hours — window of days a person may type', () => {
  it('should start on the first day of the previous month and end today', () => {
    expect(ownHoursWindow('2026-12-09')).toEqual({ from: '2026-11-01', to: '2026-12-09' })
  })

  it('should reach back into December of the previous year in January', () => {
    expect(ownHoursWindow('2027-01-15')).toEqual({ from: '2026-12-01', to: '2027-01-15' })
  })

  it('should cover the whole previous month on the first day of a month', () => {
    expect(ownHoursWindow('2026-12-01')).toEqual({ from: '2026-11-01', to: '2026-12-01' })
  })

  it('should cover the whole previous month on the last day of a month', () => {
    expect(ownHoursWindow('2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-03-31' })
  })

  it('should cover December and the first of January on New Year\'s Day', () => {
    expect(ownHoursWindow('2027-01-01')).toEqual({ from: '2026-12-01', to: '2027-01-01' })
  })

  it('should zero-pad a single-digit previous month', () => {
    expect(ownHoursWindow('2026-10-05').from).toBe('2026-09-01')
  })

  it('should step from February back to January without touching the year', () => {
    expect(ownHoursWindow('2026-02-28')).toEqual({ from: '2026-01-01', to: '2026-02-28' })
  })

  it('should keep the year four digits wide when stepping back below year 1000', () => {
    expect(ownHoursWindow('1000-01-10').from).toBe('0999-12-01')
  })
})

describe('own hours — is a day inside the window', () => {
  const today = '2026-12-09'

  it('should accept today (the last allowed day)', () => {
    expect(isWithinOwnHoursWindow('2026-12-09', today)).toBe(true)
  })

  it('should refuse the day after today', () => {
    expect(isWithinOwnHoursWindow('2026-12-10', today)).toBe(false)
  })

  it('should accept the first day of the previous month (the first allowed day)', () => {
    expect(isWithinOwnHoursWindow('2026-11-01', today)).toBe(true)
  })

  it('should refuse the last day of the month before the previous one', () => {
    expect(isWithinOwnHoursWindow('2026-10-31', today)).toBe(false)
  })

  it('should accept the last day of the previous month', () => {
    expect(isWithinOwnHoursWindow('2026-11-30', today)).toBe(true)
  })

  it('should accept the first day of the current month', () => {
    expect(isWithinOwnHoursWindow('2026-12-01', today)).toBe(true)
  })

  it('should refuse the same day a year earlier', () => {
    expect(isWithinOwnHoursWindow('2025-12-09', today)).toBe(false)
  })

  it('should refuse a day in the next year', () => {
    expect(isWithinOwnHoursWindow('2027-01-01', today)).toBe(false)
  })

  describe('when today is 15 January (the previous month is December of the previous year)', () => {
    const january = '2027-01-15'

    it('should accept 1 December of the previous year', () => {
      expect(isWithinOwnHoursWindow('2026-12-01', january)).toBe(true)
    })

    it('should accept 31 December of the previous year', () => {
      expect(isWithinOwnHoursWindow('2026-12-31', january)).toBe(true)
    })

    it('should refuse 30 November of the previous year', () => {
      expect(isWithinOwnHoursWindow('2026-11-30', january)).toBe(false)
    })

    it('should accept 15 January itself', () => {
      expect(isWithinOwnHoursWindow('2027-01-15', january)).toBe(true)
    })

    it('should refuse 16 January', () => {
      expect(isWithinOwnHoursWindow('2027-01-16', january)).toBe(false)
    })
  })

  describe('when today is the first day of a month', () => {
    it('should accept only that one day of the current month', () => {
      expect(isWithinOwnHoursWindow('2026-12-02', '2026-12-01')).toBe(false)
    })

    it('should still accept the first day of the previous month', () => {
      expect(isWithinOwnHoursWindow('2026-11-01', '2026-12-01')).toBe(true)
    })
  })

  describe('around a leap day', () => {
    it('should accept 29 February from a day in March of a leap year', () => {
      expect(isWithinOwnHoursWindow('2028-02-29', '2028-03-10')).toBe(true)
    })

    it('should refuse 31 January from a day in March', () => {
      expect(isWithinOwnHoursWindow('2028-01-31', '2028-03-10')).toBe(false)
    })
  })
})

describe('own hours — messages shown to the person', () => {
  it('should explain the window in Polish', () => {
    expect(OWN_HOURS_WINDOW_ERROR).toBe('Godziny można wpisywać od początku poprzedniego miesiąca do dzisiaj.')
  })

  it('should explain the approval lock in Polish', () => {
    expect(OWN_HOURS_LOCKED_ERROR).toBe('Wpis jest zatwierdzony. Zmianę zgłoś przełożonemu.')
  })

  it('should explain who may enter own hours in Polish', () => {
    expect(OWN_HOURS_FORBIDDEN_ERROR).toBe('Swoje godziny wpisują tylko osoby na umowie zlecenie.')
  })
})
