import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import type { PaymentAgingBucket } from '@/lib/finance/cost-control'
import { sortCostTagGroupsForDisplay } from '@/lib/finance/cost-tags'
import { summarizeInvoicePayments } from '@/lib/finance/invoice-money'
import { isActiveInvoiceMoneyRow } from '@/lib/finance/invoice-money-scope'
import { ksefPaymentFilterWhere, ksefSearchWhere } from '@/lib/finance/supplier-liabilities'
import { parseKsefPaymentFilter, parseKsefSearch } from '@/lib/validations/ksef-inbox'
import { PAYMENT_ACCOUNT_WHERE } from '@/lib/finance/invoice-payment-account'
import { KsefInboxView, type KsefPaymentStatus, type KsefStatus } from '@/components/shared/ksef-inbox-view'
import { SubiektPurchasesPanel } from '@/components/shared/subiekt-purchases-panel'
import { readSubiektBridgeConfig } from '@/lib/finance/subiekt-bridge-client'
import { SUBIEKT_PURCHASE_KEYS } from '@/lib/finance/subiekt-purchases'
import { INVOICE_IMPORT_LIST_SELECT, invoiceImportListSummary } from '@/lib/invoice-import/invoice-list-ksef-summary'

const INITIAL_PAGE = 1
const INITIAL_PAGE_SIZE = 50 as const
const PAYMENT_AGING_BUCKETS: PaymentAgingBucket[] = ['OVERDUE', 'DUE_0_7', 'DUE_8_14', 'DUE_15_30', 'LATER', 'MISSING_DUE_DATE']

interface KsefInboxSearchParams {
  paymentStatus?: string | string[]
  search?: string | string[]
}

