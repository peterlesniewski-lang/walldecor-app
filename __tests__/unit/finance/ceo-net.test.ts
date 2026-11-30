import { describe, expect, it } from 'vitest'
import { buildActualDashboard, type DashboardRevenue } from '@/lib/finance/actual-dashboard'
import { confirmedDocumentNet, type DashboardCostEvent, type DashboardRevenueBasis } from '@/lib/finance/ceo-net'
import type { SubiektRevenueNetCell } from '@/lib/finance/revenue-net'
import { employeeCostReadiness } from '@/lib/finance/employee-cost-readiness'

const channels = [['JAG', 'SALON'], ['JAG', 'MONTAZ'], ['PUL', 'SALON'], ['PUL', 'MONTAZ'], ['PUL', 'ECOMMERCE']]
const revenue = (month: number, amount = 100): DashboardRevenue[] => channels.map(([costCenterId, channel]) => ({
  year: 2026, month, amount, costCenterId, channel, asOfDate: new Date(Date.UTC(2026, month, 0)).toISOString().slice(0, 10),
}))
const basis = (costCenterId: string, netAmount: number, grossAmountSnapshot: number, month = 8): DashboardRevenueBasis => ({
  year: 2026, month, costCenterId, netAmount, grossAmountSnapshot,
})
const document = (netAmount: number | null, grossAmount: number, parts: DashboardCostEvent['parts'], month = 8, extra: Partial<DashboardCostEvent> = {}): DashboardCostEvent => ({
  status: 'APPROVED', eventDate: new Date(`2026-${String(month).padStart(2, '0')}-15T00:00:00Z`), currency: 'PLN', grossAmount, netAmount, vatAmount: null, parts, ...extra,
})
const build = (overrides: Partial<Parameters<typeof buildActualDashboard>[0]> = {}) => buildActualDashboard({
  period: { year: 2026, month: 8 }, today: '2026-09-10', revenue: [], previousRevenue: [], actualEntries: [], costEvents: [], previousActualEntries: [], previousCostEvents: [], waitingInvoices: [], ...overrides,
})

