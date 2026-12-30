import { NextRequest, NextResponse } from 'next/server'
import { fromZonedTime } from 'date-fns-tz'
import { prisma } from '@/lib/prisma'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { InvoiceSettlementSchema } from '@/lib/validations/ksef-inbox'
import { withAiQueueMutation } from '@/lib/ai/queue'
import { PaymentAccountError } from '@/lib/finance/invoice-payment-account'
import { SettlementError, recordOffset, recordPayment } from '@/lib/finance/invoice-settlements'
import { assertLegacyInvoiceBatchWriteAllowed, invoiceImportReviewRequiredResponse } from '@/lib/invoice-import/legacy-write-guard'

/**
 * Records one settlement of the invoice: a payment of part (or all) of what is open, or a
 * correction of the same supplier applied against it.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = InvoiceSettlementSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Podaj kwotę różną od zera i poprawną datę.', details: parsed.error.flatten() }, { status: 400 })
  }

  const { id } = await params
  const data = parsed.data
  // Date-only input is interpreted in the business timezone, not the server timezone.
  const settledAt = fromZonedTime(`${data.date}T12:00:00`, 'Europe/Warsaw')
  const changedBy = auth.session.user.name ?? auth.session.user.email ?? 'unknown'
  try {
    const result = await withAiQueueMutation(prisma, () => new Date(), async (tx) => {
      await assertLegacyInvoiceBatchWriteAllowed(tx, data.kind === 'OFFSET' ? [id, data.creditInvoiceId] : [id])
      if (data.kind === 'OFFSET') {
        const settlement = await recordOffset(tx, { invoiceId: id, creditInvoiceId: data.creditInvoiceId, amount: data.amount, settledAt, changedBy })
        await tx.costAuditLog.create({
          data: { invoiceId: id, action: 'settlement.offset', actorId: auth.session.user.id, afterJson: JSON.stringify({ settlementId: settlement.id, creditInvoiceId: data.creditInvoiceId, amount: settlement.amount, settledAt }) },
        })
        return { settlement, balanceChange: null, balanceSkipped: null }
      }
      const payment = await recordPayment(tx, { invoiceId: id, amount: data.amount, settledAt, accountId: data.accountId ?? null, changedBy })
      await tx.costAuditLog.create({
        data: { invoiceId: id, action: 'settlement.payment', actorId: auth.session.user.id, afterJson: JSON.stringify({ settlementId: payment.settlement.id, amount: payment.settlement.amount, settledAt, balanceChange: payment.balanceChange }) },
      })
      return payment
    })
    return NextResponse.json(result, { status: 201 })
  } catch (error) {
    if (error instanceof SettlementError || error instanceof PaymentAccountError) return NextResponse.json({ error: error.message }, { status: 409 })
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
