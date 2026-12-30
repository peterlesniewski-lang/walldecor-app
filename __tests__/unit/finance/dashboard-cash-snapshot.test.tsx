import { render, screen } from '@testing-library/react'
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
