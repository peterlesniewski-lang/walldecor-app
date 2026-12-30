import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KsefInboxView } from '@/components/shared/ksef-inbox-view'
import { selectedInvoiceTotals } from '@/lib/finance/ksef-selection'

const invoices = [
  { id: 'a', invoiceNumber: 'A', grossAmount: 0.1, currency: 'PLN', paymentStatus: 'UNPAID' as const },
  { id: 'b', invoiceNumber: 'B', grossAmount: 0.2, currency: 'PLN', paymentStatus: 'PAID' as const },
  { id: 'c', invoiceNumber: 'C', grossAmount: -10, currency: 'EUR', paymentStatus: 'UNPAID' as const },
].map((invoice) => ({ ...invoice, externalId: null, supplierName: 'Test', supplierNip: null,
  issueDate: '2026-09-01', netAmount: null, vatAmount: null, status: 'APPROVED' as const,
  notes: null, costCenterId: null, subCategoryId: null, costCenter: null, subCategory: null,
}))
const page = { invoices, total: 3, page: 1, pageSize: 50 as const, totalPages: 2, grossAmountTotal: 0.3, counts: { NEW: 0, MAPPED: 0, APPROVED: 3, IGNORED: 0 } }
function mount() {
  render(<KsefInboxView initialInvoices={invoices} initialTotal={3} initialPage={1} initialPageSize={50} initialTotalPages={2} initialGrossAmountTotal={0.3} initialCounts={page.counts} initialRules={[]} costCenters={[]} subCategories={[]} />)
}
afterEach(() => vi.restoreAllMocks())

describe('invoice selection and payment workflow', () => {
  it('sums in minor units per currency including negative corrections', () => {
    expect(selectedInvoiceTotals(invoices)).toEqual([{ currency: 'EUR', amount: -10 }, { currency: 'PLN', amount: 0.3 }])
  })
  it('selects individual invoices, shows mixed header and sums, and clears after changing page', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ...page, page: 2 })))
    mount()
    const bar = within(screen.getByRole('region', { name: 'Zaznaczone faktury' }))
    await user.click(screen.getByLabelText('Zaznacz fakturę A'))
    expect((screen.getByLabelText('Zaznacz wszystkie faktury na stronie') as HTMLInputElement).indeterminate).toBe(true)
    expect(bar.getByText('0,10 PLN')).toBeTruthy()
    await user.click(screen.getByLabelText('Zaznacz wszystkie faktury na stronie'))
    expect(bar.getByText('-10,00 EUR · 0,30 PLN')).toBeTruthy()
    expect(bar.getByRole('button', { name: 'Oznacz jako zapłacone (2)' })).toBeTruthy()
    await user.click(screen.getAllByTitle('Następna strona')[0])
    expect(bar.getByText('Zaznaczono: 0')).toBeTruthy()
    expect((screen.getByLabelText('Zaznacz wszystkie faktury na stronie') as HTMLInputElement).checked).toBe(false)
  })
  it('submits the selected IDs and date, then keeps only failed invoices selected', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [
        { id: 'a', outcome: 'paid' }, { id: 'b', outcome: 'already_paid' }, { id: 'c', outcome: 'failed', error: 'Spróbuj ponownie.' },
      ], paidAt: '2026-09-08T10:00:00Z' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...page, invoices: invoices.map((invoice) => invoice.id === 'a' ? { ...invoice, paymentStatus: 'PAID' } : invoice) })))
    mount()
    await user.click(screen.getByLabelText('Zaznacz wszystkie faktury na stronie'))
    const date = screen.getByLabelText('Data płatności grupowej')
    await user.clear(date)
    await user.type(date, '2026-09-08')
    await user.click(screen.getByRole('button', { name: 'Oznacz jako zapłacone (2)' }))
    const [, options] = fetchMock.mock.calls[0]
    expect(JSON.parse(options!.body as string)).toEqual({ invoiceIds: ['a', 'b', 'c'], paidDate: '2026-09-08' })
    expect(await screen.findByText(/Oznaczono jako zapłacone: 1. Już zapłacone: 1. Błędy: 1/)).toBeTruthy()
    expect((screen.getByLabelText('Zaznacz fakturę C') as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText('Zaznacz fakturę A') as HTMLInputElement).checked).toBe(false)
  })
  it('shows editable invoice numbers with a character counter and copies sum and numbers', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mount()
    await user.click(screen.getByLabelText('Zaznacz fakturę A'))
    await user.click(screen.getByLabelText('Zaznacz fakturę B'))
    const field = screen.getByLabelText('Tytuł przelewu') as HTMLInputElement
    expect(field.value).toBe('A, B')
    expect(screen.getByText('4 / 140 znaków')).toBeTruthy()
    await user.clear(field)
    await user.type(field, 'A+B')
    expect(screen.getByText('3 / 140 znaków')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Kopiuj tytuł przelewu' }))
    expect(writeText).toHaveBeenLastCalledWith('A+B')
    await user.click(screen.getByRole('button', { name: 'Kopiuj sumę brutto' }))
    expect(writeText).toHaveBeenLastCalledWith('0,30')
    await user.click(screen.getByLabelText('Zaznacz fakturę C'))
    expect((screen.getByLabelText('Tytuł przelewu') as HTMLInputElement).value).toBe('A, B, C')
  })
  it('flags a transfer title longer than 140 characters', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByLabelText('Zaznacz fakturę A'))
    const field = screen.getByLabelText('Tytuł przelewu') as HTMLInputElement
    await user.clear(field)
    await user.click(field)
    await user.paste('x'.repeat(145))
    expect(screen.getByText('145 / 140 znaków (za dużo o 5)')).toBeTruthy()
    expect(field.getAttribute('aria-invalid')).toBe('true')
  })
})