describe('CEO net figures', () => {
  it('uses an entered mixed-rate net instead of dividing gross by 1.23', () => {
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      costEvents: [document(80, 100, [{ grossAmount: 100, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] }])],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect(model.selected.net.revenueNet).toBe(410)
    expect(model.selected.net.revenueNet).not.toBe(Math.round(500 / 1.23 * 100) / 100)
    expect(model.selected.net.costsNet).toBe(80)
    expect(model.selected.net.resultNet).toBe(330)
    expect(model.selected.net.chartValue).toBe(330)
    expect(model.byCenter.find((row) => row.costCenterId === 'PUL')?.net.costsNet).toBe(80)
    expect(model.byCenter.find((row) => row.costCenterId === 'JAG')?.net.costsStatus).toBe('confirmed')
  })

  it('keeps a missing net basis empty instead of inventing 100 from 123 gross', () => {
    const model = build({ revenue: [{ year: 2026, month: 8, costCenterId: 'JAG', channel: 'SALON', amount: 123, asOfDate: '2026-08-31' }] })
    expect(model.selected.net.revenueNet).toBeNull()
    expect(model.selected.net.chartValue).toBeNull()
    expect(model.selected.net.gaps).toEqual([{ costCenterId: 'JAG', status: 'missing', gross: 123 }])
    expect(confirmedDocumentNet({ currency: 'PLN', grossAmount: 123, netAmount: null, vatAmount: null }).net).toBeNull()
  })

  it('drops a net basis when the gross snapshot no longer matches the same revenue', () => {
    const model = build({ revenue: revenue(8), revenueBases: [basis('JAG', 160, 199), basis('PUL', 250, 300)] })
    expect(model.selected.net.revenueNet).toBeNull()
    expect(model.selected.net.gaps).toContainEqual({ costCenterId: 'JAG', status: 'stale', gross: 200 })
  })

  it('derives document net from a stored VAT amount and refuses a foreign document', () => {
    expect(confirmedDocumentNet({ currency: 'PLN', grossAmount: 123, netAmount: null, vatAmount: 23 })).toEqual({ status: 'confirmed', net: 100 })
    expect(confirmedDocumentNet({ currency: 'EUR', grossAmount: 123, netAmount: 100, vatAmount: 23 })).toEqual({ status: 'foreign', net: null })
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      costEvents: [
        document(null, 123, [{ grossAmount: 123, tags: [], allocations: [{ costCenterId: 'JAG', percent: 100 }] }], 8, { vatAmount: 23 }),
        document(null, 50, [{ grossAmount: 50, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] }]),
      ],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect(model.selected.net.costsNet).toBeNull()
    expect(model.selected.net.knownDocumentNet).toBe(100)
    expect(model.selected.net.missingNetDocumentCount).toBe(1)
    expect(model.selected.net.resultNet).toBeNull()
  })

  it('keeps the company document net when a multi-part split would only estimate salon net', () => {
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      costEvents: [document(80, 100, [
        { grossAmount: 40, tags: [{ slug: 'payroll' }], allocations: [{ costCenterId: 'JAG', percent: 100 }] },
        { grossAmount: 60, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] },
      ])],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect(model.selected.net.costsNet).toBe(80)
    expect(model.selected.net.payrollDocumentsIncluded).toBe(true)
    expect(model.byCenter.every((row) => row.net.costsStatus === 'uncertain' && row.net.costsNet === null)).toBe(true)
    expect(employeeCostReadiness(model.selected.net.employerCost)).toEqual({ connected: false, label: expect.stringMatching(/nie jest liczony/i) })
    expect(employeeCostReadiness(model.selected.net.employerCost).label).not.toMatch(/zysk netto/i)
  })

  it('does not treat legacy actual entries as confirmed net', () => {
    const model = build({
      period: { year: 2026, month: 3 }, today: '2026-09-10',
      revenue: revenue(3),
      revenueBases: [basis('JAG', 160, 200, 3), basis('PUL', 250, 300, 3)],
      actualEntries: [{ year: 2026, month: 3, amount: 40, costCenterId: 'PUL', subCategory: { isFixed: true } }],
      closedPeriods: [{ year: 2026, month: 3 }],
    })
    expect(model.selected.costs).toBe(40)
    expect(model.selected.net.costsNet).toBeNull()
    expect(model.selected.net.legacyCostUncertain).toBe(true)
    expect(model.selected.net.chartValue).toBeNull()
  })

  it('leaves future months empty and keeps the current month in progress', () => {
    const rows = [...revenue(8), ...revenue(10)]
    const bases = [8, 10].flatMap((month) => [basis('JAG', 160, 200, month), basis('PUL', 250, 300, month)])
    const model = build({ revenue: rows, revenueBases: bases, closedPeriods: [{ year: 2026, month: 8 }, { year: 2026, month: 10 }] })
    expect(model.yearMonths).toHaveLength(12)
    expect(model.yearMonths[9]).toMatchObject({ futureMonth: true, net: { resultNet: 410, chartValue: null } })
    const current = build({ period: { year: 2026, month: 9 }, revenue: revenue(9).map((row) => ({ ...row, asOfDate: '2026-09-10' })), revenueBases: [basis('JAG', 160, 200, 9), basis('PUL', 250, 300, 9)], closedPeriods: [{ year: 2026, month: 9 }] })
    expect(current.selected.partialMonth).toBe(true)
    expect(current.selected.net.chartValue).toBe(410)
  })

  it('sums the year from months that have a net difference and does not fill gaps with zero', () => {
    const model = build({
      revenue: [...revenue(6), ...revenue(8)],
      revenueBases: [basis('JAG', 160, 200, 6), basis('PUL', 250, 300, 6)],
      costEvents: [document(80, 100, [{ grossAmount: 100, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] }], 6)],
      closedPeriods: [{ year: 2026, month: 6 }],
    })
    expect(model.ytdNet).toMatchObject({ revenue: 410, costs: 80, result: 330, complete: false })
    expect(model.ytdNet.omittedMonths).toContain(8)
    expect(model.ytdNet.omittedMonths).not.toContain(6)
    expect(model.ytdNet.result).not.toBe(0)
  })

  it('adds the payroll employer cost to net costs of the company and the salon', () => {
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      costEvents: [document(80, 100, [{ grossAmount: 100, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] }])],
      employerCosts: [{ month: 8, costCenterId: 'JAG', amount: 150, status: 'APPROVED' }],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect([
      model.selected.net.costsNet,
      model.selected.net.resultNet,
      model.byCenter.find((row) => row.costCenterId === 'JAG')?.net.costsNet,
      employeeCostReadiness(model.selected.net.employerCost),
    ]).toEqual([230, 180, 150, { connected: true, amount: 150, label: expect.stringMatching(/zatwierdzonych list płac/) }])
  })

  it('adds cost contracts to net costs of the company and the salon', () => {
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      contractCosts: [{ month: 8, costCenterId: 'PUL', amount: 70 }],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect([model.selected.net.costsNet, model.byCenter.find((row) => row.costCenterId === 'PUL')?.net.costsNet]).toEqual([70, 70])
  })

  it('labels an estimated employer cost', () => {
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      employerCosts: [{ month: 8, costCenterId: 'PUL', amount: 90, status: 'ESTIMATE' }],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect([model.selected.net.costsNet, employeeCostReadiness(model.selected.net.employerCost).label]).toEqual([90, expect.stringMatching(/szacunek/)])
  })

  it('leaves net costs incomplete when a person in payroll has no employer cost', () => {
    const model = build({
      revenue: revenue(8),
      revenueBases: [basis('JAG', 160, 200), basis('PUL', 250, 300)],
      employerCosts: [{ month: 8, costCenterId: 'PUL', amount: 90, status: 'APPROVED' }],
      employerCostMissingByMonth: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
      employerCostMissingPeople: [{ month: 8, label: 'Test Zarząd — brak podziału JAG/PUL obowiązującego w tym miesiącu' }],
      closedPeriods: [{ year: 2026, month: 8 }],
    })
    expect([model.selected.net.costsNet, model.selected.net.chartValue, employeeCostReadiness(model.selected.net.employerCost).label])
      .toEqual([null, null, expect.stringMatching(/1 os\. \(Test Zarząd — brak podziału JAG\/PUL/)])
  })

  it('does not offer a net basis for negative gross', () => {
    const model = build({ revenue: [{ year: 2026, month: 8, costCenterId: 'PUL', channel: 'ECOMMERCE', amount: -20, asOfDate: '2026-08-31' }] })
    expect(model.selected.net.gaps).toEqual([{ costCenterId: 'PUL', status: 'unsupported', gross: -20 }])
  })
})

