import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { SupplierListView, type SupplierRow } from '@/components/shared/supplier-list-view'
import { SupplierCardView, type SupplierCardDocument, type SupplierCardProps } from '@/components/shared/supplier-card-view'

const money = (count: number, plnAmount: number, unconverted: Array<{ currency: string; amount: number; count: number }> = []) => ({
  count, plnAmount, unconvertedCount: unconverted.reduce((sum, row) => sum + row.count, 0), unconvertedByCurrency: unconverted,
})

function supplier(overrides: Partial<SupplierRow> = {}): SupplierRow {
  return {
    key: 'nip-5265877635', name: 'Mardom Decor Sp. z o.o.', taxId: '5265877635', inboxSearch: '5265877635', documentCount: 4,
    owed: money(2, 1250.5), overdue: money(1, 250.5), uncertainCount: 0,
    lastIssueDate: '2026-12-20T12:00:00.000Z', lastPaidAt: '2026-12-29T12:00:00.000Z', ...overrides,
  }
}
const orac = supplier({ key: 'nip-0412345678', name: 'Orac NV', taxId: 'BE0412345678', inboxSearch: '0412345678', documentCount: 2, owed: money(1, 0, [{ currency: 'EUR', amount: 500, count: 1 }]), overdue: money(0, 0), lastPaidAt: null })
const settled = supplier({ key: 'nip-2222222222', name: 'Arte', taxId: '2222222222', owed: money(0, 0), overdue: money(0, 0) })
const row = (name: string) => screen.getByRole('link', { name }).closest('tr')!

