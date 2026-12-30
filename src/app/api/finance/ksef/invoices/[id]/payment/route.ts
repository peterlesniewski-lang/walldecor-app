import { NextRequest, NextResponse } from 'next/server'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { prisma } from '@/lib/prisma'
import { KsefInvoicePaymentSchema } from '@/lib/validations/ksef-inbox'
import { withAiQueueMutation } from '@/lib/ai/queue'
import { PaymentAccountError, type BalanceChange, type PaymentDeductionSkip } from '@/lib/finance/invoice-payment-account'
import { SettlementError, settleInFull, undoAllSettlements } from '@/lib/finance/invoice-settlements'
import {
  assertLegacyInvoiceWriteAllowed,
  invoiceImportReviewRequiredResponse,
} from '@/lib/invoice-import/legacy-write-guard'

/** Undoing several payments usually returns money to one account: report it as one change. */
function mergeBalanceChanges(changes: BalanceChange[]): BalanceChange | null {
  const last = changes.at(-1)
  if (!last) return null
  const sameAccount = changes.filter((change) => change.accountId === last.accountId)
  return { ...last, amount: Math.round(sameAccount.reduce((sum, change) => sum + change.amount, 0) * 100) / 100 }
}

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

      // Settlements move only when the paid state itself changes: PAID → PAID keeps what was
      // recorded, PAID pays whatever is still open, and UNPAID takes every settlement back
      // (each payment returns to its account exactly what it took).
      const paidAt = data.paidAt ? new Date(data.paidAt) : new Date()
      let balanceChange: BalanceChange | null = null
      let balanceSkipped: PaymentDeductionSkip | null = null
      let balanceChanges: BalanceChange[] = []
      if (data.paymentStatus === 'PAID') {
        if (existing.paymentStatus !== 'PAID') {
          const settled = await settleInFull(tx, { invoiceId: id, settledAt: paidAt, accountId: data.accountId ?? null, changedBy })
          balanceChange = settled.balanceChange
          balanceSkipped = settled.balanceSkipped
          if (balanceChange) balanceChanges = [balanceChange]
        }
      } else {
        balanceChanges = await undoAllSettlements(tx, id, changedBy)
        balanceChange = mergeBalanceChanges(balanceChanges)
      }

      const invoice = await tx.ksefInvoice.update({
        where: { id },
        data: {
          paymentStatus: data.paymentStatus,
          paidAt: data.paymentStatus === 'PAID' ? paidAt : null,
          dueDate: data.dueDate ? new Date(data.dueDate) : null,
          auditLogs: {
            create: {
              action: 'payment.update',
              actorId: auth.session.user.id,
              afterJson: JSON.stringify({ ...data, balanceChanges }),
            },
          },
        },
        include: {
          costCenter: true,
          subCategory: { include: { category: true } },
          supplierRule: true,
        },
      })
      return { invoice, balanceChange, balanceSkipped, balanceChanges }
    })

    if (!outcome) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
    return NextResponse.json(outcome)
  } catch (error) {
    if (error instanceof PaymentAccountError || error instanceof SettlementError) return NextResponse.json({ error: error.message }, { status: 409 })
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
