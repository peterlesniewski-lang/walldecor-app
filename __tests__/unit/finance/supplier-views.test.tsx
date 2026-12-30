import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SupplierListView, type SupplierRow } from '@/components/shared/supplier-list-view'
import { SupplierCardView, type SupplierCardDocument, type SupplierCardPayment, type SupplierCardProps } from '@/components/shared/supplier-card-view'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
afterEach(() => { vi.restoreAllMocks(); refresh.mockClear() })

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
  const base: SupplierCardDocument = {
    id: 'doc-1', invoiceNumber: 'FV/2026/12/101', ksefNumber: '5265877635-20261201-0200A1B2C3D4-7F',
    issueDate: '2026-12-01T12:00:00.000Z', dueDate: '2027-01-15T12:00:00.000Z', paidAt: null,
    currency: 'PLN', grossAmount: 1000, plnAmount: 1000, settledAmount: 0, openAmount: 0, state: 'OPEN', uncertainPayment: false, correction: false, fromFile: false, ...overrides,
  }
  // What is open follows from the amounts unless a test states it.
  const open = base.state === 'OPEN' || base.state === 'OVERDUE' ? Math.round((base.grossAmount - base.settledAmount) * 100) / 100 : 0
  return { ...base, openAmount: overrides.openAmount ?? open }
}

function payment(overrides: Partial<SupplierCardPayment> = {}): SupplierCardPayment {
  return {
    settlementId: 'set-1', kind: 'PAYMENT', invoiceId: 'doc-3', invoiceNumber: 'FV/2026/10/12', creditInvoiceNumber: null,
    paidAt: '2026-12-29T12:00:00.000Z', dueDate: '2026-12-31T12:00:00.000Z', canChange: true,
    currency: 'PLN', amount: 1567.13, accountName: 'Nest Bank', accountAmount: null, ...overrides,
  }
}

