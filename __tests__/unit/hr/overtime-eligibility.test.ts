import { describe, expect, it } from 'vitest'
import {
  NO_OVERTIME_EMPLOYMENT_TYPE,
  OVERTIME_ELIGIBLE_WHERE,
  overtimeMinutesFor,
  tracksOvertime,
} from '@/lib/hr/overtime-eligibility'

describe('overtime eligibility', () => {
  it('should treat a contract of mandate (UZ) as having no overtime', () => {
    expect(tracksOvertime({ employmentType: 'UZ' })).toBe(false)
  })

  it.each(['UoP', 'UoD', 'Zarząd', 'inne', 'B2B'])(
    'should keep overtime for employment type %s',
    (employmentType) => {
      expect(tracksOvertime({ employmentType })).toBe(true)
    }
  )

  it('should keep overtime for a card without an employment type', () => {
    expect(tracksOvertime({ employmentType: null })).toBe(true)
  })

  it('should keep overtime when the employee record is missing', () => {
    expect(tracksOvertime(null)).toBe(true)
  })

  it('should return zero overtime minutes for a contract of mandate', () => {
    expect(overtimeMinutesFor({ employmentType: 'UZ' }, 450)).toBe(0)
  })

  it('should pass overtime minutes through for an employment contract', () => {
    expect(overtimeMinutesFor({ employmentType: 'UoP' }, 450)).toBe(450)
  })

  it('should keep zero overtime minutes at zero for an employment contract', () => {
    expect(overtimeMinutesFor({ employmentType: 'UoP' }, 0)).toBe(0)
  })

  it('should select cards without an employment type together with every type except UZ', () => {
    expect(OVERTIME_ELIGIBLE_WHERE).toEqual({
      OR: [
        { employmentType: null },
        { employmentType: { not: NO_OVERTIME_EMPLOYMENT_TYPE } },
      ],
    })
  })
})
