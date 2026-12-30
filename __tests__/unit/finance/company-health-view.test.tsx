import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CompanyHealthView } from '@/components/shared/company-health-view'
import { buildCompanyHealth } from '@/lib/finance/company-health'
import { buildPeriodHealth } from '@/lib/finance/health-periods'

const health = buildCompanyHealth({
  year: 2026,
  currentMonth: 7,
  revenue: [{ costCenterId: 'JAG', month: 7, amount: 100_000 }],
  expenses: [{ costCenterId: 'JAG', month: 7, amount: 80_000 }],
})

describe('CompanyHealthView finance summaries', () => {
  it('shows admin-only KSeF and unpaid summaries beside warning amount', () => {
    render(
      <CompanyHealthView
        health={health}
        cashByCurrency={[{ currency: 'PLN', amount: 123_000 }]}
        ksefInboxCount={4}
        unpaidInvoiceAmount={1250}
        unpaidInvoiceSummary={{ plnAmount: 1250, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }] }}
        unpaidInvoiceCount={3}
        uncertainPaymentCount={2}
        unclassifiedWarningAmount={350}
        unclassifiedWarningSummary={{ plnAmount: 350, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'GBP', amount: 10, count: 1 }] }}
      />
    )

    expect(screen.getByRole('link', { name: /KSeF Inbox/ })).toBeTruthy()
    expect(screen.getByText('KSeF do obsługi')).toBeTruthy()
    expect(screen.getAllByText('4').length).toBeGreaterThan(0)
    expect(screen.getByText('Niezapłacone dokumenty')).toBeTruthy()
    expect(screen.getByText('1250 PLN')).toBeTruthy()
    expect(screen.getByText('20 EUR · 1 dokument')).toBeTruthy()
    expect(screen.getByText(/Do wyjaśnienia: 2 dokumenty z płatnością „częściowo zapłacona” albo „nieustalona” — liczone pełną kwotą\./)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Pokaż' }).getAttribute('href')).toBe('/finance/ksef?paymentStatus=UNCERTAIN')
    expect(screen.getByText('Kasa')).toBeTruthy()
    expect(screen.getByText('123 000 PLN')).toBeTruthy()
    expect(screen.getByText('Koszty oczekujące')).toBeTruthy()
    expect(screen.getByText('350 PLN')).toBeTruthy()
    expect(screen.getByText('10 GBP · 1 dokument')).toBeTruthy()
  })

  it('shows period totals instead of the month when a longer period is selected', () => {
    const periodHealth = buildPeriodHealth({
      period: '3m', endMonth: 7, health,
      previous: buildCompanyHealth({ year: 2025, currentMonth: 12, revenue: [], expenses: [] }),
    })

    render(<CompanyHealthView health={health} periodHealth={periodHealth} cashByCurrency={[]} />)

    expect(screen.getByText('Maj – lipiec 2026')).toBeTruthy()
    expect(screen.getByText('Przychody okresu')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'JAG: pokrycie kosztów' }).getAttribute('aria-valuetext')).toBe('125% progu')
  })
})
