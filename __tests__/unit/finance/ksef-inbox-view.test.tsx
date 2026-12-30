import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KsefInboxView } from '@/components/shared/ksef-inbox-view'

const costCenters = [
  { id: 'GLOBAL', name: 'Koszty centralne' },
  { id: 'PUL', name: 'Puławska' },
]

const subCategories = [
  { id: 'sub-goods', name: 'Zakup towarów handlowych', category: { name: 'Cost of Goods/COGS' } },
]

const costTagGroups = [
  {
    id: 'group-role',
    name: 'Typ wydatku',
    slug: 'role',
    tags: [
      { id: 'tag-goods', name: 'goods', slug: 'goods' },
      { id: 'tag-contractors', name: 'contractors', slug: 'contractors' },
    ],
  },
]

const invoices = [
  {
    id: 'invoice-1',
    externalId: 'ksef-1',
    supplierName: 'Test Supplier',
    supplierNip: '5250007133',
    invoiceNumber: 'FV/1/2026',
    issueDate: '2026-07-01T00:00:00.000Z',
    grossAmount: 123,
    netAmount: 100,
    vatAmount: 23,
    currency: 'PLN',
    status: 'NEW' as const,
    notes: null,
    costCenterId: 'GLOBAL',
    subCategoryId: 'sub-goods',
    costCenter: costCenters[0],
    subCategory: subCategories[0],
    parts: [],
  },
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('KsefInboxView', () => {
  it.each([
    { linkedCount: 1, conflictCount: 0, externalId: null },
    { linkedCount: 1, conflictCount: 1, externalId: null },
    { linkedCount: 0, conflictCount: 1, externalId: null },
    { linkedCount: 0, conflictCount: 0, externalId: 'legacy-external-id' },
  ])('shows imported KSeF summary $linkedCount/$conflictCount without changing its approved finance status', ({ linkedCount, conflictCount, externalId }) => {
    const imported = {
      ...invoices[0], id: 'imported', invoiceNumber: 'IMPORT/KSEF', externalId,
      status: 'APPROVED' as const,
      invoiceImportDraft: { id: 'draft-1', state: 'APPROVED', ksef: { linkedCount, conflictCount } },
    }
    render(<KsefInboxView initialInvoices={[imported]} initialTotal={1} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={123} initialCounts={{ NEW: 0, MAPPED: 0, APPROVED: 1, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} />)

    const row = within(screen.getByText('IMPORT/KSEF').closest('tr')!)
    expect(row.getByText('Dodana z pliku')).toBeTruthy()
    expect(Boolean(row.queryByText('KSeF · powiązana'))).toBe(linkedCount > 0)
    expect(Boolean(row.queryByText('KSeF · wymaga rozstrzygnięcia'))).toBe(conflictCount > 0)
    expect(row.getByText('Zatwierdzona')).toBeTruthy()
    expect(row.getByRole('button', { name: 'Otwórz dokument' })).toBeTruthy()
    expect(row.queryByTitle('Podgląd faktury')).toBeNull()
  })

  it('should not offer the KSeF preview for an invoice imported from Subiekt GT', () => {
    const subiekt = { ...invoices[0], id: 'subiekt', invoiceNumber: 'RE-2026-0042', source: 'SUBIEKT', externalId: 'subiekt:30' }
    render(<KsefInboxView initialInvoices={[subiekt]} initialTotal={1} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={123} initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} />)
    expect(within(screen.getByText('RE-2026-0042').closest('tr')!).queryByTitle('Podgląd faktury')).toBeNull()
  })

  it.each(['OPEN', 'APPROVED', 'ARCHIVED'] as const)('keeps an imported %s document out of all legacy editors and bulk selection', async (state) => {
    const user = userEvent.setup()
    const imported = { ...invoices[0], id: 'imported', invoiceNumber: 'IMPORT/1', source: 'MANUAL',
      invoiceImportDraft: { id: 'draft-1', state }, paymentStatus: 'UNKNOWN' as const,
      status: state === 'APPROVED' ? 'APPROVED' as const : 'MAPPED' as const,
      parts: [{ tags: [{ tagId: 'tag-goods', tag: costTagGroups[0].tags[0] }], allocations: [] }] }
    render(<KsefInboxView initialInvoices={[imported, invoices[0]]} initialTotal={2} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={246} initialCounts={{ NEW: 1, MAPPED: 1, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} costTagGroups={costTagGroups} />)
    const row = within(screen.getByText('IMPORT/1').closest('tr')!)
    expect(row.getByLabelText('Zaznacz fakturę IMPORT/1').matches(':disabled')).toBe(true)
    for (const title of ['Zapisz klasyfikację', 'Podgląd faktury', 'Rozbij fakturę', 'Zatwierdź do kosztów', 'Cofnij z kosztów']) {
      expect(row.queryByTitle(title)).toBeNull()
    }
    expect(row.queryByRole('button', { name: 'Edytuj tagi' })).toBeNull()
    expect(row.queryByRole('button', { name: 'Ignoruj' })).toBeNull()
    expect(row.queryByRole('button', { name: 'Zapłacona' })).toBeNull()
    expect(row.getByText('Płatność nieustalona')).toBeTruthy()
    expect(row.getByRole('button', { name: 'Otwórz dokument' })).toBeTruthy()
    if (state !== 'APPROVED') expect(row.getByText(state === 'ARCHIVED' ? 'Poza kosztami · archiwum' : 'Poza kosztami · szkic')).toBeTruthy()
    await user.click(screen.getByLabelText('Zaznacz wszystkie faktury na stronie'))
    expect((row.getByLabelText('Zaznacz fakturę IMPORT/1') as HTMLInputElement).checked).toBe(false)
    expect((screen.getByLabelText('Zaznacz fakturę FV/1/2026') as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText('Zaznaczono: 1')).toBeTruthy()
  })

  it('fills the missing net of an approved hand-entered invoice and reloads the list', async () => {
    const user = userEvent.setup()
    const manual = { ...invoices[0], id: 'manual', externalId: null, source: 'MANUAL', invoiceNumber: 'PL/3/10/2026', grossAmount: 700, netAmount: null, vatAmount: null, status: 'APPROVED' as const }
    const filled = { ...manual, netAmount: 700, vatAmount: 0 }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => String(url).endsWith('/net')
      ? new Response(JSON.stringify({ invoice: filled, costEventIds: ['ce-1'] }), { status: 200 })
      : new Response(JSON.stringify({ invoices: [filled, invoices[0]], total: 2, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 823, counts: { NEW: 1, MAPPED: 0, APPROVED: 1, IGNORED: 0 } }), { status: 200 }))
    render(<KsefInboxView initialInvoices={[manual, invoices[0]]} initialTotal={2} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={823} initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 1, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} />)
    expect(within(screen.getByText('FV/1/2026').closest('tr')!).queryByRole('button', { name: 'Uzupełnij netto' })).toBeNull()
    const row = within(screen.getByText('PL/3/10/2026').closest('tr')!)
    await user.click(row.getByRole('button', { name: 'Uzupełnij netto' }))
    await user.type(row.getByLabelText('Netto PLN'), '700')
    await user.click(row.getByRole('button', { name: 'Zapisz netto' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/finance/ksef/invoices/manual/net', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ netAmount: 700, vatAmount: null }),
    }))
    expect(await screen.findByText('PL/3/10/2026')).toBeTruthy()
    expect(within(screen.getByText('PL/3/10/2026').closest('tr')!).queryByRole('button', { name: 'Uzupełnij netto' })).toBeNull()
  })

  it('has the import entry point and honestly labels partial payments', () => {
    render(<KsefInboxView initialInvoices={[{ ...invoices[0], paymentStatus: 'PARTIAL' as const }]} initialTotal={1} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={123} initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} />)
    expect(screen.getByRole('button', { name: 'Dodaj faktury' })).toBeTruthy()
    expect(within(screen.getByRole('table')).getByText('Częściowo zapłacona')).toBeTruthy()
  })

  it('opens the real upload workspace from the current invoice list and returns without a mutation', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ drafts: [] })))
    renderCompactInvoice()
    await user.click(screen.getByRole('button', { name: 'Dodaj faktury' }))
    expect(await screen.findByText('Brak dokumentów w tym widoku.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Import faktur' })).toBeTruthy()
    expect(screen.getByLabelText('Dodaj faktury').getAttribute('type')).toBe('file')
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Wróć do faktur' }))
    expect(screen.getByRole('heading', { name: 'KSeF Inbox' })).toBeTruthy()
  })

  it.each(['DIRECT', 'STALE_LEGACY', 'STALE_PARTS'] as const)('opens the permanently linked draft through %s navigation', async (path) => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).startsWith('/api/finance/ksef/')) return new Response(JSON.stringify({
        code: 'INVOICE_IMPORT_REVIEW_REQUIRED', draftId: 'linked-draft', error: 'Wymagany edytor dokumentu.',
      }), { status: 409 })
      if (String(url).includes('/drafts?')) return new Response(JSON.stringify({ drafts: [] }))
      return new Response(JSON.stringify({ code: 'NOT_FOUND', error: 'Dokument nie jest już dostępny.' }), { status: 404 })
    })
    render(<KsefInboxView initialInvoices={[{ ...invoices[0], ...(path === 'DIRECT' ? {
      invoiceImportDraft: { id: 'linked-draft', state: 'OPEN' },
    } : {}) }]} initialTotal={1} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={123} initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} />)
    await user.click(path === 'DIRECT' ? screen.getByRole('button', { name: 'Otwórz dokument' })
      : screen.getByTitle(path === 'STALE_PARTS' ? 'Rozbij fakturę' : 'Zapisz klasyfikację'))
    if (path === 'STALE_PARTS') await user.click(screen.getByRole('button', { name: 'Zapisz części' }))
    expect(await screen.findByText('Dokument nie jest już dostępny.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Import faktur' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Części faktury' })).toBeNull()
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/finance/invoice-import/drafts/linked-draft')).toBe(true)
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/finance/ksef/'))).toHaveLength(path === 'DIRECT' ? 0 : 1)
  })

  function renderCompactInvoice(status: 'NEW' | 'APPROVED' = 'NEW') {
    render(<KsefInboxView initialInvoices={[{ ...invoices[0], status, parts: [{
      tags: [{ tagId: 'tag-goods', tag: costTagGroups[0].tags[0] }], allocations: [],
    }] }]} initialTotal={120} initialPage={2} initialPageSize={50} initialTotalPages={3}
    initialGrossAmountTotal={123} initialCounts={{ NEW: 120, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
    initialRules={[]} costCenters={costCenters} subCategories={subCategories} costTagGroups={costTagGroups} />)
  }

  it.each(['CREATE', 'APPROVE'] as const)('opens the original imported draft after a duplicate rejection from legacy %s without another mutation', async (action) => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
      if (options?.method === 'POST') return new Response(JSON.stringify({
        code: 'INVOICE_DUPLICATE', error: 'Ta faktura jest już zapisana. Otwórz istniejący dokument.',
        duplicate: { invoiceId: 'existing-invoice', draftId: 'existing-draft' },
      }), { status: 409 })
      if (String(url).includes('/drafts?')) return new Response(JSON.stringify({ drafts: [] }))
      return new Response(JSON.stringify({ code: 'NOT_FOUND', error: 'Oryginał jest chwilowo niedostępny.' }), { status: 404 })
    })
    renderCompactInvoice()
    if (action === 'CREATE') {
      await user.type(screen.getByPlaceholderText('Dostawca'), 'Existing supplier')
      await user.type(screen.getByPlaceholderText('Numer FV'), 'EXISTING/1')
      await user.type(screen.getByPlaceholderText('Brutto'), '123')
      await user.click(screen.getByRole('button', { name: 'Dodaj', exact: true }))
    } else await user.click(screen.getByTitle('Zatwierdź do kosztów'))
    const open = await screen.findByRole('button', { name: 'Otwórz istniejący dokument' })
    expect(screen.getByText('Ta faktura jest już zapisana. Otwórz istniejący dokument.')).toBeTruthy()
    if (action === 'CREATE') expect((screen.getByPlaceholderText('Numer FV') as HTMLInputElement).value).toBe('EXISTING/1')
    await user.click(open)
    expect(await screen.findByText('Oryginał jest chwilowo niedostępny.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Import faktur' })).toBeTruthy()
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/finance/invoice-import/drafts/existing-draft')).toBe(true)
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
  })

  it('shows a legacy existing invoice by its authorized ID and retries only the failed read', async () => {
    const user = userEvent.setup()
    let reads = 0
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
      if (options?.method === 'POST') return new Response(JSON.stringify({
        code: 'INVOICE_DUPLICATE', error: 'Ta faktura jest już zapisana. Otwórz istniejący dokument.',
        duplicate: { invoiceId: 'existing-invoice', draftId: null },
      }), { status: 409 })
      expect(String(url)).toBe('/api/finance/ksef/invoices/existing-invoice')
      if (++reads === 1) return new Response(JSON.stringify({ error: 'Nie udało się pobrać dokumentu.' }), { status: 503 })
      return new Response(JSON.stringify({ invoice: { ...invoices[0], id: 'existing-invoice',
        invoiceNumber: 'EXISTING/1', supplierName: 'Existing supplier', status: 'APPROVED' } }))
    })
    renderCompactInvoice()
    await user.click(screen.getByTitle('Zatwierdź do kosztów'))
    await user.click(await screen.findByRole('button', { name: 'Otwórz istniejący dokument' }))
    expect(await screen.findByText('Nie udało się pobrać dokumentu.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Otwórz istniejący dokument' }))
    const detail = within(await screen.findByRole('region', { name: 'Istniejąca faktura' }))
    expect(detail.getByText('EXISTING/1')).toBeTruthy()
    expect(detail.getByText('Existing supplier')).toBeTruthy()
    expect(detail.getByText('Zatwierdzona')).toBeTruthy()
    expect(detail.getByText(/123(?:[,.]00)?\s*PLN/)).toBeTruthy()
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1)
    expect(reads).toBe(2)
    await user.click(detail.getByRole('button', { name: 'Zamknij podgląd istniejącej faktury' }))
    expect(screen.queryByRole('region', { name: 'Istniejąca faktura' })).toBeNull()
  })

  it('does not expose a duplicate navigation action for an invalid target', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      code: 'INVOICE_DUPLICATE', error: 'Nie można otworzyć dokumentu.',
      duplicate: { invoiceId: '../../other', draftId: 'https://example.invalid' },
    }), { status: 409 }))
    renderCompactInvoice()
    await user.click(screen.getByTitle('Zatwierdź do kosztów'))
    expect(await screen.findByText('Nie można otworzyć dokumentu.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Otwórz istniejący dokument' })).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows only assigned tag labels, expands on demand and preserves a collapsed draft', async () => {
    const user = userEvent.setup()
    renderCompactInvoice()
    const table = within(screen.getByRole('table'))
    expect(table.getByText('goods')).toBeTruthy()
    expect(table.queryByRole('button', { name: 'contractors' })).toBeNull()
    await user.click(table.getByRole('button', { name: 'Edytuj tagi' }))
    await user.click(table.getByRole('button', { name: 'contractors' }))
    await user.click(table.getByRole('button', { name: 'Zwiń tagi' }))
    expect(table.queryByRole('button', { name: 'contractors' })).toBeNull()
    expect(table.getByText('contractors')).toBeTruthy()
    expect(table.getByText('Niezapisane zmiany')).toBeTruthy()
    await user.click(table.getByRole('button', { name: 'Edytuj tagi' }))
    expect(table.getByRole('button', { name: 'contractors' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('renders approved tags as labels without an edit action', () => {
    renderCompactInvoice('APPROVED')
    const table = within(screen.getByRole('table'))
    expect(table.getByText('goods')).toBeTruthy()
    expect(table.queryByRole('button', { name: 'Edytuj tagi' })).toBeNull()
    expect(table.queryByRole('button', { name: 'contractors' })).toBeNull()
  })

  it('fills leap-month bounds, resets selection, preserves dates when sorting and clears them', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      invoices, total: 1, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 123,
      counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))
    renderCompactInvoice()
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/1/2026'))
    fireEvent.change(screen.getByLabelText('Miesiąc wystawienia'), { target: { value: '2024-02' } })
    expect((screen.getByLabelText('Data wystawienia od') as HTMLInputElement).value).toBe('2024-02-01')
    expect((screen.getByLabelText('Data wystawienia do') as HTMLInputElement).value).toBe('2024-02-29')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('issueDateFrom=2024-02-01&issueDateTo=2024-02-29')
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('page=1')
    expect((screen.getByLabelText('Zaznacz fakturę FV/1/2026') as HTMLInputElement).checked).toBe(false)
    await user.click(screen.getByRole('button', { name: /Kwota/i }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('issueDateFrom=2024-02-01&issueDateTo=2024-02-29')
    await user.click(screen.getByRole('button', { name: 'Wyczyść' }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).not.toContain('issueDate')
    expect((screen.getByLabelText('Miesiąc wystawienia') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('Data wystawienia od') as HTMLInputElement).value).toBe('')
  })

  it('allows a custom date range and rejects reversed dates without requesting data', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      invoices, total: 1, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 123,
      counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))
    renderCompactInvoice()
    fireEvent.change(screen.getByLabelText('Miesiąc wystawienia'), { target: { value: '2026-09' } })
    fireEvent.change(screen.getByLabelText('Data wystawienia od'), { target: { value: '2026-10-01' } })
    expect((screen.getByLabelText('Miesiąc wystawienia') as HTMLInputElement).value).toBe('')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('Data od nie może być późniejsza niż data do.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Data wystawienia do'), { target: { value: '2026-10-15' } })
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('issueDateFrom=2026-10-01&issueDateTo=2026-10-15')
  })

  it('clears month selection when showing all invoices', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoices, total: 1, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 123,
      counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))
    renderCompactInvoice()
    fireEvent.change(screen.getByLabelText('Miesiąc wystawienia'), { target: { value: '2026-09' } })
    await user.click(screen.getAllByRole('button', { name: 'pokaż wszystkie' })[0])
    expect((screen.getByLabelText('Miesiąc wystawienia') as HTMLInputElement).value).toBe('')
  })

  it.each(['filter', 'sort'])('blocks competing list actions while a %s request is pending', async (first) => {
    const user = userEvent.setup()
    let finish!: (response: Response) => void
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise<Response>((resolve) => { finish = resolve }))
    renderCompactInvoice()
    fireEvent.change(screen.getByLabelText('Miesiąc wystawienia'), { target: { value: '2026-09' } })
    const filter = screen.getByRole('button', { name: 'Filtruj' })
    const sort = screen.getByRole('button', { name: /Kwota/i })
    await user.click(first === 'filter' ? filter : sort)
    await user.click(first === 'filter' ? sort : filter)
    const callsWhilePending = fetchMock.mock.calls.length
    await act(async () => finish(new Response(JSON.stringify({
      invoices, total: 1, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 123,
      counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    }))))
    expect(callsWhilePending).toBe(1)
    expect(filter.matches(':disabled')).toBe(false)
    expect(sort.matches(':disabled')).toBe(false)
  })

  it.each([['2026-02', '2026-02-28'], ['2026-12', '2026-12-31'], ['2026-04', '2026-04-30']])(
    'fills correct month end for %s', (month, lastDay) => {
      renderCompactInvoice()
      fireEvent.change(screen.getByLabelText('Miesiąc wystawienia'), { target: { value: month } })
      expect((screen.getByLabelText('Data wystawienia do') as HTMLInputElement).value).toBe(lastDay)
    }
  )

  it('renders pagination controls above and below the invoice list', () => {
    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={120}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={3}
        initialGrossAmountTotal={12345.67}
        initialCounts={{ NEW: 120, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    expect(screen.getAllByText('Na stronie')).toHaveLength(2)
    expect(screen.getAllByText('pokaż wszystkie')).toHaveLength(2)
    expect(screen.getAllByTitle('Poprzednia strona')).toHaveLength(2)
    expect(screen.getAllByTitle('Następna strona')).toHaveLength(2)
  })

  it('requests the first page with supplier search and amount range filters', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoices: [],
      total: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      counts: { NEW: 0, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={120}
        initialPage={3}
        initialPageSize={50}
        initialTotalPages={3}
        initialGrossAmountTotal={12345.67}
        initialCounts={{ NEW: 120, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    await user.type(screen.getByLabelText('Dostawca lub NIP'), 'wall')
    await user.type(screen.getByLabelText('Kwota od'), '100')
    await user.type(screen.getByLabelText('Kwota do'), '500')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))

    expect(fetchMock).toHaveBeenCalledWith('/api/finance/ksef/invoices?page=1&pageSize=50&sortBy=issueDate&sortDir=desc&search=wall&amountMin=100&amountMax=500')
  })

  it('requests sorted invoice data after clicking a sortable column header', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoices: [],
      total: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      grossAmountTotal: 0,
      counts: { NEW: 0, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    await user.click(screen.getByRole('button', { name: /Kwota/i }))

    expect(fetchMock).toHaveBeenCalledWith('/api/finance/ksef/invoices?page=1&pageSize=50&sortBy=grossAmount&sortDir=desc')
  })

  it('shows the gross amount sum for all invoices and then for filtered results', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoices: [],
      total: 0,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      grossAmountTotal: 1234.56,
      counts: { NEW: 0, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={120}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={3}
        initialGrossAmountTotal={12345.67}
        initialCounts={{ NEW: 120, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    expect(screen.getByText('Suma faktur')).toBeTruthy()
    expect(screen.getByText('12345,67 PLN')).toBeTruthy()

    await user.type(screen.getByLabelText('Dostawca lub NIP'), 'wall')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))

    expect(await screen.findByText('Suma wyników')).toBeTruthy()
    expect(screen.getByText('1234,56 PLN')).toBeTruthy()
  })

  it('shows unpaid total and payment aging buckets', () => {
    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={120}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={3}
        initialGrossAmountTotal={12345.67}
        initialUnpaidAmountTotal={4321.99}
        initialPaymentAging={{
          OVERDUE: { count: 2, grossAmount: 1200 },
          DUE_0_7: { count: 3, grossAmount: 900 },
          DUE_8_14: { count: 0, grossAmount: 0 },
          DUE_15_30: { count: 1, grossAmount: 2221.99 },
          LATER: { count: 4, grossAmount: 700 },
          MISSING_DUE_DATE: { count: 5, grossAmount: 321.5 },
        }}
        initialCounts={{ NEW: 120, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    expect(screen.getByText('Niezapłacone dokumenty')).toBeTruthy()
    expect(screen.getAllByText('Po terminie').length).toBeGreaterThan(0)
    expect(screen.getAllByText('0-7 dni').length).toBeGreaterThan(0)
    expect(screen.getByText('4 / 700 PLN')).toBeTruthy()
    expect(screen.getByText('5 / 321,5 PLN')).toBeTruthy()
    expect(screen.getByText('15 / 4321,99 PLN')).toBeTruthy()
  })

  it('derives the unpaid document count when a legacy reload omits unpaidCount', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoices,
      total: 1,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      grossAmountTotal: 500,
      unpaidAmountTotal: 500,
      paymentAging: {
        OVERDUE: { count: 2, grossAmount: 200 },
        DUE_0_7: { count: 1, grossAmount: 100 },
        DUE_8_14: { count: 0, grossAmount: 0 },
        DUE_15_30: { count: 1, grossAmount: 100 },
        LATER: { count: 2, grossAmount: 75 },
        MISSING_DUE_DATE: { count: 1, grossAmount: 25 },
      },
      counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    await user.click(screen.getByRole('button', { name: /Kwota/i }))

    expect(await screen.findByText('7 / 500 PLN')).toBeTruthy()
  })

  it('shows nominal currencies and uncertainty and preserves that metadata after a reload', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoices,
      total: 1,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      grossAmountTotal: 120,
      grossAmountSummary: {
        plnAmount: 120,
        unconvertedCount: 1,
        unconvertedByCurrency: [{ currency: 'GBP', amount: 30, count: 1 }],
      },
      unpaidAmountTotal: 120,
      unpaidAmountSummary: {
        plnAmount: 120,
        unconvertedCount: 1,
        unconvertedByCurrency: [{ currency: 'GBP', amount: 30, count: 1 }],
      },
      unpaidCount: 2,
      uncertainPaymentCount: 1,
      paymentAging: {
        OVERDUE: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
        DUE_0_7: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
        DUE_8_14: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
        DUE_15_30: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
        LATER: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
        MISSING_DUE_DATE: { count: 2, grossAmount: 120, plnAmount: 120, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'GBP', amount: 30, count: 1 }] },
      },
      counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
    })))

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={218}
        initialGrossAmountSummary={{ plnAmount: 218, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }] }}
        initialUnpaidAmountTotal={218}
        initialUnpaidAmountSummary={{ plnAmount: 218, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }] }}
        initialUnpaidCount={4}
        initialUncertainPaymentCount={2}
        initialPaymentAging={{
          OVERDUE: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
          DUE_0_7: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
          DUE_8_14: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
          DUE_15_30: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
          LATER: { count: 0, grossAmount: 0, plnAmount: 0, unconvertedCount: 0, unconvertedByCurrency: [] },
          MISSING_DUE_DATE: { count: 4, grossAmount: 218, plnAmount: 218, unconvertedCount: 1, unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }] },
        }}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
      />
    )

    expect(screen.getAllByText('Bez przeliczenia: 1 dokument').length).toBeGreaterThan(0)
    expect(screen.getAllByText('20 EUR · 1 dokument').length).toBeGreaterThan(0)
    expect(screen.getByText('Do wyjaśnienia: 2 dokumenty — płatność „częściowo zapłacona” albo „nieustalona”.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Kwota/i }))

    expect(await screen.findAllByText('30 GBP · 1 dokument')).not.toHaveLength(0)
    expect(screen.queryByText('20 EUR · 1 dokument')).toBeNull()
    expect(screen.getByText('Do wyjaśnienia: 1 dokument — płatność „częściowo zapłacona” albo „nieustalona”.')).toBeTruthy()
  })

  it('shows a readable empty state when no cost tags exist', () => {
    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={[]}
      />
    )

    expect(screen.getAllByText('Brak tagów kosztowych').length).toBeGreaterThan(0)
  })

  it('opens invoice parts editor from an invoice row', async () => {
    const user = userEvent.setup()
    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    await user.click(screen.getByTitle('Rozbij fakturę'))

    expect(screen.getByText('Części faktury')).toBeTruthy()
    expect(screen.getByText('Suma części')).toBeTruthy()
  })

  it('updates the invoice row with due date returned by the XML content endpoint', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      invoiceId: 'invoice-1',
      ksefNumber: 'ksef-1',
      invoice: {
        id: 'invoice-1',
        dueDate: '2026-07-21T00:00:00.000Z',
        bankAccount: '12345678901234567890123456',
      },
      xml: `<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Fa>
    <P_2>FV/1/2026</P_2>
    <Platnosc>
      <TerminPlatnosci>
        <Termin>2026-07-21</Termin>
      </TerminPlatnosci>
    </Platnosc>
  </Fa>
</Faktura>`,
    })))

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    expect(screen.getByText('Termin: brak')).toBeTruthy()

    await user.click(screen.getByTitle('Podgląd faktury'))

    expect(await screen.findByText('Termin: 2026-07-21')).toBeTruthy()
    expect(screen.getByText('Konto: 1234 5678 9012 3456 7890 1234 56')).toBeTruthy()
  })

  it('shows linked and conflict counts alongside import and XML counts after KSeF sync', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/api/finance/ksef/sync')) {
        expect(init?.method).toBe('POST')
        return new Response(JSON.stringify({
          ok: true,
          environment: 'TEST',
          fetched: 565,
          imported: 3,
          updated: 556,
          linked: 6,
          conflicts: 2,
          mappedByRules: 0,
          xmlDetailsFetched: 14,
          xmlDetailsFailed: 551,
          ranges: 1,
          truncated: false,
        }))
      }

      return new Response(JSON.stringify({
        invoices,
        total: 1,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        grossAmountTotal: 123,
        unpaidAmountTotal: 123,
        paymentAging: {
          OVERDUE: { count: 0, grossAmount: 0 },
          DUE_0_7: { count: 0, grossAmount: 0 },
          DUE_8_14: { count: 0, grossAmount: 0 },
          DUE_15_30: { count: 0, grossAmount: 0 },
          LATER: { count: 0, grossAmount: 0 },
          MISSING_DUE_DATE: { count: 1, grossAmount: 123 },
        },
        counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
      }))
    })

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    await user.click(screen.getByRole('button', { name: 'Synchronizuj z KSeF' }))

    expect(await screen.findByText('KSeF: pobrano 565, dodano 3, zaktualizowano 556, powiązano z importem 6, wymaga rozstrzygnięcia 2, zmapowano regułami 0. XML faktur: pobrano 14, błędy 551.')).toBeTruthy()
  })

  it('uses tags instead of legacy subcategory for inline classification', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/api/finance/ksef/invoices/invoice-1')) {
        return new Response(JSON.stringify({
          invoice: {
            ...invoices[0],
            status: 'MAPPED',
            parts: [
              {
                id: 'part-1',
                label: 'FV/1/2026',
                grossAmount: 123,
                tags: [{ tagId: 'tag-goods', tag: costTagGroups[0].tags[0] }],
                allocations: [{ costCenterId: 'GLOBAL', percent: 100 }],
              },
            ],
          },
        }))
      }

      return new Response(JSON.stringify({
        invoices,
        total: 1,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        grossAmountTotal: 123,
        counts: { NEW: 0, MAPPED: 1, APPROVED: 0, IGNORED: 0 },
      }))
    })

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    expect(screen.queryByText('Podkategoria')).toBeNull()
    expect(screen.getByText('Tagi')).toBeTruthy()

    // Inline tagging is now grouped toggle chips instead of a native <select multiple>.
    const table = screen.getByRole('table')
    await user.click(within(table).getByRole('button', { name: 'Edytuj tagi' }))
    await user.click(within(table).getByRole('button', { name: 'goods' }))
    await user.click(screen.getByTitle('Zapisz klasyfikację'))

    const patchCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/finance/ksef/invoices/invoice-1'))
    expect(patchCall).toBeTruthy()
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      costCenterId: 'GLOBAL',
      tagIds: ['tag-goods'],
    })
  })

  it('creates a custom tag from the invoice row and selects it for that invoice', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/api/finance/cost-tags')) {
        expect(init?.method).toBe('POST')
        return new Response(JSON.stringify({
          tag: { id: 'tag-legal', name: 'Usługi prawne', slug: 'uslugi-prawne' },
        }), { status: 201 })
      }

      return new Response(JSON.stringify({
        invoices,
        total: 1,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        grossAmountTotal: 123,
        counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
      }))
    })

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    const table = screen.getByRole('table')
    await user.click(within(table).getByRole('button', { name: 'Edytuj tagi' }))
    await user.click(within(table).getByRole('button', { name: 'Dodaj tag do Typ wydatku' }))
    const form = within(table).getByRole('form', { name: 'Dodaj tag do Typ wydatku' })
    await user.type(within(form).getByLabelText('Nowy tag w Typ wydatku'), 'Usługi prawne')
    await user.click(within(form).getByRole('button', { name: 'Zapisz nowy tag' }))

    const newTag = await within(table).findByRole('button', { name: 'Usługi prawne' })
    expect(newTag.getAttribute('aria-pressed')).toBe('true')
    const createCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/finance/cost-tags'))
    expect(JSON.parse(String(createCall?.[1]?.body))).toEqual({
      groupSlug: 'role',
      name: 'Usługi prawne',
    })
  })

  it('uses chips instead of a select for inline cost center classification', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/api/finance/ksef/invoices/invoice-1')) {
        return new Response(JSON.stringify({
          invoice: {
            ...invoices[0],
            status: 'MAPPED',
            costCenterId: 'PUL',
            costCenter: costCenters[1],
            parts: [
              {
                id: 'part-1',
                label: 'FV/1/2026',
                grossAmount: 123,
                tags: [{ tagId: 'tag-goods', tag: costTagGroups[0].tags[0] }],
                allocations: [{ costCenterId: 'PUL', percent: 100 }],
              },
            ],
          },
        }))
      }

      return new Response(JSON.stringify({
        invoices,
        total: 1,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        grossAmountTotal: 123,
        counts: { NEW: 0, MAPPED: 1, APPROVED: 0, IGNORED: 0 },
      }))
    })

    render(
      <KsefInboxView
        initialInvoices={invoices}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    const table = screen.getByRole('table')
    expect(within(table).queryByRole('combobox')).toBeNull()

    await user.click(within(table).getByRole('button', { name: 'Puławska' }))
    await user.click(within(table).getByRole('button', { name: 'Edytuj tagi' }))
    await user.click(within(table).getByRole('button', { name: 'goods' }))
    await user.click(screen.getByTitle('Zapisz klasyfikację'))

    const patchCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/finance/ksef/invoices/invoice-1'))
    expect(patchCall).toBeTruthy()
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      costCenterId: 'PUL',
      tagIds: ['tag-goods'],
    })
  })

  it('allows an approved invoice to be removed from costs', async () => {
    const user = userEvent.setup()
    const approvedInvoice = {
      ...invoices[0],
      status: 'APPROVED' as const,
      parts: [
        {
          tags: [{ tagId: 'tag-goods', tag: costTagGroups[0].tags[0] }],
          allocations: [{ costCenterId: 'GLOBAL', percent: 100 }],
        },
      ],
    }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/api/finance/ksef/invoices/invoice-1/approve')) {
        expect(init?.method).toBe('DELETE')
        return new Response(JSON.stringify({
          invoice: {
            ...approvedInvoice,
            status: 'MAPPED',
          },
          voidedCostEvents: 1,
        }))
      }

      return new Response(JSON.stringify({
        invoices: [{ ...approvedInvoice, status: 'MAPPED' }],
        total: 1,
        page: 1,
        pageSize: 50,
        totalPages: 1,
        grossAmountTotal: 123,
        unpaidAmountTotal: 123,
        paymentAging: {
          OVERDUE: { count: 0, grossAmount: 0 },
          DUE_0_7: { count: 0, grossAmount: 0 },
          DUE_8_14: { count: 0, grossAmount: 0 },
          DUE_15_30: { count: 0, grossAmount: 0 },
          LATER: { count: 0, grossAmount: 0 },
          MISSING_DUE_DATE: { count: 1, grossAmount: 123 },
        },
        counts: { NEW: 0, MAPPED: 1, APPROVED: 0, IGNORED: 0 },
      }))
    })

    render(
      <KsefInboxView
        initialInvoices={[approvedInvoice]}
        initialTotal={1}
        initialPage={1}
        initialPageSize={50}
        initialTotalPages={1}
        initialGrossAmountTotal={123}
        initialCounts={{ NEW: 0, MAPPED: 0, APPROVED: 1, IGNORED: 0 }}
        initialRules={[]}
        costCenters={costCenters}
        subCategories={subCategories}
        costTagGroups={costTagGroups}
      />
    )

    await user.click(screen.getByTitle('Cofnij z kosztów'))

    expect(fetchMock).toHaveBeenCalledWith('/api/finance/ksef/invoices/invoice-1/approve', {
      method: 'DELETE',
    })
    expect(await screen.findByText('Faktura cofnięta z kosztów. Możesz poprawić klasyfikację i zatwierdzić ją ponownie.')).toBeTruthy()
    expect(screen.getAllByText('Zmapowana').length).toBeGreaterThan(0)
  })
})

