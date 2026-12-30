import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { SUPPLIER_LEDGER_SELECT, summarizeSuppliers } from '@/lib/finance/supplier-ledger'
import { SupplierListView } from '@/components/shared/supplier-list-view'

export default async function SuppliersPage() {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  if (session.user.role !== 'ADMIN') redirect('/finance')

  const invoices = await prisma.ksefInvoice.findMany({ select: SUPPLIER_LEDGER_SELECT })
  return (
    <SupplierListView
      suppliers={summarizeSuppliers(invoices).map((supplier) => ({
        ...supplier,
        lastIssueDate: supplier.lastIssueDate.toISOString(),
        lastPaidAt: supplier.lastPaidAt?.toISOString() ?? null,
      }))}
    />
  )
}