describe('transfer title with KSeF numbers', () => {
  const NUMBERS = ['5265877635-20250626-010080DD2B5E-26', '5265877635-20261201-0200A1B2C3D4-7F', '5265877635-20261215-0300FFEE0011-0A', '5265877635-20261220-0400ABCDEF12-9C']
  const IDENTIFIER = '5265877635-IZ202612-65ED02180000-E7'
  const ksefInvoices = NUMBERS.map((externalId, index) => ({
    ...invoices[0], id: `k${index}`, invoiceNumber: `FV/${index + 1}`, externalId, source: 'KSEF', supplierName: 'Hurtownia', supplierNip: '5265877635',
  }))
  const other = { ...invoices[0], id: 'other', invoiceNumber: 'OBCA/1', externalId: '1234563218-20261210-0100AA11BB22-3D', source: 'KSEF', supplierName: 'Inny', supplierNip: '1234563218' }
  function mountRows(rows: typeof ksefInvoices) {
    render(<KsefInboxView initialInvoices={rows} initialTotal={rows.length} initialPage={1} initialPageSize={50} initialTotalPages={1} initialGrossAmountTotal={1} initialCounts={page.counts} initialRules={[]} costCenters={[]} subCategories={[]} />)
  }
  const titleField = () => screen.getByLabelText('Tytuł przelewu') as HTMLInputElement
  const bar = () => within(screen.getByRole('region', { name: 'Zaznaczone faktury' }))

  it('should propose the KSeF number, not the invoice number, for a KSeF invoice', async () => {
    const user = userEvent.setup()
    mountRows(ksefInvoices)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/1'))
    expect(titleField().value).toBe(NUMBERS[0])
    expect(bar().getByText(/od 1\.01\.2027 obowiązkowe w tytule przelewu/)).toBeTruthy()
    expect(bar().queryByRole('button', { name: /Identyfikator zbiorczy/ })).toBeNull()
  })

  it('should fit three KSeF numbers and offer the collective identifier for one supplier', async () => {
    const user = userEvent.setup()
    mountRows(ksefInvoices)
    for (const number of ['FV/1', 'FV/2', 'FV/3']) await user.click(screen.getByLabelText(`Zaznacz fakturę ${number}`))
    expect(titleField().value).toBe(NUMBERS.slice(0, 3).join(', '))
    expect(titleField().getAttribute('aria-invalid')).toBe('false')
    expect(bar().getByRole('button', { name: 'Identyfikator zbiorczy dla 3 faktur' })).toBeTruthy()
    expect(bar().getByText(/Split payment:.*potrzebny jest identyfikator zbiorczy/)).toBeTruthy()
  })

  it('should flag four KSeF numbers as too long and replace them with the identifier from KSeF', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ collectiveIdentifierNumber: IDENTIFIER, invoiceCount: 4 }), { status: 201 }))
    mountRows(ksefInvoices)
    await user.click(screen.getByLabelText('Zaznacz wszystkie faktury na stronie'))
    expect(titleField().getAttribute('aria-invalid')).toBe('true')
    expect(bar().getByText(/W tytule mieszczą się najwyżej trzy numery KSeF/)).toBeTruthy()

    await user.click(bar().getByRole('button', { name: 'Identyfikator zbiorczy dla 4 faktur' }))

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/finance/ksef/collective-identifier')
    expect(JSON.parse(options!.body as string)).toEqual({ invoiceIds: ['k0', 'k1', 'k2', 'k3'] })
    expect(await screen.findByDisplayValue(IDENTIFIER)).toBeTruthy()
    expect(titleField().getAttribute('aria-invalid')).toBe('false')
    expect(bar().getByText(/zastępuje numery KSeF 4 faktur/)).toBeTruthy()
    expect(bar().queryByRole('button', { name: /Identyfikator zbiorczy/ })).toBeNull()
  })

  it('should drop the issued identifier when the selection changes', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ collectiveIdentifierNumber: IDENTIFIER, invoiceCount: 2 }), { status: 201 }))
    mountRows(ksefInvoices)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/1'))
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2'))
    await user.click(bar().getByRole('button', { name: 'Identyfikator zbiorczy dla 2 faktur' }))
    expect(await screen.findByDisplayValue(IDENTIFIER)).toBeTruthy()
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/3'))
    expect(titleField().value).toBe(NUMBERS.slice(0, 3).join(', '))
  })

  it('should show the KSeF refusal and keep the individual numbers in the title', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'KSeF nie nadał identyfikatora zbiorczego.' }), { status: 502 }))
    mountRows(ksefInvoices)
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/1'))
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/2'))
    await user.click(bar().getByRole('button', { name: 'Identyfikator zbiorczy dla 2 faktur' }))
    expect((await bar().findByRole('alert')).textContent).toBe('KSeF nie nadał identyfikatora zbiorczego.')
    expect(titleField().value).toBe(NUMBERS.slice(0, 2).join(', '))
  })

  it('should warn about several suppliers instead of offering one identifier', async () => {
    const user = userEvent.setup()
    mountRows([...ksefInvoices.slice(0, 2), other])
    await user.click(screen.getByLabelText('Zaznacz wszystkie faktury na stronie'))
    expect(bar().getByText(/Zaznaczono faktury 2 dostawców\. Jeden przelew to jeden dostawca/)).toBeTruthy()
    expect(bar().queryByRole('button', { name: /Identyfikator zbiorczy/ })).toBeNull()
  })
})
