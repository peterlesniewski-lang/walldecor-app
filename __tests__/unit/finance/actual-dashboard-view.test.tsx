import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DashboardView } from '@/components/shared/dashboard-view'
import { buildActualDashboard, type DashboardRevenue } from '@/lib/finance/actual-dashboard'
import { NO_SUPPLIER_LIABILITIES } from '@/lib/finance/supplier-liabilities'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))

function fixture(rows: DashboardRevenue[] = [], extra: Partial<Parameters<typeof buildActualDashboard>[0]> = {}) {
  return {
    model: buildActualDashboard({ period: { year: 2026, month: 8 }, today: '2026-09-10', revenue: rows, previousRevenue: [], actualEntries: [], costEvents: [], previousActualEntries: [], previousCostEvents: [], waitingInvoices: [{ currency: 'EUR', grossAmount: 50 }], ...extra }),
    userName: 'Piotr', cashAccounts: [], receivables: [], supplierLiabilities: NO_SUPPLIER_LIABILITIES,
    thresholds: { cashThresholdVeryGood: 300000, cashThresholdGood: 200000, cashThresholdBad: 100000 },
    eurRate: null, eurRateDate: null, isAdmin: true, budgetAlerts: [], paymentAlerts: [],
  }
}

describe('actual dashboard view', () => {
  it('shows missing channel data and no invented profit or plan', () => {
    render(<DashboardView {...fixture()} />)
    const result = within(screen.getByRole('region', { name: 'Wynik wybranego miesiąca' }))
    expect(result.getByText('Brak danych przychodowych')).toBeTruthy()
    expect(screen.queryByText(/Zysk netto|Plan przych|Realizacja planu/)).toBeNull()
    expect(screen.getByText('Jagiellońska · Sprzedaż towaru')).toBeTruthy()
    expect(screen.getAllByText('Brak wpisu')).toHaveLength(4)
    expect(screen.getByText('50,00 EUR · bez przeliczenia')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Bieżące środki firmy' })).toBeTruthy()
    expect(screen.getByText(/nie jest wynikiem wybranego miesiąca/)).toBeTruthy()
  })

  it('renders a recorded negative amount and marks unknown freshness at channel level', () => {
    render(<DashboardView {...fixture([{ year: 2026, month: 8, costCenterId: 'PUL', channel: 'ECOMMERCE', amount: -123.45, asOfDate: null }])} />)
    const channel = screen.getByText('Puławska · Ecommerce').closest('li')!
    expect(within(channel).getByText('Data aktualności nieznana')).toBeTruthy()
    expect(within(channel).getByText('-123,45 zł')).toBeTruthy()
    expect(screen.getByText('GLOBAL · koszty wspólne')).toBeTruthy()
  })

  it('does not advertise a full month or a green result before company costs are confirmed', () => {
    const props = fixture()
    props.model = buildActualDashboard({ period: { year: 2026, month: 8 }, today: '2026-09-10',
      revenue: [['JAG', 'SALON'], ['JAG', 'MONTAZ'], ['PUL', 'SALON'], ['PUL', 'MONTAZ'], ['PUL', 'ECOMMERCE']].map(([costCenterId, channel]) => ({ year: 2026, month: 8, costCenterId, channel, amount: 100, asOfDate: '2026-08-31' })),
      previousRevenue: [], actualEntries: [], costEvents: [{ status: 'APPROVED', eventDate: new Date('2026-08-15T00:00:00Z'), parts: [{ grossAmount: 1, tags: [], allocations: [{ costCenterId: 'PUL', percent: 100 }] }] }], previousActualEntries: [], previousCostEvents: [],
      closedPeriods: [{ year: 2026, month: 8 }], waitingInvoices: [{ currency: 'PLN', grossAmount: 100000 }],
    })
    render(<DashboardView {...props} />)
    const result = within(screen.getByRole('region', { name: 'Wynik wybranego miesiąca' }))
    expect(result.queryByText('Dane za pełny miesiąc')).toBeNull()
    expect(result.getByText(/Koszty niepotwierdzone: dokumenty oczekujące na decyzję — 1/)).toBeTruthy()
    expect(result.getByText('499,00 zł').className).not.toContain('positive')
  })

  it('labels explicit zero-cost confirmation without a contradictory missing-cost warning', () => {
    const props = fixture()
    props.model = buildActualDashboard({ period: { year: 2026, month: 8 }, today: '2026-09-10', revenue: [], previousRevenue: [], actualEntries: [], costEvents: [], previousActualEntries: [], previousCostEvents: [], waitingInvoices: [], closedPeriods: [{ year: 2026, month: 8 }] })
    render(<DashboardView {...props} />)
    expect(screen.getByText(/Koszty potwierdzone: okres zamknięty/)).toBeTruthy()
    expect(screen.queryByText(/Brak zapisanych kosztów dla tego miesiąca/)).toBeNull()
  })

  it('selects a month from the year chart and posts an entered net that is not gross divided by 1.23', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) })
    vi.stubGlobal('fetch', fetchMock)
    const props = fixture([{ year: 2026, month: 8, costCenterId: 'JAG', channel: 'SALON', amount: 123, asOfDate: '2026-08-31' }])
    render(<DashboardView {...props} />)
    expect(screen.getByRole('region', { name: 'Wykres stycznia do grudnia' }).querySelectorAll('button')).toHaveLength(12)
    expect(screen.getByRole('button', { name: /Sierpień 2026/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByText('Brak pełnego netto').length).toBeGreaterThan(0)
    expect(screen.queryByText('100,00 zł')).toBeNull()
    expect(screen.getByText(/Koszt pracodawcy z płac nie jest liczony/)).toBeTruthy()
    expect(screen.queryByText(/Zysk netto/)).toBeNull()
    await user.click(screen.getByRole('button', { name: /Lipiec 2026/ }))
    expect(push).toHaveBeenCalledWith('/dashboard?year=2026&month=7')
    await user.type(screen.getByLabelText('Sprzedaż netto — Jagiellońska'), '80')
    await user.click(screen.getByRole('button', { name: 'Zapisz sprzedaż netto' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/finance/break-even/settings', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ action: 'revenue.save', year: 2026, month: 8, costCenterId: 'JAG', netAmount: 80 }),
    }))
    vi.unstubAllGlobals()
  })

  it('applies the selected year and month to the shared route', async () => {
    const user = userEvent.setup()
    render(<DashboardView {...fixture()} />)
    await user.selectOptions(screen.getByLabelText('Miesiąc'), '7')
    await user.clear(screen.getByLabelText('Rok'))
    await user.type(screen.getByLabelText('Rok'), '2025')
    await user.click(screen.getByRole('button', { name: 'Pokaż okres' }))
    expect(push).toHaveBeenCalledWith('/dashboard?year=2025&month=7')
  })

  it('closes a finished month from the dashboard and says that pending documents still block confirmation', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ period: {} }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<DashboardView {...fixture([], { pendingCostPeriods: [{ year: 2026, month: 8, count: 9 }] })} />)
    expect(screen.getByText('Koszty będą potwierdzone po rozstrzygnięciu oczekujących dokumentów (9).')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Zamknij okres: sierpień 2026' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/finance/period-closes', expect.objectContaining({ method: 'POST', body: JSON.stringify({ year: 2026, month: 8 }) }))
    vi.unstubAllGlobals()
  })

  it('reopens a closed month', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ reopened: {} }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<DashboardView {...fixture([], { closedPeriods: [{ year: 2026, month: 8 }] })} />)
    await user.click(screen.getByRole('button', { name: 'Otwórz ponownie: sierpień 2026' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/finance/period-closes', expect.objectContaining({ method: 'DELETE' }))
    vi.unstubAllGlobals()
  })

  it('does not offer closing the month in progress', () => {
    const props = fixture()
    render(<DashboardView {...{ ...props, model: buildActualDashboard({ period: { year: 2026, month: 9 }, today: '2026-09-10', revenue: [], previousRevenue: [], actualEntries: [], costEvents: [], previousActualEntries: [], previousCostEvents: [], waitingInvoices: [] }) }} />)
    expect(screen.queryByRole('button', { name: /Zamknij okres/ })).toBeNull()
  })

  it('shows the close error returned by the server', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: 'Zamknąć można tylko zakończony miesiąc.' }) }))
    render(<DashboardView {...fixture()} />)
    await user.click(screen.getByRole('button', { name: 'Zamknij okres: sierpień 2026' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Zamknąć można tylko zakończony miesiąc.')
    vi.unstubAllGlobals()
  })

  it('points to the Subiekt reading when the saved gross differs from it', () => {
    render(<DashboardView {...fixture(
      [{ year: 2026, month: 8, costCenterId: 'JAG', channel: 'SALON', amount: 123, asOfDate: '2026-08-31' }],
      { subiektCells: [{ year: 2026, month: 8, costCenterId: 'JAG', channel: 'SALON', grossAmount: 150, netAmount: 122 }] },
    )} />)
    expect(screen.getByText(/Subiekt GT pokazuje brutto 150,00 zł, zapisane przychody 123,00 zł/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Zastosuj odczyt z Subiekta' }).getAttribute('href')).toBe('/finance/revenue?year=2026&costCenterId=JAG')
  })
})
