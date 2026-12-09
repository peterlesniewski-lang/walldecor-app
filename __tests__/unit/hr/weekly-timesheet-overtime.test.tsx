import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WeeklyTimesheet } from '@/components/hr/time-tracking/weekly-timesheet'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}))

const SATURDAY = '2026-07-25'

function saturdayRow(id: string, lastName: string, tracksOvertime: boolean | undefined) {
  return {
    id,
    firstName: 'Anna',
    lastName,
    divisionId: 'JAG',
    divisionName: 'Jagiellońska',
    avatarUrl: null,
    ...(tracksOvertime === undefined ? {} : { tracksOvertime }),
    entries: {
      [SATURDAY]: {
        id: `entry-${id}`,
        clockIn: '2026-07-25T09:00:00.000Z',
        clockOut: '2026-07-25T12:00:00.000Z',
        totalMinutes: 180,
        status: 'pending',
      },
    },
  }
}

function stubWeek(employees: ReturnType<typeof saturdayRow>[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    weekStart: '2026-07-20',
    weekEnd: '2026-07-26',
    days: [SATURDAY],
    employees,
    dailyTotals: { [SATURDAY]: 180 * employees.length },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
}

async function rowOf(lastName: string) {
  const row = (await screen.findByText(`${lastName} A.`)).closest('tr')
  if (!row) throw new Error(`Row of ${lastName} not found`)
  return within(row)
}

function renderGrid() {
  render(<WeeklyTimesheet userRole="ADMIN" divisions={[]} initialWeek="2026-W30" saturdayWorkable />)
}

beforeEach(() => {
  stubWeek([
    saturdayRow('uz', 'Zlecona', false),
    saturdayRow('uop', 'Etatowa', true),
    saturdayRow('legacy', 'Dawna', undefined),
  ])
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('WeeklyTimesheet Saturday overtime marking', () => {
  it('should not label a Saturday entry as overtime for a contract-of-mandate row', async () => {
    renderGrid()

    expect((await rowOf('Zlecona')).queryByText('Nadg. 2×')).toBeNull()
  })

  it('should still show the worked hours on Saturday for a contract-of-mandate row', async () => {
    renderGrid()

    expect((await rowOf('Zlecona')).getAllByText('3h').length).toBeGreaterThan(0)
  })

  it('should not tint the Saturday cell for a contract-of-mandate row', async () => {
    renderGrid()

    const cell = (await rowOf('Zlecona')).getAllByText('3h')[0].closest('td')
    expect(cell?.style.background).toBe('transparent')
  })

  it('should label a Saturday entry as overtime for an employment-contract row', async () => {
    renderGrid()

    expect((await rowOf('Etatowa')).getByText('Nadg. 2×')).toBeTruthy()
  })

  it('should keep the overtime label when the row carries no eligibility flag', async () => {
    renderGrid()

    expect((await rowOf('Dawna')).getByText('Nadg. 2×')).toBeTruthy()
  })
})