function card(overrides: Partial<SupplierCardProps> = {}): SupplierCardProps {
  const open = [document(), document({ id: 'doc-2', invoiceNumber: 'FV/2026/11/77', ksefNumber: null, dueDate: '2026-12-10T12:00:00.000Z', state: 'OVERDUE', grossAmount: 250.5, plnAmount: 250.5 })]
  const paid = document({ id: 'doc-3', invoiceNumber: 'FV/2026/10/12', state: 'PAID', paidAt: '2026-12-29T12:00:00.000Z', grossAmount: 1567.13, plnAmount: 1567.13 })
  return {
    name: 'Mardom Decor Sp. z o.o.', taxId: '5265877635', inboxSearch: '5265877635', documentCount: 3,
    owed: money(2, 1250.5), overdue: money(1, 250.5), uncertainCount: 0, paidThisYear: money(1, 1567.13), year: '2026',
    open,
    payments: [payment()],
    documents: [...open, paid],
    accounts: [{ id: 'nest', name: 'Nest Bank', currency: 'PLN', type: 'bank', balance: 50000 }, { id: 'mbank', name: 'mBank', currency: 'PLN', type: 'bank', balance: 12000 }],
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
    const history = section('Historia rozliczeń')
    expect(history.getByText('29.12.2026')).toBeTruthy()
    expect(history.getByText('Nest Bank')).toBeTruthy()
    expect(history.getByText(/^1\s?567,13 PLN$/)).toBeTruthy()
  })

  it('should say when a payment has no date or no recorded account', () => {
    render(<SupplierCardView {...card({ payments: [payment({ settlementId: null, kind: 'LEGACY', invoiceId: 'doc-9', invoiceNumber: 'KOR/1', paidAt: null, amount: -80, accountName: null })] })} />)
    const history = section('Historia rozliczeń')
    expect(history.getByText('data nieznana')).toBeTruthy()
    expect(history.getByText('nie zapisano')).toBeTruthy()
    expect(history.getByText('-80,00 PLN')).toBeTruthy()
  })

  it('should say when nothing was paid yet', () => {
    render(<SupplierCardView {...card({ payments: [] })} />)
    expect(section('Historia rozliczeń').getByText('Brak rozliczeń.')).toBeTruthy()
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

describe('paying from the supplier card', () => {
  const bar = () => within(screen.getByRole('region', { name: 'Zaznaczone faktury' }))
  const title = () => (screen.getByLabelText('Tytuł przelewu') as HTMLInputElement).value

  it('should build the transfer title and amount from the ticked invoices', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2026/12/101'))
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2026/11/77'))

    expect(bar().getByText(/Zaznaczono: 2/)).toBeTruthy()
    expect(title()).toBe('5265877635-20261201-0200A1B2C3D4-7F, FV/2026/11/77')
    expect(bar().getByRole('button', { name: 'Kopiuj sumę brutto' }).textContent).toMatch(/1\s?250,50/)
  })

  it('should tick every overdue invoice with one button', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByRole('button', { name: 'Zaznacz zaległe (1)' }))

    expect((screen.getByLabelText('Zaznacz fakturę FV/2026/11/77') as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('Zaznacz fakturę FV/2026/12/101') as HTMLInputElement).checked).toBe(false)
    expect(title()).toBe('FV/2026/11/77')
  })

  it('should not offer the overdue shortcut when nothing is overdue', () => {
    render(<SupplierCardView {...card({ open: [document()] })} />)
    expect(screen.queryByRole('button', { name: /Zaznacz zaległe/ })).toBeNull()
  })

  it('should tick and clear all invoices from the header box', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByLabelText('Zaznacz wszystkie dokumenty do zapłaty'))
    expect(bar().getByText(/Zaznaczono: 2/)).toBeTruthy()
    await user.click(screen.getByLabelText('Zaznacz wszystkie dokumenty do zapłaty'))
    expect(bar().getByText(/Zaznaczono: 0/)).toBeTruthy()
  })

  it('should leave a document added from a file out of the selection', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card({ open: [document(), document({ id: 'file', invoiceNumber: 'PDF/1', ksefNumber: null, fromFile: true })] })} />)
    expect((screen.getByLabelText('Zaznacz fakturę PDF/1') as HTMLInputElement).disabled).toBe(true)
    await user.click(screen.getByLabelText('Zaznacz wszystkie dokumenty do zapłaty'))
    expect(bar().getByText(/Zaznaczono: 1/)).toBeTruthy()
  })

  it('should mark the ticked invoices as paid from the default account and reload the card', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      results: [{ id: 'doc-1', outcome: 'paid' }], paidAt: '2026-12-30T11:00:00.000Z',
      balance: { accountId: 'nest', accountName: 'Nest Bank', currency: 'PLN', amount: 1000, newBalance: 49000, skipped: { PARTIAL: 0, CURRENCY: 0 } },
    })))
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2026/12/101'))
    await user.click(bar().getByRole('button', { name: /Oznacz jako zapłacone/ }))

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/finance/ksef/invoices/bulk-payment')
    expect(JSON.parse(String(init?.body))).toMatchObject({ invoiceIds: ['doc-1'], accountId: 'nest' })
    expect(await screen.findByText(/Oznaczono jako zapłacone: 1\. Błędy: 0\. Z konta Nest Bank zeszło 1000,00 PLN, saldo: 49\s?000,00 PLN\./)).toBeTruthy()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('should pay without touching a balance when no account is chosen', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ results: [{ id: 'doc-1', outcome: 'paid' }], paidAt: '2026-12-30T11:00:00.000Z', balance: null })))
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2026/12/101'))
    await user.selectOptions(screen.getByLabelText('Konto, z którego idą płatności'), '')
    await user.click(bar().getByRole('button', { name: /Oznacz jako zapłacone/ }))

    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).not.toHaveProperty('accountId')
  })

  it('should keep a failed invoice ticked and say why it failed', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      results: [{ id: 'doc-1', outcome: 'paid' }, { id: 'doc-2', outcome: 'failed', error: 'Faktura zmieniła się w trakcie operacji. Odśwież listę.' }],
      paidAt: '2026-12-30T11:00:00.000Z', balance: null,
    })))
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByLabelText('Zaznacz wszystkie dokumenty do zapłaty'))
    await user.click(bar().getByRole('button', { name: /Oznacz jako zapłacone/ }))

    expect(await screen.findByText(/Błędy: 1\. FV\/2026\/11\/77: Faktura zmieniła się w trakcie operacji/)).toBeTruthy()
    expect((screen.getByLabelText('Zaznacz fakturę FV/2026/11/77') as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('Zaznacz fakturę FV/2026/12/101') as HTMLInputElement).checked).toBe(false)
  })

  it('should show a rejected request and not reload the card', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Z tego konta nie można opłacać faktur.' }), { status: 409 }))
    render(<SupplierCardView {...card()} />)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2026/12/101'))
    await user.click(bar().getByRole('button', { name: /Oznacz jako zapłacone/ }))

    expect((await screen.findByRole('alert')).textContent).toContain('Z tego konta nie można opłacać faktur.')
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('settling documents on the supplier card', () => {
  const invoiceDoc = document({ id: 'big', invoiceNumber: 'FV/BIG', ksefNumber: null, grossAmount: 1000, plnAmount: 1000 })
  const partlyPaid = document({ id: 'part', invoiceNumber: 'FV/PART', ksefNumber: null, grossAmount: 1000, plnAmount: 1000, settledAmount: 400 })
  const credit = document({ id: 'kor', invoiceNumber: 'KOR/1', ksefNumber: null, grossAmount: -150, plnAmount: -150, correction: true })
  const created = (body: Record<string, unknown> = {}) => new Response(JSON.stringify({ settlement: { id: 'new' }, balanceChange: null, balanceSkipped: null, ...body }), { status: 201 })
  const panel = (number: string) => within(screen.getByRole('group', { name: `Rozliczenie dokumentu ${number}` }))
  const sent = (fetchMock: { mock: { calls: unknown[][] } }) => ({ url: fetchMock.mock.calls[0][0], body: JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body)) })

  it('should show what is left and what was settled on a partly paid invoice', () => {
    render(<SupplierCardView {...card({ open: [partlyPaid] })} />)
    const row = within(screen.getByLabelText('Zaznacz fakturę FV/PART').closest('tr')!)
    expect(row.getByText('600,00 PLN')).toBeTruthy()
    expect(row.getByText('rozliczono 400,00 PLN')).toBeTruthy()
  })

  it('should propose the whole open amount and record a smaller part', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created({ balanceChange: { accountName: 'Nest Bank', amount: 250, newBalance: 49750, currency: 'PLN' } }))
    render(<SupplierCardView {...card({ open: [invoiceDoc] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    const amount = panel('FV/BIG').getByLabelText('Kwota płatności za FV/BIG') as HTMLInputElement
    expect(amount.value).toBe('1000,00')
    await user.clear(amount)
    await user.type(amount, '250')
    await user.click(panel('FV/BIG').getByRole('button', { name: 'Zapisz płatność' }))

    expect(sent(fetchMock).url).toBe('/api/finance/ksef/invoices/big/settlements')
    expect(sent(fetchMock).body).toMatchObject({ kind: 'PAYMENT', amount: 250, accountId: 'nest' })
    expect(await screen.findByText(/Zapisano płatność 250,00 PLN za FV\/BIG\. Z konta Nest Bank zeszło 250,00 PLN, saldo: 49\s?750,00 PLN\./)).toBeTruthy()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('should accept an amount typed with a comma and thousands spaces', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created())
    render(<SupplierCardView {...card({ open: [document({ id: 'huge', invoiceNumber: 'FV/HUGE', ksefNumber: null, grossAmount: 5000, plnAmount: 5000 })] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/HUGE' }))
    const amount = panel('FV/HUGE').getByLabelText('Kwota płatności za FV/HUGE')
    await user.clear(amount)
    await user.type(amount, '1 250,50')
    await user.click(panel('FV/HUGE').getByRole('button', { name: 'Zapisz płatność' }))
    expect(sent(fetchMock).body.amount).toBe(1250.5)
  })

  it.each(['0', '1000,01', 'abc', '-5', ''])('should not save the amount "%s"', async (text) => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created())
    render(<SupplierCardView {...card({ open: [invoiceDoc] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    const amount = panel('FV/BIG').getByLabelText('Kwota płatności za FV/BIG')
    await user.clear(amount)
    if (text) await user.type(amount, text)

    expect((panel('FV/BIG').getByRole('button', { name: 'Zapisz płatność' }) as HTMLButtonElement).disabled).toBe(true)
    expect(panel('FV/BIG').getByText(/Podaj kwotę większą od zera i nie większą niż 1000,00 PLN\./)).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('should record a payment that changes no balance when no account is chosen', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created())
    render(<SupplierCardView {...card({ open: [invoiceDoc] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    await user.selectOptions(panel('FV/BIG').getByLabelText('Konto dla FV/BIG'), '')
    await user.click(panel('FV/BIG').getByRole('button', { name: 'Zapisz płatność' }))
    expect(sent(fetchMock).body).not.toHaveProperty('accountId')
  })

  it('should apply a correction against the invoice, proposing the smaller of the two amounts', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created())
    render(<SupplierCardView {...card({ open: [invoiceDoc, credit] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    expect((panel('FV/BIG').getByLabelText('Kwota rozliczenia korektą dla FV/BIG') as HTMLInputElement).value).toBe('150,00')
    await user.click(panel('FV/BIG').getByRole('button', { name: 'Rozlicz korektą' }))

    expect(sent(fetchMock).url).toBe('/api/finance/ksef/invoices/big/settlements')
    expect(sent(fetchMock).body).toMatchObject({ kind: 'OFFSET', creditInvoiceId: 'kor', amount: 150 })
    expect(await screen.findByText('Rozliczono 150,00 PLN z korekty KOR/1 na poczet FV/BIG.')).toBeTruthy()
  })

  it('should apply a correction from its own row against a chosen invoice', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created())
    render(<SupplierCardView {...card({ open: [document({ id: 'small', invoiceNumber: 'FV/SMALL', ksefNumber: null, grossAmount: 100, plnAmount: 100 }), invoiceDoc, credit] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz KOR/1' }))
    await user.selectOptions(panel('KOR/1').getByLabelText('Faktura, na poczet której idzie KOR/1'), 'big')
    await user.click(panel('KOR/1').getByRole('button', { name: 'Rozlicz na poczet faktury' }))

    expect(sent(fetchMock).url).toBe('/api/finance/ksef/invoices/big/settlements')
    expect(sent(fetchMock).body).toMatchObject({ kind: 'OFFSET', creditInvoiceId: 'kor', amount: 150 })
  })

  it('should limit the offset to the smaller invoice when the correction is larger', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card({ open: [document({ id: 'small', invoiceNumber: 'FV/SMALL', ksefNumber: null, grossAmount: 100, plnAmount: 100 }), credit] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz KOR/1' }))
    expect((panel('KOR/1').getByLabelText('Kwota rozliczenia korektą dla KOR/1') as HTMLInputElement).value).toBe('100,00')
  })

  it('should record a refund of a correction as money coming back', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(created({ balanceChange: { accountName: 'Nest Bank', amount: -150, newBalance: 50150, currency: 'PLN' } }))
    render(<SupplierCardView {...card({ open: [credit] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz KOR/1' }))
    await user.click(panel('KOR/1').getByRole('button', { name: 'Zapisz zwrot' }))

    expect(sent(fetchMock).body).toMatchObject({ kind: 'PAYMENT', amount: -150 })
    expect(await screen.findByText(/Zapisano zwrot 150,00 PLN za KOR\/1\. Na konto Nest Bank wpłynęło 150,00 PLN/)).toBeTruthy()
  })

  it('should not offer an offset when the supplier has no open correction', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card({ open: [invoiceDoc] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    expect(panel('FV/BIG').queryByRole('button', { name: 'Rozlicz korektą' })).toBeNull()
  })

  it('should not offer a correction in another currency', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card({ open: [invoiceDoc, document({ id: 'kor-eur', invoiceNumber: 'KOR/EUR', ksefNumber: null, currency: 'EUR', grossAmount: -50, plnAmount: null, correction: true })] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    expect(panel('FV/BIG').queryByRole('button', { name: 'Rozlicz korektą' })).toBeNull()
  })

  it('should not offer settling a document added from a file', () => {
    render(<SupplierCardView {...card({ open: [document({ id: 'file', invoiceNumber: 'PDF/1', ksefNumber: null, fromFile: true })] })} />)
    expect(screen.queryByRole('button', { name: 'Rozlicz PDF/1' })).toBeNull()
  })

  it('should show a rejected settlement and keep the panel open', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Dokument jest już rozliczony.' }), { status: 409 }))
    render(<SupplierCardView {...card({ open: [invoiceDoc] })} />)
    await user.click(screen.getByRole('button', { name: 'Rozlicz FV/BIG' }))
    await user.click(panel('FV/BIG').getByRole('button', { name: 'Zapisz płatność' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Dokument jest już rozliczony.')
    expect(screen.getByRole('group', { name: 'Rozliczenie dokumentu FV/BIG' })).toBeTruthy()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('should give the transfer what is left after a partial payment', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card({ open: [partlyPaid, invoiceDoc] })} />)
    await user.click(screen.getByLabelText('Zaznacz wszystkie dokumenty do zapłaty'))
    const bar = within(screen.getByRole('region', { name: 'Zaznaczone faktury' }))
    expect(bar.getByRole('button', { name: 'Kopiuj kwotę pozostałą do przelewu' }).textContent).toMatch(/1\s?600,00 PLN/)
    expect(bar.getByRole('button', { name: 'Kopiuj sumę brutto' }).textContent).toMatch(/2\s?000,00 PLN/)
  })

  it('should not show a separate transfer amount when nothing is partly settled', async () => {
    const user = userEvent.setup()
    render(<SupplierCardView {...card({ open: [invoiceDoc] })} />)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/BIG'))
    expect(screen.queryByRole('button', { name: 'Kopiuj kwotę pozostałą do przelewu' })).toBeNull()
  })
})

describe('settlement history on the supplier card', () => {
  const history = () => within(screen.getByRole('region', { name: 'Historia rozliczeń' }))

  it('should name the correction of an offset and show no account for it', () => {
    render(<SupplierCardView {...card({ payments: [payment({ settlementId: 'o1', kind: 'OFFSET', invoiceNumber: 'FV/BIG', creditInvoiceNumber: 'KOR/1', amount: 150, accountName: null })] })} />)
    expect(history().getByText('Korekta')).toBeTruthy()
    expect(history().getByText('KOR/1')).toBeTruthy()
    expect(history().getByText('150,00 PLN')).toBeTruthy()
  })

  it('should show what left a PLN account for a foreign invoice', () => {
    render(<SupplierCardView {...card({ payments: [payment({ currency: 'EUR', amount: 100, accountAmount: { amount: 430, currency: 'PLN' } })] })} />)
    expect(history().getByText('100,00 EUR')).toBeTruthy()
    expect(history().getByText('430,00 PLN')).toBeTruthy()
  })

  it('should take one settlement back and say where the money returned', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ balanceChange: { accountName: 'Nest Bank', amount: -1567.13, currency: 'PLN' } })))
    render(<SupplierCardView {...card()} />)
    await user.click(history().getByRole('button', { name: 'Cofnij rozliczenie FV/2026/10/12 z 29.12.2026' }))

    expect(fetchMock).toHaveBeenCalledWith('/api/finance/ksef/settlements/set-1', { method: 'DELETE' })
    expect(await screen.findByText(/Cofnięto rozliczenie 1567,13 PLN za FV\/2026\/10\/12\. Na konto Nest Bank wróciło 1567,13 PLN\./)).toBeTruthy()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('should reopen a document paid without a settlement, keeping its due date', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ invoice: {}, balanceChange: null })))
    render(<SupplierCardView {...card({ payments: [payment({ settlementId: null, kind: 'LEGACY', invoiceId: 'kor', invoiceNumber: 'KOR/1', amount: -150, accountName: null })] })} />)
    await user.click(history().getByRole('button', { name: 'Otwórz ponownie KOR/1' }))

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/finance/ksef/invoices/kor/payment')
    expect(JSON.parse(String(init?.body))).toEqual({ paymentStatus: 'UNPAID', dueDate: '2026-12-31T12:00:00.000Z' })
    expect(await screen.findByText('Dokument KOR/1 jest znowu do rozliczenia.')).toBeTruthy()
  })

  it('should not offer changing a line of a document added from a file', () => {
    render(<SupplierCardView {...card({ payments: [payment({ settlementId: null, kind: 'LEGACY', canChange: false })] })} />)
    expect(history().queryByRole('button')).toBeNull()
  })

  it('should show a rejected undo and not reload the card', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'To rozliczenie już nie istnieje. Odśwież stronę.' }), { status: 404 }))
    render(<SupplierCardView {...card()} />)
    await user.click(history().getByRole('button', { name: /Cofnij rozliczenie/ }))

    expect((await screen.findByRole('alert')).textContent).toBe('To rozliczenie już nie istnieje. Odśwież stronę.')
    expect(refresh).not.toHaveBeenCalled()
  })
})
