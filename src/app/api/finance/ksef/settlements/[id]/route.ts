import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { withAiQueueMutation } from '@/lib/ai/queue'
import { PaymentAccountError } from '@/lib/finance/invoice-payment-account'
import { SettlementError, undoSettlement } from '@/lib/finance/invoice-settlements'
import { assertLegacyInvoiceBatchWriteAllowed, invoiceImportReviewRequiredResponse } from '@/lib/invoice-import/legacy-write-guard'

/** Takes one settlement back: the document is open again and a payment returns to its account. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const { id } = await params
  const changedBy = auth.session.user.name ?? auth.session.user.email ?? 'unknown'
  try {
    const result = await withAiQueueMutation(prisma, () => new Date(), async (tx) => {
      const existing = await tx.invoiceSettlement.findUnique({ where: { id }, select: { invoiceId: true, creditInvoiceId: true } })
      if (!existing) return null
      await assertLegacyInvoiceBatchWriteAllowed(tx, [existing.invoiceId, ...(existing.creditInvoiceId ? [existing.creditInvoiceId] : [])])
      const undone = await undoSettlement(tx, id, changedBy)
      await tx.costAuditLog.create({
        data: {
          invoiceId: existing.invoiceId, action: 'settlement.undo', actorId: auth.session.user.id,
          beforeJson: JSON.stringify(undone.settlement), afterJson: JSON.stringify({ balanceChange: undone.balanceChange }),
        },
      })
      return { balanceChange: undone.balanceChange }
    })
    if (!result) return NextResponse.json({ error: 'To rozliczenie już nie istnieje. Odśwież stronę.' }, { status: 404 })
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof SettlementError || error instanceof PaymentAccountError) return NextResponse.json({ error: error.message }, { status: 409 })
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
