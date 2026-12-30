import { NextRequest, NextResponse } from 'next/server'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { prisma } from '@/lib/prisma'
import { KsefInvoicePaymentSchema } from '@/lib/validations/ksef-inbox'
import { withAiQueueMutation } from '@/lib/ai/queue'
import {
  PaymentAccountError,
  chargeInvoicePayment,
  refundInvoicePayment,
  type BalanceChange,
  type PaymentDeductionSkip,
} from '@/lib/finance/invoice-payment-account'
import {
  assertLegacyInvoiceWriteAllowed,
  invoiceImportReviewRequiredResponse,
} from '@/lib/invoice-import/legacy-write-guard'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = KsefInvoicePaymentSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request body', details: parsed.error.flatten() }, { status: 400 })
  }

  const { id } = await params
  const data = parsed.data
  const changedBy = auth.session.user.name ?? auth.session.user.email ?? 'unknown'
  try {
    const outcome = await withAiQueueMutation(prisma, () => new Date(), async (tx) => {
      await assertLegacyInvoiceWriteAllowed(tx, id)
      const existing = await tx.ksefInvoice.findUnique({ where: { id } })
      if (!existing) return null

      // The balance moves only when the paid state itself changes: PAID → PAID keeps the
      // original payment, and undoing returns what that payment took.
      const becomesPaid = data.paymentStatus === 'PAID' && existing.paymentStatus !== 'PAID'
      const stopsBeingPaid = data.paymentStatus !== 'PAID' && existing.paymentStatus === 'PAID'
      let balanceChange: BalanceChange | null = null
      let balanceSkipped: PaymentDeductionSkip | null = null
      let paidFrom: { paidFromAccountId: string | null; paidFromAmount: number | null } | Record<string, never> = {}
      if (becomesPaid && data.accountId) {
        const charge = await chargeInvoicePayment(tx, existing, data.accountId, changedBy)
        if ('skipped' in charge) balanceSkipped = charge.skipped
        else {
          balanceChange = charge.change
          paidFrom = charge.invoiceData
        }
      } else if (stopsBeingPaid) {
        balanceChange = await refundInvoicePayment(tx, existing, changedBy)
        paidFrom = { paidFromAccountId: null, paidFromAmount: null }
      }

      const invoice = await tx.ksefInvoice.update({
        where: { id },
        data: {
          paymentStatus: data.paymentStatus,
          paidAt: data.paymentStatus === 'PAID' ? (data.paidAt ? new Date(data.paidAt) : new Date()) : null,
          dueDate: data.dueDate ? new Date(data.dueDate) : null,
          ...paidFrom,
          auditLogs: {
            create: {
              action: 'payment.update',
              actorId: auth.session.user.id,
              afterJson: JSON.stringify({ ...data, balanceChange }),
            },
          },
        },
        include: {
          costCenter: true,
          subCategory: { include: { category: true } },
          supplierRule: true,
        },
      })
      return { invoice, balanceChange, balanceSkipped }
    })

    if (!outcome) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    return NextResponse.json(outcome)
  } catch (error) {
    if (error instanceof PaymentAccountError) return NextResponse.json({ error: error.message }, { status: 409 })
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
