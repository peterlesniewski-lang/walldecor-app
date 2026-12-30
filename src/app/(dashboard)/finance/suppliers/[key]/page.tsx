import { getServerSession } from 'next-auth'
import { notFound, redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { SUPPLIER_LEDGER_SELECT, buildSupplierLedger, supplierKeyOf, type LedgerDocument } from '@/lib/finance/supplier-ledger'
import { SupplierCardView, type SupplierCardDocument } from '@/components/shared/supplier-card-view'
import { PAYMENT_ACCOUNT_WHERE } from '@/lib/finance/invoice-payment-account'

const toCardDocument = (document: LedgerDocument): SupplierCardDocument => ({
  ...document,
  issueDate: document.issueDate.toISOString(),
  dueDate: document.dueDate?.toISOString() ?? null,
  paidAt: document.paidAt?.toISOString() ?? null,
})

export default async function SupplierCardPage({ params }: { params: Promise<{ key: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  if (session.user.role !== 'ADMIN') redirect('/finance')

  const key = decodeURIComponent((await params).key)
  // Tax ids are stored as typed ("PL 526-587-76-35"), so the supplier is matched in code,
  // with the same key the list uses.
  const [allInvoices, accounts, paymentAccounts] = await Promise.all([
    prisma.ksefInvoice.findMany({ select: SUPPLIER_LEDGER_SELECT }),
    prisma.cashAccount.findMany({ select: { id: true, name: true, currency: true } }),
    prisma.cashAccount.findMany({ where: PAYMENT_ACCOUNT_WHERE, orderBy: { order: 'asc' }, select: { id: true, name: true, currency: true, type: true, balance: true } }),
  ])
  const invoices = allInvoices.filter((invoice) => supplierKeyOf(invoice) === key)
  if (invoices.length === 0) notFound()

  const settlements = await prisma.invoiceSettlement.findMany({
    where: { invoiceId: { in: invoices.map((invoice) => invoice.id) } },
    select: { id: true, invoiceId: true, kind: true, amount: true, settledAt: true, creditInvoiceId: true, accountId: true, accountAmount: true },
  })
  const now = new Date()
  const ledger = buildSupplierLedger(invoices, new Map(accounts.map((account) => [account.id, account])), now, settlements)
  return (
    <SupplierCardView
      name={ledger.summary.name}
      taxId={ledger.summary.taxId}
      inboxSearch={ledger.summary.inboxSearch}
      documentCount={ledger.summary.documentCount}
      owed={ledger.summary.owed}
      overdue={ledger.summary.overdue}
      uncertainCount={ledger.summary.uncertainCount}
      paidThisYear={ledger.paidThisYear}
      year={new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric' }).format(now)}
      open={ledger.open.map(toCardDocument)}
      payments={ledger.payments.map((payment) => ({ ...payment, paidAt: payment.paidAt?.toISOString() ?? null, dueDate: payment.dueDate?.toISOString() ?? null }))}
      documents={ledger.documents.map(toCardDocument)}
      accounts={paymentAccounts}
    />
  )
}
