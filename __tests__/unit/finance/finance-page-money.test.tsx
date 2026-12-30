import { render, screen } from '@testing-library/react'
import { getServerSession } from 'next-auth'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FinancePage from '@/app/(dashboard)/finance/page'

const prismaMock = vi.hoisted(() => ({
  revenue: { findMany: vi.fn() },
  actualEntry: { findMany: vi.fn() },
  costEvent: { findMany: vi.fn() },
  cashAccount: { findMany: vi.fn() },
  ksefInvoice: { count: vi.fn(), findMany: vi.fn() },
}))

vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }))
// Payroll employer cost has its own tests; these cover invoice and revenue data only.
vi.mock('@/lib/finance/cost-contracts-data', () => ({ loadContractCostsForMonths: vi.fn(async () => []) }))
vi.mock('@/lib/finance/employer-costs', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/finance/employer-costs')>()
  const empty = async () => ({ rows: [], missingByMonth: new Array(12).fill(0), missing: [] })
  return { ...original, loadEmployerCostsForYear: vi.fn(empty), loadEmployerCostsForMonths: vi.fn(empty) }
})
vi.mock('next-auth', () => ({
  getServerSession: vi.fn(async () => ({ user: { id: 'admin-1', role: 'ADMIN' } })),
}))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('next/navigation', () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`) } }))

describe('Finance page invoice money summaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    prismaMock.revenue.findMany.mockResolvedValue([])
    prismaMock.actualEntry.findMany.mockResolvedValue([])
    prismaMock.costEvent.findMany.mockResolvedValue([])
    prismaMock.cashAccount.findMany.mockResolvedValue([])
    prismaMock.ksefInvoice.count.mockResolvedValue(0)
    prismaMock.ksefInvoice.findMany
      .mockResolvedValueOnce([
        { currency: 'PLN', grossAmount: 100, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: null },
        { currency: 'EUR', grossAmount: 20, reportingGrossAmount: null, paymentStatus: 'UNKNOWN', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: null },
        { currency: 'USD', grossAmount: 30, reportingGrossAmount: 120, paymentStatus: 'PARTIAL', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: { state: 'APPROVED' } },
        { currency: 'EUR', grossAmount: 50, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'CANCELLED', invoiceImportDraft: null },
        { currency: 'GBP', grossAmount: 70, reportingGrossAmount: null, paymentStatus: 'UNPAID', dueDate: null, documentStatus: 'ACTIVE', invoiceImportDraft: { state: 'ARCHIVED' } },
      ])
      .mockResolvedValueOnce([
        { status: 'NEW', documentStatus: 'ACTIVE', currency: 'PLN', grossAmount: 50, reportingGrossAmount: null, invoiceImportDraft: null },
        { status: 'APPROVED', documentStatus: 'ACTIVE', currency: 'EUR', grossAmount: 10, reportingGrossAmount: null, invoiceImportDraft: null },
        { status: 'MAPPED', documentStatus: 'ACTIVE', currency: 'USD', grossAmount: 100, reportingGrossAmount: 400, invoiceImportDraft: { state: 'APPROVED' } },
        { status: 'NEW', documentStatus: 'ACTIVE', currency: 'GBP', grossAmount: 100, reportingGrossAmount: null, invoiceImportDraft: { state: 'ARCHIVED' } },
        { status: 'NEW', documentStatus: 'CANCELLED', currency: 'PLN', grossAmount: 20, reportingGrossAmount: null, invoiceImportDraft: null },
      ])
  })

  it('includes every active non-paid status and gives the health view bounded summaries', async () => {
    const view = await FinancePage({ searchParams: Promise.resolve({ year: '2026' }) })

    expect(prismaMock.ksefInvoice.count).toHaveBeenCalledWith({ where: {
      status: { in: ['NEW', 'MAPPED'] },
      invoiceImportDraft: { is: null },
    } })
    expect(prismaMock.ksefInvoice.findMany).toHaveBeenNthCalledWith(1, {
      where: { paymentStatus: { not: 'PAID' }, status: { not: 'IGNORED' } },
      select: expect.objectContaining({
        currency: true,
        paymentStatus: true,
        status: true,
        dueDate: true,
        documentStatus: true,
        invoiceImportDraft: { select: { state: true } },
      }),
    })
    expect(view.props.unpaidInvoiceAmount).toBe(220)
    expect(view.props.unpaidInvoiceSummary).toEqual({
      plnAmount: 220,
      unconvertedCount: 1,
      unconvertedByCurrency: [{ currency: 'EUR', amount: 20, count: 1 }],
    })
    expect(view.props.unpaidInvoiceCount).toBe(3)
    expect(view.props.uncertainPaymentCount).toBe(2)
    expect(view.props.unclassifiedWarningAmount).toBe(450)
    expect(view.props.unclassifiedWarningSummary).toEqual({
      plnAmount: 450,
      unconvertedCount: 1,
      unconvertedByCurrency: [{ currency: 'EUR', amount: 10, count: 1 }],
    })
  })

  it.each(['MANAGER', 'EMPLOYEE'])('sends %s percentages only, without amounts or admin queries', async (role) => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: 'staff-1', role } })
    prismaMock.revenue.findMany.mockImplementation(async ({ where }: { where: { year: number } }) =>
      where.year === 2025 ? [{ costCenterId: 'JAG', month: 12, amount: 61_234 }] : [])
    prismaMock.actualEntry.findMany.mockImplementation(async ({ where }: { where: { year: number } }) =>
      where.year === 2025 ? [{ year: 2025, costCenterId: 'JAG', month: 12, amount: 98_765, subCategory: { isFixed: true } }] : [])

    const view = await FinancePage({ searchParams: Promise.resolve({ year: '2025' }) })
    const { container } = render(view)

    expect(JSON.stringify(view.props)).not.toMatch(/61234|98765/)
    expect(container.textContent).not.toMatch(/PLN|\d{2}\s?\d{3}/)
    expect(screen.getByRole('progressbar', { name: 'JAG: pokrycie kosztów' }).getAttribute('aria-valuetext')).toBe('61% progu')
    expect(screen.queryByText('Kasa')).toBeNull()
    expect(prismaMock.cashAccount.findMany).not.toHaveBeenCalled()
    expect(prismaMock.ksefInvoice.findMany).not.toHaveBeenCalled()
  })
})