describe('CEO net revenue from Subiekt GT', () => {
  const salonChannels = [['JAG', 'SALON', 200, 160], ['JAG', 'MONTAZ', 100, 80], ['PUL', 'SALON', 300, 240], ['PUL', 'MONTAZ', 50, 40]] as const
  const saved = (year: number, month: number): DashboardRevenue[] => salonChannels.map(([costCenterId, channel, gross]) => ({
    year, month, costCenterId, channel, amount: gross, asOfDate: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
  }))
  const read = (year: number, month: number): SubiektRevenueNetCell[] => salonChannels.map(([costCenterId, channel, grossAmount, netAmount]) => ({
    year, month, costCenterId, channel, grossAmount, netAmount,
  }))

  it('should take the net of every month of a full year from Subiekt when the saved gross matches', () => {
    const months = Array.from({ length: 12 }, (_, index) => index + 1)
    const model = build({
      period: { year: 2026, month: 12 }, today: '2027-01-10',
      revenue: months.flatMap((month) => saved(2026, month)),
      subiektCells: months.flatMap((month) => read(2026, month)),
    })
    expect(model.yearMonths.map((month) => month.net.revenueNet)).toEqual(new Array(12).fill(520))
  })

  it('should mark each salon net as coming from Subiekt', () => {
    const model = build({ revenue: saved(2026, 8), subiektCells: read(2026, 8) })
    expect(model.byCenter.map((row) => [row.costCenterId, row.net.revenueNet, row.net.revenueSource])).toEqual([
      ['JAG', 240, 'subiekt'], ['PUL', 280, 'subiekt'], ['GLOBAL', null, null],
    ])
  })

  it('should not apply a December reading of the previous year to January', () => {
    const model = build({
      period: { year: 2026, month: 1 }, today: '2026-02-10',
      revenue: saved(2026, 1),
      subiektCells: read(2025, 12),
    })
    expect(model.selected.net.revenueNet).toBeNull()
  })

  it('should point to the Subiekt reading when the saved gross no longer matches it', () => {
    const cells = read(2026, 8).map((cell) => cell.costCenterId === 'JAG' && cell.channel === 'SALON' ? { ...cell, grossAmount: 210, netAmount: 168 } : cell)
    const model = build({ revenue: saved(2026, 8), subiektCells: cells })
    expect(model.selected.net.gaps).toEqual([{ costCenterId: 'JAG', status: 'missing', gross: 300, subiektGross: 310 }])
  })

  it('should keep a month without saved revenue empty even when Subiekt has a reading', () => {
    const model = build({ subiektCells: read(2026, 8) })
    expect([model.selected.revenue, model.selected.net.revenueNet, model.selected.net.gaps]).toEqual([null, null, []])
  })

  it('should draw the net difference once Subiekt net and confirmed costs are both known', () => {
    const model = build({
      revenue: saved(2026, 8), subiektCells: read(2026, 8),
      costEvents: [document(80, 100, [{ grossAmount: 100, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] }])],
    })
    expect(model.selected.net.chartValue).toBe(440)
  })
})