export default async function KsefInboxPage({ searchParams }: { searchParams?: Promise<KsefInboxSearchParams> }) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  if (session.user.role !== 'ADMIN') redirect('/finance')

  // The payment filter and the search text are read from the URL (the dashboard liabilities
  // link, a supplier card). An invalid value means no filter, never an error.
  const query = await searchParams
  const paymentFilter = parseKsefPaymentFilter(query?.paymentStatus)
  const search = parseKsefSearch(query?.search)
  const conditions = [...(paymentFilter ? [ksefPaymentFilterWhere(paymentFilter)] : []), ...(search ? [ksefSearchWhere(search)] : [])]
  const where = conditions.length > 0 ? { AND: conditions } : undefined

  const [invoices, total, amountRows, statusCounts, rules, costCenters, subCategories, costTagGroups, paymentAccounts] = await Promise.all([
    prisma.ksefInvoice.findMany({
      where,
      include: {
        invoiceImportDraft: { select: INVOICE_IMPORT_LIST_SELECT },
        costCenter: true,
        subCategory: { include: { category: true } },
        parts: {
          include: {
            tags: { include: { tag: true } },
            allocations: true,
          },
          orderBy: { order: 'asc' },
        },
      },
      orderBy: [{ issueDate: 'desc' }, { invoiceNumber: 'asc' }, { status: 'asc' }],
      skip: (INITIAL_PAGE - 1) * INITIAL_PAGE_SIZE,
      take: INITIAL_PAGE_SIZE,
    }),
    prisma.ksefInvoice.count({ where }),
    prisma.ksefInvoice.findMany({
      where,
      select: {
        currency: true,
        grossAmount: true,
        reportingGrossAmount: true,
        paymentStatus: true,
        settledAmount: true,
        status: true,
        dueDate: true,
        documentStatus: true,
        invoiceImportDraft: { select: { state: true } },
      },
    }),
    prisma.ksefInvoice.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.ksefSupplierRule.findMany({
      include: {
        costCenter: true,
        subCategory: { include: { category: true } },
        tags: { include: { tag: true } },
      },
      orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
    }),
    prisma.costCenter.findMany({
      where: { id: { in: ['JAG', 'PUL', 'GLOBAL'] } },
      orderBy: { id: 'asc' },
    }),
    prisma.subCategory.findMany({
      include: { category: true },
      orderBy: [{ category: { order: 'asc' } }, { order: 'asc' }],
    }),
    prisma.costTagGroup.findMany({
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
      include: {
        tags: {
          where: { active: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, slug: true },
        },
      },
    }),
    // Accounts a payment can be taken from, in dashboard order (the first bank account is the default).
    prisma.cashAccount.findMany({
      where: PAYMENT_ACCOUNT_WHERE,
      orderBy: { order: 'asc' },
      select: { id: true, name: true, currency: true, type: true, balance: true },
    }),
  ])
  const subiektConfigured = readSubiektBridgeConfig() !== null
  const subiektSettings = subiektConfigured
    ? await prisma.appSetting.findMany({ where: { key: { in: [SUBIEKT_PURCHASE_KEYS.lastImportAt, SUBIEKT_PURCHASE_KEYS.lastImportMessage] } } })
    : []
  const subiektSetting = (key: string) => subiektSettings.find((row) => row.key === key)?.value ?? null
  const counts: Record<KsefStatus, number> = { NEW: 0, MAPPED: 0, APPROVED: 0, IGNORED: 0 }
  for (const row of statusCounts) {
    counts[row.status as KsefStatus] = row._count._all
  }
  const paymentSummary = summarizeInvoicePayments(amountRows.filter(isActiveInvoiceMoneyRow))
  const paymentAging = Object.fromEntries(PAYMENT_AGING_BUCKETS.map((bucket) => [bucket, {
    ...paymentSummary.paymentAging[bucket],
    grossAmount: paymentSummary.paymentAging[bucket].plnAmount,
  }])) as Record<PaymentAgingBucket, typeof paymentSummary.paymentAging[PaymentAgingBucket] & { grossAmount: number }>

  const inbox = (
    <KsefInboxView
      initialInvoices={invoices.map((invoice) => ({
        ...invoice,
        invoiceImportDraft: invoiceImportListSummary(invoice.invoiceImportDraft),
        status: invoice.status as KsefStatus,
        paymentStatus: invoice.paymentStatus as KsefPaymentStatus,
        issueDate: invoice.issueDate.toISOString(),
        paidAt: invoice.paidAt?.toISOString() ?? null,
        dueDate: invoice.dueDate?.toISOString() ?? null,
        convertedAt: invoice.convertedAt?.toISOString() ?? null,
        createdAt: invoice.createdAt.toISOString(),
        updatedAt: invoice.updatedAt.toISOString(),
      }))}
      initialTotal={total}
      initialPaymentStatus={paymentFilter ?? 'ALL'}
      initialSearch={search ?? ''}
      initialGrossAmountTotal={paymentSummary.gross.plnAmount}
      initialGrossAmountSummary={paymentSummary.gross}
      initialUnpaidAmountTotal={paymentSummary.unpaid.plnAmount}
      initialUnpaidAmountSummary={paymentSummary.unpaid}
      initialUnpaidCount={paymentSummary.unpaidCount}
      initialUncertainPaymentCount={paymentSummary.uncertainPaymentCount}
      initialPaymentAging={paymentAging}
      initialPage={INITIAL_PAGE}
      initialPageSize={INITIAL_PAGE_SIZE}
      initialTotalPages={Math.max(1, Math.ceil(total / INITIAL_PAGE_SIZE))}
      initialCounts={counts}
      paymentAccounts={paymentAccounts}
      initialRules={rules.map((rule) => ({
        ...rule,
        createdAt: rule.createdAt.toISOString(),
        updatedAt: rule.updatedAt.toISOString(),
      }))}
      costCenters={costCenters}
      subCategories={subCategories}
      costTagGroups={sortCostTagGroupsForDisplay(costTagGroups.map((group) => ({
        id: group.id,
        name: group.name,
        slug: group.slug,
        tags: group.tags,
      })))}
    />
  )
  // Without the Subiekt bridge the page stays exactly the inbox view.
  if (!subiektConfigured) return inbox
  return (
    <>
      <SubiektPurchasesPanel
        lastImportAt={subiektSetting(SUBIEKT_PURCHASE_KEYS.lastImportAt)}
        lastImportMessage={subiektSetting(SUBIEKT_PURCHASE_KEYS.lastImportMessage)}
      />
      {inbox}
    </>
  )
}