describe('KsefInboxView payment filter from the URL', () => {
  const listResponse = () => new Response(JSON.stringify({
    invoices, total: 1, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 123,
    counts: { NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 },
  }))
  function renderInbox(initialPaymentStatus?: 'OUTSTANDING' | 'UNPAID' | 'PAID' | 'ALL') {
    render(<KsefInboxView initialInvoices={invoices} initialTotal={1} initialPaymentStatus={initialPaymentStatus}
      initialPage={1} initialPageSize={50} initialTotalPages={1} initialGrossAmountTotal={123}
      initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} costTagGroups={costTagGroups} />)
  }
  const paymentSelect = () => (screen.getByRole('option', { name: 'Wszystkie niezapłacone' }) as HTMLOptionElement).closest('select')!
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('should start with the payment filter the page read from the URL', () => {
    window.history.replaceState(null, '', '/finance/ksef?paymentStatus=OUTSTANDING')
    renderInbox('OUTSTANDING')
    expect(paymentSelect().value).toBe('OUTSTANDING')
    expect(window.location.search).toBe('?paymentStatus=OUTSTANDING')
  })

  it('should keep the URL payment filter in later list requests', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => listResponse())
    renderInbox('OUTSTANDING')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('paymentStatus=OUTSTANDING')
  })

  it('should drop the payment filter from the URL when filters are cleared', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => listResponse())
    window.history.replaceState(null, '', '/finance/ksef?paymentStatus=OUTSTANDING')
    renderInbox('OUTSTANDING')
    await user.click(screen.getByRole('button', { name: 'Wyczyść' }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).not.toContain('paymentStatus')
    // The cleared filter and the URL follow the list response, so wait for them.
    await waitFor(() => expect(paymentSelect().value).toBe('ALL'))
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('should start with the search text the page read from the URL and keep it in list requests', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => listResponse())
    window.history.replaceState(null, '', '/finance/ksef?paymentStatus=OUTSTANDING&search=5250007133')
    render(<KsefInboxView initialInvoices={invoices} initialTotal={1} initialPaymentStatus="OUTSTANDING" initialSearch="5250007133"
      initialPage={1} initialPageSize={50} initialTotalPages={1} initialGrossAmountTotal={123}
      initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} costTagGroups={costTagGroups} />)
    expect(window.location.search).toBe('?paymentStatus=OUTSTANDING&search=5250007133')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('search=5250007133')
  })

  it('should drop the search text from the URL when filters are cleared', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => listResponse())
    window.history.replaceState(null, '', '/finance/ksef?search=5250007133')
    render(<KsefInboxView initialInvoices={invoices} initialTotal={1} initialSearch="5250007133"
      initialPage={1} initialPageSize={50} initialTotalPages={1} initialGrossAmountTotal={123}
      initialCounts={{ NEW: 1, MAPPED: 0, APPROVED: 0, IGNORED: 0 }} initialRules={[]}
      costCenters={costCenters} subCategories={subCategories} costTagGroups={costTagGroups} />)
    await user.click(screen.getByRole('button', { name: 'Wyczyść' }))
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('should link the supplier in a row to the supplier card', () => {
    renderInbox()
    expect(screen.getByRole('link', { name: invoices[0].supplierName }).getAttribute('href')).toMatch(/^\/finance\/suppliers\/(nip|name)-/)
  })

  it('should write a newly applied payment filter into the URL', async () => {
    const user = userEvent.setup()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => listResponse())
    window.history.replaceState(null, '', '/finance/ksef')
    renderInbox()
    expect(paymentSelect().value).toBe('ALL')
    await user.selectOptions(paymentSelect(), 'PAID')
    await user.click(screen.getByRole('button', { name: 'Filtruj' }))
    await waitFor(() => expect(window.location.search).toBe('?paymentStatus=PAID'))
  })
})

