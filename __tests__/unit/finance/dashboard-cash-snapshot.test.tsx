import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CashFlowRow, type CashFlowRowProps } from '@/components/shared/cash-flow-row'
import { NO_SUPPLIER_LIABILITIES, summarizeSupplierLiabilities, type SupplierLiabilityInvoice } from '@/lib/finance/supplier-liabilities'

const fixture: CashFlowRowProps = {
  initialAccounts: [{ id: 'pln', name: 'Bank PLN', currency: 'PLN', type: 'bank', balance: 100, order: 0 }, { id: 'eur', name: 'Bank EUR', currency: 'EUR', type: 'bank', balance: 50, order: 1 }],
  receivables: [], supplierLiabilities: NO_SUPPLIER_LIABILITIES, eurRate: null, eurRateDate: null, isAdmin: true,
  thresholds: { cashThresholdVeryGood: 300000, cashThresholdGood: 200000, cashThresholdBad: 100000 },
}
afterEach(() => vi.restoreAllMocks())

describe('dashboard current cash snapshot', () => {
  it('includes each registered account once when an actual EUR rate is available', () => {
    render(<CashFlowRow {...fixture} eurRate={4.2} eurRateDate="2026-09-10" />)
    expect(screen.getByText('310')).toBeTruthy()
    expect(screen.queryByText('Niepełna wycena środków')).toBeNull()
  })
  it('refreshes the snapshot when new server balances arrive', () => {
    const { rerender } = render(<CashFlowRow {...fixture} eurRate={4.2} />)
    expect(screen.getByText('310')).toBeTruthy()
    rerender(<CashFlowRow {...fixture} eurRate={4.2} initialAccounts={[{ ...fixture.initialAccounts[0], balance: 777 }]} />)
    expect(screen.queryByText('310')).toBeNull()
    expect(screen.getAllByText('777')).toHaveLength(2)
  })
  it('does not substitute zero for EUR when a rate is unavailable', () => {
    render(<CashFlowRow {...fixture} />)
    expect(screen.getByText('Brak kursu EUR — suma PLN niedostępna')).toBeTruthy()
    expect(screen.getByText('Niepełna wycena środków')).toBeTruthy()
    expect(screen.queryByText('100 PLN netto')).toBeNull()
  })
  it('shows an empty account register explicitly', () => {
    render(<CashFlowRow {...fixture} initialAccounts={[]} />)
    expect(screen.getByText('Brak aktywnych rachunków')).toBeTruthy()
    expect(screen.queryByText('Wymaga uwagi')).toBeNull()
  })
  it('keeps salon cash account balances read-only and points to the cash ledger', async () => {
    const user = userEvent.setup()
    render(<CashFlowRow {...fixture} initialAccounts={[{ id: 'salon', name: 'Kasa Puławska', currency: 'PLN', type: 'cash', balance: 300, order: 0, managedByCashier: true }]} />)
    await user.click(screen.getByText('Gotówka'))
    expect(screen.getByText('Kasa Puławska')).toBeTruthy()
    expect(screen.queryByTitle('Kliknij, aby edytować saldo')).toBeNull()
    expect(screen.getByRole('link', { name: 'Rozlicz w kasie salonu' }).getAttribute('href')).toBe('/cashier')
  })
  it('shows rejected balance writes instead of silently claiming success', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Saldo zarządzane przez kasę salonu' }), { status: 409 }))
    render(<CashFlowRow {...fixture} />)
    await user.click(screen.getByText('Konta bankowe'))
    await user.click(screen.getByTitle('Kliknij, aby edytować saldo'))
    const input = screen.getByDisplayValue('100')
    await user.clear(input)
    await user.type(input, '150{Enter}')
    expect((await screen.findByRole('alert')).textContent).toContain('Saldo zarządzane przez kasę salonu')
    expect(screen.getByTitle('Kliknij, aby edytować saldo').textContent).toBe('100')
  })

  it('preserves a new account draft when the server snapshot changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<CashFlowRow {...fixture} />)
    await user.click(screen.getByText('Konta bankowe'))
    await user.click(screen.getByRole('button', { name: 'Dodaj konto' }))
    await user.type(screen.getByPlaceholderText('np. Konto firmowe PKO'), 'Rachunek rezerwowy')
    rerender(<CashFlowRow {...fixture} initialAccounts={[{ ...fixture.initialAccounts[0], balance: 777 }]} />)

    expect((screen.getByPlaceholderText('np. Konto firmowe PKO') as HTMLInputElement).value).toBe('Rachunek rezerwowy')
  })

  it('preserves an inline balance draft when another account changes', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<CashFlowRow {...fixture} />)
    await user.click(screen.getByText('Konta bankowe'))
    await user.click(screen.getByTitle('Kliknij, aby edytować saldo'))
    await user.clear(screen.getByDisplayValue('100'))
    await user.type(screen.getByRole('textbox'), '150')
    rerender(<CashFlowRow {...fixture} initialAccounts={[fixture.initialAccounts[0], { ...fixture.initialAccounts[1], balance: 75 }]} />)

    expect((screen.getByDisplayValue('150') as HTMLInputElement).value).toBe('150')
    expect(screen.getByText('75,00')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('requires reading the changed server balance before saving the preserved inline draft', async () => {
    const user = userEvent.setup()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const { rerender } = render(<CashFlowRow {...fixture} />)
    await user.click(screen.getByText('Konta bankowe'))
    await user.click(screen.getByTitle('Kliknij, aby edytować saldo'))
    await user.clear(screen.getByDisplayValue('100'))
    await user.type(screen.getByRole('textbox'), '150')
    rerender(<CashFlowRow {...fixture} initialAccounts={[{ ...fixture.initialAccounts[0], balance: 777 }, fixture.initialAccounts[1]]} />)

    expect(screen.getByDisplayValue('150')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('777')
    await user.tab()
    expect(fetch).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Wczytaj aktualne saldo' }))
    expect(screen.getByDisplayValue('777')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

const NOW = new Date('2026-11-30T12:00:00Z')
function unpaid(overrides: Partial<SupplierLiabilityInvoice> = {}): SupplierLiabilityInvoice {
  return { currency: 'PLN', grossAmount: 0, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: null, ...overrides }
}
const plnOnly: CashFlowRowProps['initialAccounts'] = [{ id: 'pln', name: 'Bank PLN', currency: 'PLN', type: 'bank', balance: 300_000.1, order: 0 }]
const amount = (text: string) => new RegExp(text.replace(/ /g, '\\s'))

describe('dashboard liabilities from the KSeF inbox', () => {
  it('does not offer the manual liability entry any more', () => {
    render(<CashFlowRow {...fixture} />)
    expect(screen.queryByRole('button', { name: 'Aktualizuj zobowiązania' })).toBeNull()
    expect(screen.queryByText('Brak stanu zobowiązań')).toBeNull()
  })

  it('shows the unpaid invoice total and count as a link to the KSeF inbox', () => {
    const liabilities = summarizeSupplierLiabilities([unpaid({ grossAmount: 70_000 }), unpaid({ grossAmount: 944.71 })], NOW)
    render(<CashFlowRow {...fixture} initialAccounts={plnOnly} supplierLiabilities={liabilities} />)
    const link = screen.getByRole('link', { name: amount('Faktury do zapłaty: 2 · 70 944,71 PLN') })
    expect(link.getAttribute('href')).toBe('/finance/ksef?paymentStatus=OUTSTANDING')
  })

  it('subtracts the KSeF liabilities from the account balance and keeps the threshold status', () => {
    const liabilities = summarizeSupplierLiabilities([unpaid({ grossAmount: 70_944.71 })], NOW)
    render(<CashFlowRow {...fixture} initialAccounts={plnOnly} supplierLiabilities={liabilities} />)
    expect(screen.getByText(amount('229 055,39 PLN po fakturach do zapłaty'))).toBeTruthy()
    expect(screen.getByText('Dobry')).toBeTruthy()
    expect(screen.getByText('76% progu „Bardzo dobry”')).toBeTruthy()
  })

  it('rates the full balance when nothing is owed', () => {
    render(<CashFlowRow {...fixture} initialAccounts={plnOnly} />)
    expect(screen.getByRole('link', { name: 'Brak faktur do zapłaty' }).getAttribute('href')).toBe('/finance/ksef?paymentStatus=OUTSTANDING')
    expect(screen.getByText('Bardzo dobry')).toBeTruthy()
  })

  it('shows unconverted foreign invoices separately without subtracting a guessed amount', () => {
    const liabilities = summarizeSupplierLiabilities([unpaid({ grossAmount: 100 }), unpaid({ currency: 'EUR', grossAmount: 1_200 })], NOW)
    render(<CashFlowRow {...fixture} initialAccounts={plnOnly} supplierLiabilities={liabilities} />)
    expect(screen.getByText(amount('299 900,1 PLN po fakturach do zapłaty'))).toBeTruthy()
    expect(screen.getByText(amount('1200,00 EUR · 1 dokument'))).toBeTruthy()
    expect(screen.getByText('Nie odjęte od środków — brak przeliczenia na PLN.')).toBeTruthy()
  })

  it('shows overdue invoices separately', () => {
    const liabilities = summarizeSupplierLiabilities([
      unpaid({ grossAmount: 1_500, dueDate: new Date('2026-11-20T00:00:00Z') }),
      unpaid({ grossAmount: 10, dueDate: new Date('2026-12-20T00:00:00Z') }),
    ], NOW)
    render(<CashFlowRow {...fixture} initialAccounts={plnOnly} supplierLiabilities={liabilities} />)
    expect(screen.getByText(amount('W tym po terminie: 1 dokument · 1500,00 PLN'))).toBeTruthy()
  })

  it('discloses that partially paid invoices are subtracted at the full document amount', () => {
    const liabilities = summarizeSupplierLiabilities([unpaid({ grossAmount: 300, paymentStatus: 'PARTIAL' })], NOW)
    render(<CashFlowRow {...fixture} initialAccounts={plnOnly} supplierLiabilities={liabilities} />)
    expect(screen.getByText(/Do wyjaśnienia: 1 dokument z płatnością „częściowo zapłacona” albo „nieustalona”\.\s+Nie znamy kwoty już zapłaconej, więc odjęliśmy pełne kwoty/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Pokaż i rozstrzygnij' }).getAttribute('href')).toBe('/finance/ksef?paymentStatus=UNCERTAIN')
  })

  it('does not rate the cash position when the account balance cannot be valued', () => {
    const liabilities = summarizeSupplierLiabilities([unpaid({ grossAmount: 50 })], NOW)
    render(<CashFlowRow {...fixture} supplierLiabilities={liabilities} />)
    expect(screen.getByText('Niepełna wycena środków')).toBeTruthy()
    expect(screen.queryByText(/po fakturach do zapłaty/)).toBeNull()
  })
})

describe('naming accounts on the dashboard', () => {
  const twoBanks: CashFlowRowProps['initialAccounts'] = [
    { id: 'one', name: 'Konto 1', currency: 'PLN', type: 'bank', balance: 100, order: 0 },
    { id: 'two', name: 'Konto 2', currency: 'PLN', type: 'bank', balance: 200, order: 1 },
  ]
  async function openBankAccounts(user: ReturnType<typeof userEvent.setup>, props: Partial<CashFlowRowProps> = {}) {
    render(<CashFlowRow {...fixture} initialAccounts={twoBanks} {...props} />)
    if (!screen.queryByText('Konto 1')) await user.click(screen.getByText(/Konta bankowe|Bank/))
  }

  it('should let the owner rename an account in place and save it', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id: 'one', name: 'Nest Bank' })))
    await openBankAccounts(user)
    await user.click(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 1' }))
    const input = screen.getByLabelText('Nazwa konta Konto 1')
    await user.clear(input)
    await user.type(input, 'Nest Bank{Enter}')

    expect(fetchMock).toHaveBeenCalledWith('/api/cash/accounts/one', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Nest Bank' }) }))
    expect(await screen.findByRole('button', { name: 'Zmień nazwę konta Nest Bank' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 2' })).toBeTruthy()
  })

  it('should keep the old name when the edit is cancelled or left empty', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    await openBankAccounts(user)
    await user.click(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 1' }))
    await user.type(screen.getByLabelText('Nazwa konta Konto 1'), 'X{Escape}')
    await user.click(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 1' }))
    await user.clear(screen.getByLabelText('Nazwa konta Konto 1'))
    await user.keyboard('{Enter}')

    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 1' })).toBeTruthy()
  })

  it('should show a rejected rename and keep the old name', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Nie znaleziono rachunku.' }), { status: 404 }))
    await openBankAccounts(user)
    await user.click(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 1' }))
    await user.type(screen.getByLabelText('Nazwa konta Konto 1'), ' nowe{Enter}')

    expect((await screen.findByRole('alert')).textContent).toContain('Nie znaleziono rachunku.')
    expect(screen.getByRole('button', { name: 'Zmień nazwę konta Konto 1' })).toBeTruthy()
  })

  it('should not offer renaming to someone who is not an admin', async () => {
    const user = userEvent.setup()
    await openBankAccounts(user, { isAdmin: false })
    expect(screen.queryByRole('button', { name: /Zmień nazwę konta/ })).toBeNull()
  })
})

describe('balance from the bank as the reference point', () => {
  const reference = (overrides: Partial<NonNullable<CashFlowRowProps['initialAccounts'][number]['bankReference']>> = {}) => ({
    confirmedAt: '2026-12-29T08:05:00.000Z', ageDays: 1, stale: false, paidSince: { count: 0, amount: 0 }, ...overrides,
  })
  const bank = (bankReference: CashFlowRowProps['initialAccounts'][number]['bankReference'], id = 'nest', name = 'Nest Bank'): CashFlowRowProps['initialAccounts'][number] => (
    { id, name, currency: 'PLN', type: 'bank', balance: 1000, order: 0, bankReference }
  )
  const renderBank = (accounts: CashFlowRowProps['initialAccounts'], props: Partial<CashFlowRowProps> = {}) => render(<CashFlowRow {...fixture} initialAccounts={accounts} {...props} />)
  const openBank = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByText('Konta bankowe'))

  it('should show on the folded card when the balance was typed in from the bank', () => {
    renderBank([bank(reference())])
    expect(screen.getByText('Saldo z banku: 29.12, 09:05')).toBeTruthy()
  })

  it('should show on the folded card what was paid since, with a minus', () => {
    renderBank([bank(reference({ paidSince: { count: 3, amount: 4145.9 } }))])
    expect(screen.getByText(/^Od tego czasu zapłacono 3 faktury: −4\s?145,90 PLN$/)).toBeTruthy()
  })

  it('should add up payments from every account on the card', () => {
    renderBank([bank(reference({ paidSince: { count: 1, amount: 100 } })), bank(reference({ paidSince: { count: 4, amount: 250.5 } }), 'mbank', 'mBank')])
    expect(screen.getByText('Od tego czasu zapłacono 5 faktur: −350,50 PLN')).toBeTruthy()
  })

  it('should not mention payments when none were made since', () => {
    renderBank([bank(reference())])
    expect(screen.queryByText(/Od tego czasu/)).toBeNull()
  })

  it('should ask for a new figure when the oldest balance on the card is out of date', () => {
    renderBank([bank(reference()), bank(reference({ confirmedAt: '2026-12-24T08:05:00.000Z', ageDays: 6, stale: true }), 'mbank', 'mBank')])
    expect(screen.getByText('Saldo z banku sprzed 6 dni. Wpisz aktualne.')).toBeTruthy()
  })

  it('should say when a balance was never typed in from the bank', () => {
    renderBank([bank(reference({ confirmedAt: null, ageDays: null, stale: true }))])
    expect(screen.getByText('Saldo nie było jeszcze wpisane z banku.')).toBeTruthy()
  })

  it('should show money added back after an undone payment with a plus', () => {
    renderBank([bank(reference({ paidSince: { count: 0, amount: -300 } }))])
    expect(screen.getByText('Od tego czasu cofnięte płatności: +300,00 PLN')).toBeTruthy()
  })

  it('should show nothing for a card of accounts without a figure from the bank', () => {
    renderBank([{ id: 'cash', name: 'Kasa JAG', currency: 'PLN', type: 'cash', balance: 500, order: 0, managedByCashier: true, bankReference: null }])
    expect(screen.queryByText(/Saldo z banku|Saldo wpisane|nie było jeszcze wpisane/)).toBeNull()
  })

  it('should show the note under each account once the list is opened', async () => {
    const user = userEvent.setup()
    renderBank([bank(reference({ paidSince: { count: 1, amount: 100 } })), bank(reference({ confirmedAt: '2026-12-24T08:05:00.000Z', ageDays: 6, stale: true }), 'mbank', 'mBank')])
    await openBank(user)
    expect(screen.getByText('Saldo z banku: 29.12, 09:05')).toBeTruthy()
    expect(screen.getByText('Od tego czasu zapłacono 1 fakturę: −100,00 PLN')).toBeTruthy()
    expect(screen.getByText('Saldo z banku: 24.12, 09:05 (6 dni temu). Wpisz aktualne.')).toBeTruthy()
  })

  it('should save an unchanged balance on Enter as a confirmation and reset the note', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ id: 'nest', balance: 1000 })))
    renderBank([bank(reference({ confirmedAt: '2026-12-20T08:05:00.000Z', ageDays: 10, stale: true, paidSince: { count: 2, amount: 400 } }))])
    await openBank(user)
    await user.click(screen.getByTitle('Kliknij, aby edytować saldo'))
    await user.keyboard('{Enter}')

    expect(fetchMock).toHaveBeenCalledWith('/api/cash/accounts/nest', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ balance: 1000 }) }))
    await waitFor(() => expect(screen.queryByText(/Wpisz aktualne/)).toBeNull())
    expect(screen.queryByText(/Od tego czasu/)).toBeNull()
  })

  it('should not save anything when the unchanged balance is left without Enter', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'))
    renderBank([bank(reference())])
    await openBank(user)
    await user.click(screen.getByTitle('Kliknij, aby edytować saldo'))
    await user.tab()

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('should keep the old note when saving the balance is rejected', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Brak uprawnień.' }), { status: 403 }))
    renderBank([bank(reference({ confirmedAt: '2026-12-20T08:05:00.000Z', ageDays: 10, stale: true }))])
    await openBank(user)
    await user.click(screen.getByTitle('Kliknij, aby edytować saldo'))
    await user.keyboard('{Enter}')

    expect(await screen.findByText(/Brak uprawnień\./)).toBeTruthy()
    expect(screen.getByText('Saldo z banku: 20.12, 09:05 (10 dni temu). Wpisz aktualne.')).toBeTruthy()
  })
})