describe('SupplierListView', () => {
  it('should link each supplier to its card', () => {
    render(<SupplierListView suppliers={[supplier(), orac]} />)
    expect(screen.getByRole('link', { name: 'Mardom Decor Sp. z o.o.' }).getAttribute('href')).toBe('/finance/suppliers/nip-5265877635')
  })

  it('should show what is owed and overdue for a supplier', () => {
    render(<SupplierListView suppliers={[supplier()]} />)
    expect(within(row('Mardom Decor Sp. z o.o.')).getByText(/^1\s?250,50 PLN$/)).toBeTruthy()
    expect(within(row('Mardom Decor Sp. z o.o.')).getByText('250,50 PLN')).toBeTruthy()
    expect(within(row('Mardom Decor Sp. z o.o.')).getByText('29.12.2026')).toBeTruthy()
  })

  it('should show a foreign amount without a conversion separately', () => {
    render(<SupplierListView suppliers={[orac]} />)
    expect(within(row('Orac NV')).getByText(/500,00 EUR/)).toBeTruthy()
    expect(within(row('Orac NV')).getByText('BE0412345678')).toBeTruthy()
  })

  it('should show dashes for a supplier owed nothing and never paid', () => {
    render(<SupplierListView suppliers={[supplier({ owed: money(0, 0), overdue: money(0, 0), lastPaidAt: null })]} />)
    expect(within(row('Mardom Decor Sp. z o.o.')).getAllByText('—')).toHaveLength(3)
  })

  it('should total what is owed across suppliers', () => {
    render(<SupplierListView suppliers={[supplier(), supplier({ key: 'nip-1', name: 'Drugi', owed: money(1, 100), overdue: money(0, 0) }), settled]} />)
    const tile = screen.getByText('Do zapłaty', { selector: 'p.data-label' }).parentElement!
    expect(within(tile).getByText(/^1\s?350,50 PLN$/)).toBeTruthy()
    expect(screen.getByText('Dostawcy z saldem').parentElement!.textContent).toContain('2 z 3')
  })

  it('should find a supplier by part of its name', async () => {
    const user = userEvent.setup()
    render(<SupplierListView suppliers={[supplier(), orac]} />)
    await user.type(screen.getByLabelText('Szukaj dostawcy'), 'orac')
    expect(screen.queryByRole('link', { name: 'Mardom Decor Sp. z o.o.' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Orac NV' })).toBeTruthy()
  })

  it('should find a supplier by tax id however it is typed', async () => {
    const user = userEvent.setup()
    render(<SupplierListView suppliers={[supplier(), orac]} />)
    await user.type(screen.getByLabelText('Szukaj dostawcy'), '526-587')
    expect(screen.getByRole('link', { name: 'Mardom Decor Sp. z o.o.' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Orac NV' })).toBeNull()
  })

  it('should hide settled suppliers when only balances are wanted', async () => {
    const user = userEvent.setup()
    render(<SupplierListView suppliers={[supplier(), settled]} />)
    await user.click(screen.getByLabelText('Tylko z saldem do zapłaty'))
    expect(screen.queryByRole('link', { name: 'Arte' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Mardom Decor Sp. z o.o.' })).toBeTruthy()
  })

  it('should say so when nothing matches the search', async () => {
    const user = userEvent.setup()
    render(<SupplierListView suppliers={[supplier()]} />)
    await user.type(screen.getByLabelText('Szukaj dostawcy'), 'nie ma takiego')
    expect(screen.getByText('Żaden dostawca nie pasuje do wyszukiwania.')).toBeTruthy()
  })

  it('should say so when the inbox is empty', () => {
    render(<SupplierListView suppliers={[]} />)
    expect(screen.getByText('W skrzynce KSeF nie ma jeszcze dokumentów.')).toBeTruthy()
  })
})

function document(overrides: Partial<SupplierCardDocument> = {}): SupplierCardDocument {
  return {
    id: 'doc-1', invoiceNumber: 'FV/2026/12/101', ksefNumber: '5265877635-20261201-0200A1B2C3D4-7F',
    issueDate: '2026-12-01T12:00:00.000Z', dueDate: '2027-01-15T12:00:00.000Z', paidAt: null,
    currency: 'PLN', grossAmount: 1000, plnAmount: 1000, state: 'OPEN', uncertainPayment: false, correction: false, ...overrides,
  }
}

function card(overrides: Partial<SupplierCardProps> = {}): SupplierCardProps {
  const open = [document(), document({ id: 'doc-2', invoiceNumber: 'FV/2026/11/77', ksefNumber: null, dueDate: '2026-12-10T12:00:00.000Z', state: 'OVERDUE', grossAmount: 250.5, plnAmount: 250.5 })]
  const paid = document({ id: 'doc-3', invoiceNumber: 'FV/2026/10/12', state: 'PAID', paidAt: '2026-12-29T12:00:00.000Z', grossAmount: 1567.13, plnAmount: 1567.13 })
  return {
    name: 'Mardom Decor Sp. z o.o.', taxId: '5265877635', inboxSearch: '5265877635', documentCount: 3,
    owed: money(2, 1250.5), overdue: money(1, 250.5), uncertainCount: 0, paidThisYear: money(1, 1567.13), year: '2026',
    open,
    payments: [{ invoiceId: 'doc-3', invoiceNumber: 'FV/2026/10/12', paidAt: '2026-12-29T12:00:00.000Z', currency: 'PLN', amount: 1567.13, accountName: 'Nest Bank' }],
    documents: [...open, paid],
    ...overrides,
  }
}
const section = (name: string) => within(screen.getByRole('region', { name }))

describe('SupplierCardView', () => {
  it('should show the supplier, the tax id and the three totals', () => {
    render(<SupplierCardView {...card()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Mardom Decor Sp. z o.o.' })).toBeTruthy()
    expect(screen.getByText(/NIP 5265877635 · 3 dokumenty/)).toBeTruthy()
    expect(screen.getByText('Zapłacono w 2026').parentElement!.textContent).toMatch(/1\s?567,13 PLN/)
    expect(screen.getByText('W tym po terminie').parentElement!.textContent).toContain('250,50 PLN')
  })

  it('should open the inbox on this supplier\'s unpaid documents', () => {
    render(<SupplierCardView {...card()} />)
    expect(screen.getByRole('link', { name: /Zapłać w skrzynce KSeF/ }).getAttribute('href')).toBe('/finance/ksef?paymentStatus=OUTSTANDING&search=5265877635')
    expect(screen.getByRole('link', { name: /Dokumenty w skrzynce/ }).getAttribute('href')).toBe('/finance/ksef?search=5265877635')
  })

  it('should not offer paying when nothing is owed', () => {
    render(<SupplierCardView {...card({ owed: money(0, 0), overdue: money(0, 0), open: [] })} />)
    expect(screen.queryByRole('link', { name: /Zapłać w skrzynce KSeF/ })).toBeNull()
    expect(section('Dokumenty do zapłaty').getByText('Wszystko zapłacone.')).toBeTruthy()
  })

  it('should list owed documents with due dates and mark the overdue one', () => {
    render(<SupplierCardView {...card()} />)
    const owed = section('Dokumenty do zapłaty')
    expect(owed.getByText('15.01.2027')).toBeTruthy()
    const overdueRow = within(owed.getByText('FV/2026/11/77').closest('tr')!)
    expect(overdueRow.getByText('10.12.2026').className).toContain('text-red-700')
    expect(owed.getByText('Po terminie')).toBeTruthy()
    expect(owed.getByText('KSeF: 5265877635-20261201-0200A1B2C3D4-7F')).toBeTruthy()
  })

  it('should show the payment history with the account', () => {
    render(<SupplierCardView {...card()} />)
    const history = section('Historia płatności')
    expect(history.getByText('29.12.2026')).toBeTruthy()
    expect(history.getByText('Nest Bank')).toBeTruthy()
    expect(history.getByText(/^1\s?567,13 PLN$/)).toBeTruthy()
  })

  it('should say when a payment has no date or no recorded account', () => {
    render(<SupplierCardView {...card({ payments: [{ invoiceId: 'doc-9', invoiceNumber: 'KOR/1', paidAt: null, currency: 'PLN', amount: -80, accountName: null }] })} />)
    const history = section('Historia płatności')
    expect(history.getByText('data nieznana')).toBeTruthy()
    expect(history.getByText('nie zapisano')).toBeTruthy()
    expect(history.getByText('-80,00 PLN')).toBeTruthy()
  })

  it('should say when nothing was paid yet', () => {
    render(<SupplierCardView {...card({ payments: [] })} />)
    expect(section('Historia płatności').getByText('Brak zapłaconych dokumentów.')).toBeTruthy()
  })

  it('should grey out ignored documents and mark corrections in the full list', () => {
    render(<SupplierCardView {...card({ documents: [
      document({ id: 'a', invoiceNumber: 'IGN/1', state: 'IGNORED' }),
      document({ id: 'b', invoiceNumber: 'KOR/2', correction: true, grossAmount: -150, plnAmount: -150, state: 'OPEN' }),
    ] })} />)
    const all = section('Wszystkie dokumenty')
    expect(all.getByText('IGN/1').closest('tr')!.className).toContain('opacity-60')
    expect(all.getByText('Ignorowana')).toBeTruthy()
    expect(all.getByText('korekta')).toBeTruthy()
    expect(all.getByText('-150,00 PLN')).toBeTruthy()
  })

  it('should show a foreign document with its PLN amount or the lack of one', () => {
    render(<SupplierCardView {...card({ documents: [
      document({ id: 'a', invoiceNumber: 'EUR/1', currency: 'EUR', grossAmount: 100, plnAmount: 430 }),
      document({ id: 'b', invoiceNumber: 'EUR/2', currency: 'EUR', grossAmount: 500, plnAmount: null }),
    ] })} />)
    const all = section('Wszystkie dokumenty')
    expect(all.getByText('430,00 PLN')).toBeTruthy()
    expect(all.getByText('bez przeliczenia na PLN')).toBeTruthy()
  })

  it('should disclose documents counted in full although partly paid', () => {
    render(<SupplierCardView {...card({ uncertainCount: 2, open: [document({ uncertainPayment: true })] })} />)
    expect(screen.getByText(/W tym 2 dokumenty „częściowo zapłacone” lub „nieustalone”, liczone pełną kwotą\./)).toBeTruthy()
    expect(section('Dokumenty do zapłaty').getByText('Do zapłaty · do wyjaśnienia')).toBeTruthy()
  })

  it('should say when the supplier has no tax id', () => {
    render(<SupplierCardView {...card({ taxId: null })} />)
    expect(screen.getByText(/brak NIP · 3 dokumenty/)).toBeTruthy()
  })
})