describe('KsefInboxView owner workflow after the 2027 KSeF payment rules', () => {
  const KSEF_NUMBER = '5250007133-20261201-0200A1B2C3D4-7F'
  const centers = [{ id: 'JAG', name: 'Jagiellońska' }, { id: 'PUL', name: 'Puławska' }]
  const goodsTag = costTagGroups[0].tags[0]
  const mapped = {
    ...invoices[0], externalId: KSEF_NUMBER, source: 'KSEF', status: 'MAPPED' as const, costCenterId: 'PUL', costCenter: centers[1],
    parts: [{ tags: [{ tagId: goodsTag.id, tag: goodsTag }], allocations: [{ costCenterId: 'PUL', percent: 100 }] }],
  }
  const pulRule = {
    id: 'rule-pul', supplierNamePattern: 'Test Supplier', supplierNip: '5250007133', costCenterId: 'PUL', subCategoryId: null,
    active: true, costCenter: centers[1], subCategory: null, tags: [{ tagId: goodsTag.id, tag: goodsTag }],
  }
  type Row = Parameters<typeof KsefInboxView>[0]['initialInvoices'][number]
  const listBody = (rows: Row[]) => ({
    invoices: rows, total: rows.length, page: 1, pageSize: 50, totalPages: 1, grossAmountTotal: 123,
    counts: { NEW: 0, MAPPED: rows.length, APPROVED: 0, IGNORED: 0 },
  })
  function renderInbox(rows: Row[], rules = [pulRule], extra: Partial<Parameters<typeof KsefInboxView>[0]> = {}) {
    render(<KsefInboxView initialInvoices={rows} initialTotal={rows.length} initialPage={1} initialPageSize={50} initialTotalPages={1}
      initialGrossAmountTotal={123} initialCounts={{ NEW: 0, MAPPED: rows.length, APPROVED: 0, IGNORED: 0 }} initialRules={rules}
      costCenters={centers} subCategories={subCategories} costTagGroups={costTagGroups} {...extra} />)
  }
  const rowOf = (number: string) => within(screen.getByText(number).closest('tr')!)
  const patchBodies = (fetchMock: { mock: { calls: unknown[][] } }) => fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
    .map(([url, init]) => ({ url: String(url), body: JSON.parse(String((init as RequestInit).body)) }))

  it('should save a delivery for another showroom as an exception and leave the supplier rule alone', async () => {
    const user = userEvent.setup()
    const saved = { ...mapped, ruleMatchStatus: 'EXCEPTION', costCenterId: 'JAG', costCenter: centers[0], parts: [{ ...mapped.parts[0], allocations: [{ costCenterId: 'JAG', percent: 100 }] }] }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => init?.method === 'PATCH'
      ? new Response(JSON.stringify({ invoice: saved, appliedCount: 0, ruleOutcome: 'KEPT' }))
      : new Response(JSON.stringify(listBody([saved]))))
    renderInbox([mapped])
    const row = rowOf('FV/1/2026')
    expect(row.queryByText('Wyjątek od reguły dostawcy.')).toBeNull()

    await user.click(row.getByRole('button', { name: 'Jagiellońska' }))
    expect(row.getByText('Wyjątek od reguły dostawcy.')).toBeTruthy()
    expect(row.getByText(/Reguła: Puławska\./)).toBeTruthy()
    await user.click(row.getByTitle('Zapisz klasyfikację'))

    expect(patchBodies(fetchMock)).toEqual([{ url: '/api/finance/ksef/invoices/invoice-1', body: { costCenterId: 'JAG', tagIds: ['tag-goods'] } }])
    expect(await screen.findByText('Zapisano tylko dla tej faktury. Reguła dostawcy zostaje bez zmian.')).toBeTruthy()
    expect(rowOf('FV/1/2026').getByText('Wyjątek od reguły dostawcy.')).toBeTruthy()
    expect(screen.getByText('Puławska → goods')).toBeTruthy()
  })

  it('should change the supplier rule only through the explicit rule button and reload the rules', async () => {
    const user = userEvent.setup()
    const saved = { ...mapped, costCenterId: 'JAG', costCenter: centers[0], parts: [{ ...mapped.parts[0], allocations: [{ costCenterId: 'JAG', percent: 100 }] }] }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') return new Response(JSON.stringify({ invoice: saved, appliedCount: 3, ruleOutcome: 'UPDATED' }))
      if (String(url) === '/api/finance/ksef/rules') return new Response(JSON.stringify([{ ...pulRule, costCenterId: 'JAG', costCenter: centers[0] }]))
      return new Response(JSON.stringify(listBody([saved])))
    })
    renderInbox([mapped])
    const row = rowOf('FV/1/2026')
    await user.click(row.getByRole('button', { name: 'Jagiellońska' }))
    await user.click(row.getByRole('button', { name: 'Zmień regułę dostawcy' }))

    expect(patchBodies(fetchMock)[0].body).toEqual({ costCenterId: 'JAG', tagIds: ['tag-goods'], updateSupplierRule: true })
    expect(await screen.findByText(/Zmieniono regułę dostawcy.*Zmapowano też 3 oczekujących faktur/)).toBeTruthy()
    expect(await screen.findByText('Jagiellońska → goods')).toBeTruthy()
    expect(rowOf('FV/1/2026').queryByText('Wyjątek od reguły dostawcy.')).toBeNull()
  })

  it('should not call an invoice mapped by an earlier version of the rule an exception', () => {
    renderInbox([{ ...mapped, ruleMatchStatus: 'MATCHED' }], [{ ...pulRule, costCenterId: 'JAG', costCenter: centers[0] }])
    expect(rowOf('FV/1/2026').queryByText('Wyjątek od reguły dostawcy.')).toBeNull()
  })

  it('should not mention a rule for a supplier that has none', async () => {
    const user = userEvent.setup()
    renderInbox([mapped], [])
    await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Jagiellońska' }))
    expect(rowOf('FV/1/2026').queryByText('Wyjątek od reguły dostawcy.')).toBeNull()
  })

  it('should grey out an ignored invoice, drop its due-date tint and offer only restore, preview and payment', () => {
    const ignored = { ...mapped, status: 'IGNORED' as const, paymentStatus: 'UNPAID' as const, dueDate: '2020-01-01T00:00:00.000Z' }
    renderInbox([ignored])
    const tr = screen.getByText('FV/1/2026').closest('tr')!
    const row = within(tr)

    expect(tr.getAttribute('data-ignored')).toBe('true')
    expect(tr.getAttribute('data-due-urgency')).toBeNull()
    expect(screen.getByText('FV/1/2026').className).toContain('line-through')
    expect(row.getByText('Ignorowana')).toBeTruthy()
    expect(row.getByRole('button', { name: 'Przywróć' })).toBeTruthy()
    expect(row.getByRole('button', { name: 'Zapłacona' })).toBeTruthy()
    expect(row.getByTitle('Podgląd faktury')).toBeTruthy()
    expect(row.queryByRole('button', { name: 'Ignoruj' })).toBeNull()
    expect(row.queryByTitle('Zapisz klasyfikację')).toBeNull()
    expect(row.queryByTitle('Zatwierdź do kosztów')).toBeNull()
    expect((row.getByRole('button', { name: 'Puławska' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('should restore an ignored invoice through the invoice endpoint', async () => {
    const user = userEvent.setup()
    const ignored = { ...mapped, status: 'IGNORED' as const }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => init?.method === 'PATCH'
      ? new Response(JSON.stringify({ invoice: mapped, appliedCount: 0, ruleOutcome: 'NONE' }))
      : new Response(JSON.stringify(listBody([mapped]))))
    renderInbox([ignored])
    await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Przywróć' }))

    expect(patchBodies(fetchMock)).toEqual([{ url: '/api/finance/ksef/invoices/invoice-1', body: { status: 'NEW' } }])
    expect(await within(screen.getByRole('table')).findByText('Zmapowana')).toBeTruthy()
    expect(screen.getByText('FV/1/2026').closest('tr')!.getAttribute('data-ignored')).toBeNull()
  })

  it('should let the owner settle a partially paid invoice as fully paid or as unpaid', async () => {
    const user = userEvent.setup()
    const partial = { ...mapped, paymentStatus: 'PARTIAL' as const }
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => init?.method === 'PATCH'
      ? new Response(JSON.stringify({ invoice: { ...partial, paymentStatus: 'UNPAID' } }))
      : new Response(JSON.stringify(listBody([{ ...partial, paymentStatus: 'UNPAID' as const }]))))
    renderInbox([partial])
    const row = rowOf('FV/1/2026')
    expect(row.getByRole('button', { name: 'Zapłacona' })).toBeTruthy()
    await user.click(row.getByRole('button', { name: 'Niezapłacona' }))

    expect(patchBodies(fetchMock)).toEqual([{ url: '/api/finance/ksef/invoices/invoice-1/payment', body: { paymentStatus: 'UNPAID', dueDate: null } }])
    expect(await within(screen.getByRole('table')).findByText('Do zapłaty')).toBeTruthy()
    expect(rowOf('FV/1/2026').queryByRole('button', { name: 'Niezapłacona' })).toBeNull()
  })

  it('should show what is left on a partly paid invoice with a recorded amount, without the unpaid shortcut', () => {
    renderInbox([{ ...mapped, paymentStatus: 'PARTIAL' as const, grossAmount: 1000, settledAmount: 400 }])
    const row = rowOf('FV/1/2026')
    expect(row.getByText('Pozostało 600 PLN')).toBeTruthy()
    expect(row.queryByRole('button', { name: 'Niezapłacona' })).toBeNull()
    expect(row.getByRole('button', { name: 'Zapłacona' })).toBeTruthy()
  })

  it('should give the transfer what is left when a partly paid invoice is ticked', async () => {
    const user = userEvent.setup()
    renderInbox([{ ...mapped, paymentStatus: 'PARTIAL' as const, grossAmount: 1000, settledAmount: 400 }])
    await user.click(screen.getByLabelText('Zaznacz fakturę FV/1/2026'))
    expect(screen.getByRole('button', { name: 'Kopiuj kwotę pozostałą do przelewu' }).textContent).toMatch(/600,00 PLN/)
  })

  it('should not offer the unpaid shortcut for an ordinary unpaid invoice', () => {
    renderInbox([{ ...mapped, paymentStatus: 'UNPAID' as const }])
    expect(rowOf('FV/1/2026').queryByRole('button', { name: 'Niezapłacona' })).toBeNull()
  })

  it('should list the documents behind the uncertain-payment note on request', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ ...listBody([mapped]), uncertainPaymentCount: 1 })))
    renderInbox([mapped], [pulRule], { initialUncertainPaymentCount: 1 })
    await user.click(screen.getByRole('button', { name: 'Pokaż te dokumenty' }))

    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('paymentStatus=UNCERTAIN')
    expect(await screen.findByText(/Do wyjaśnienia: 1 dokument/)).toBeTruthy()
    expect((screen.getByRole('option', { name: 'Do wyjaśnienia (częściowo / nieustalona)' }) as HTMLOptionElement).selected).toBe(true)
    expect(screen.queryByRole('button', { name: 'Pokaż te dokumenty' })).toBeNull()
    window.history.replaceState(null, '', '/')
  })

  it('should copy the KSeF number of a KSeF invoice for the transfer title', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderInbox([mapped])
    await user.click(rowOf('FV/1/2026').getByRole('button', { name: /Kopiuj numer KSeF faktury FV\/1\/2026/ }))
    expect(writeText).toHaveBeenCalledWith(KSEF_NUMBER)
  })

  it('should not offer a KSeF number for a document that does not come from KSeF', () => {
    renderInbox([{ ...mapped, externalId: 'subiekt:30', source: 'SUBIEKT' }])
    expect(rowOf('FV/1/2026').queryByRole('button', { name: /Kopiuj numer KSeF/ })).toBeNull()
  })

  describe('paying from a cash account', () => {
    const accounts = [
      { id: 'till', name: 'Gotówka', currency: 'PLN', type: 'cash', balance: 300 },
      { id: 'nest', name: 'Nest Bank', currency: 'PLN', type: 'bank', balance: 50000 },
      { id: 'mbank', name: 'mBank', currency: 'PLN', type: 'bank', balance: 10000 },
    ]
    const unpaid = { ...mapped, paymentStatus: 'UNPAID' as const }
    const paid = { ...mapped, paymentStatus: 'PAID' as const }
    const accountSelect = () => screen.getByLabelText('Konto, z którego idą płatności') as HTMLSelectElement
    const paymentFetch = (response: Record<string, unknown>, rows: Row[]) => vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => init?.method === 'PATCH' || init?.method === 'POST'
      ? new Response(JSON.stringify(response))
      : new Response(JSON.stringify(listBody(rows))))

    it('should pay from the first bank account by default and show the new balance', async () => {
      const user = userEvent.setup()
      const fetchMock = paymentFetch({ invoice: paid, balanceChange: { accountId: 'nest', accountName: 'Nest Bank', currency: 'PLN', amount: 123, newBalance: 49877 }, balanceSkipped: null }, [paid])
      renderInbox([unpaid], [pulRule], { paymentAccounts: accounts })
      expect(accountSelect().value).toBe('nest')
      await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Zapłacona' }))

      expect(patchBodies(fetchMock)[0]).toEqual({ url: '/api/finance/ksef/invoices/invoice-1/payment', body: { paymentStatus: 'PAID', dueDate: null, accountId: 'nest' } })
      expect(await screen.findByText(/Zapłacono z konta Nest Bank: −123,00 PLN\. Saldo konta: 49.877,00 PLN\./)).toBeTruthy()
      expect(screen.getByRole('option', { name: /Nest Bank · 49.877,00 PLN/ })).toBeTruthy()
    })

    it('should pay from the account the owner picked', async () => {
      const user = userEvent.setup()
      const fetchMock = paymentFetch({ invoice: paid, balanceChange: null, balanceSkipped: null }, [paid])
      renderInbox([unpaid], [pulRule], { paymentAccounts: accounts })
      await user.selectOptions(accountSelect(), 'mbank')
      await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Zapłacona' }))
      expect(patchBodies(fetchMock)[0].body.accountId).toBe('mbank')
    })

    it('should leave balances alone when the owner picks no account', async () => {
      const user = userEvent.setup()
      const fetchMock = paymentFetch({ invoice: paid, balanceChange: null, balanceSkipped: null }, [paid])
      renderInbox([unpaid], [pulRule], { paymentAccounts: accounts })
      await user.selectOptions(accountSelect(), 'Nie pomniejszaj salda')
      await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Zapłacona' }))
      expect(patchBodies(fetchMock)[0].body).toEqual({ paymentStatus: 'PAID', dueDate: null })
    })

    it('should not name an account when a payment is undone and should report the returned money', async () => {
      const user = userEvent.setup()
      const fetchMock = paymentFetch({ invoice: unpaid, balanceChange: { accountId: 'nest', accountName: 'Nest Bank', currency: 'PLN', amount: -123, newBalance: 50000 }, balanceSkipped: null }, [unpaid])
      renderInbox([paid], [pulRule], { paymentAccounts: accounts })
      await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Cofnij płatność' }))

      expect(patchBodies(fetchMock)[0].body).toEqual({ paymentStatus: 'UNPAID', dueDate: null })
      expect(await screen.findByText(/Cofnięto płatność — 123,00 PLN wróciło na konto Nest Bank/)).toBeTruthy()
    })

    it('should explain when a payment left the balance unchanged', async () => {
      const user = userEvent.setup()
      paymentFetch({ invoice: paid, balanceChange: null, balanceSkipped: 'PARTIAL' }, [paid])
      renderInbox([{ ...mapped, paymentStatus: 'PARTIAL' as const }], [pulRule], { paymentAccounts: accounts })
      await user.click(rowOf('FV/1/2026').getByRole('button', { name: 'Zapłacona' }))
      expect(await screen.findByText(/Faktura była częściowo zapłacona, więc saldo konta zostało bez zmian/)).toBeTruthy()
    })

    it('should send the chosen account with a bulk payment and report what left it', async () => {
      const user = userEvent.setup()
      const fetchMock = paymentFetch({
        results: [{ id: 'invoice-1', outcome: 'paid' }], paidAt: '2026-12-29T11:00:00Z',
        balance: { accountId: 'nest', accountName: 'Nest Bank', currency: 'PLN', amount: 123, newBalance: 49877, skipped: { PARTIAL: 0, CURRENCY: 0 } },
      }, [paid])
      renderInbox([unpaid], [pulRule], { paymentAccounts: accounts })
      await user.click(screen.getByLabelText('Zaznacz fakturę FV/1/2026'))
      await user.click(screen.getByRole('button', { name: 'Oznacz jako zapłacone (1)' }))

      const bulkCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/bulk-payment'))!
      expect(JSON.parse(String(bulkCall[1]!.body))).toMatchObject({ invoiceIds: ['invoice-1'], accountId: 'nest' })
      expect(await screen.findByText(/Z konta Nest Bank zeszło 123,00 PLN, saldo: 49.877,00 PLN\./)).toBeTruthy()
    })

    it('should warn about a back-dated payment that may already be in the balance', async () => {
      const user = userEvent.setup()
      renderInbox([unpaid], [pulRule], { paymentAccounts: accounts })
      expect(screen.getByText('Oznaczenie płatności pomniejszy saldo konta Nest Bank.')).toBeTruthy()
      const date = screen.getByLabelText('Data płatności grupowej')
      await user.clear(date)
      await user.type(date, '2020-01-15')
      expect(screen.getByText(/Płatność z datą wsteczną: jeśli saldo konta Nest Bank wpisano już po tym przelewie/)).toBeTruthy()
    })

    it('should not show the account choice when there is no account to pay from', () => {
      renderInbox([unpaid])
      expect(screen.queryByLabelText('Konto, z którego idą płatności')).toBeNull()
    })
  })
})
