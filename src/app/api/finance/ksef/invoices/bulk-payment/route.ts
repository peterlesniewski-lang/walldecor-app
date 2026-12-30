import { NextRequest, NextResponse } from 'next/server'
import { fromZonedTime } from 'date-fns-tz'
import { prisma } from '@/lib/prisma'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { KsefBulkPaymentSchema } from '@/lib/validations/ksef-inbox'
import type { BulkPaymentResult } from '@/lib/finance/ksef-selection'
import { withAiQueueMutation } from '@/lib/ai/queue'
import {
  PaymentAccountError,
  chargeInvoicePayment,
  requirePaymentAccount,
  type BalanceChange,
  type PaymentDeductionSkip,
} from '@/lib/finance/invoice-payment-account'
import {
  assertLegacyInvoiceBatchWriteAllowed,
  invoiceImportReviewRequiredResponse,
} from '@/lib/invoice-import/legacy-write-guard'

export async function POST(req: NextRequest) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = KsefBulkPaymentSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Wybierz od 1 do 200 faktur i poprawną datę płatności.' }, { status: 400 })
  }

  // Date-only input is interpreted in the business timezone, not the server timezone.
  const paidAt = fromZonedTime(`${parsed.data.paidDate}T12:00:00`, 'Europe/Warsaw')
  const invoiceIds = [...new Set(parsed.data.invoiceIds)]
  const accountId = parsed.data.accountId ?? null
  const changedBy = auth.session.user.name ?? auth.session.user.email ?? 'unknown'
  try {
    const { results, balance } = await withAiQueueMutation(prisma, () => new Date(), async (tx) => {
      // Hold the writer reservation across the complete preflight and batch so
      // an imported row cannot appear after an earlier legacy row was changed.
      await assertLegacyInvoiceBatchWriteAllowed(tx, invoiceIds)
      // An account that cannot pay invoices stops the whole batch before any invoice changes.
      if (accountId) await requirePaymentAccount(tx, accountId)
      const batchResults: BulkPaymentResult[] = []
      // What the batch took from the account in total, and how many invoices left it untouched.
      let lastChange: BalanceChange | null = null
      let deducted = 0
      const skipped: Record<PaymentDeductionSkip, number> = { PARTIAL: 0, CURRENCY: 0 }

      for (const [index, id] of invoiceIds.entries()) {
        const invoice = await tx.ksefInvoice.findUnique({ where: { id } })
        if (!invoice) {
          batchResults.push({ id, outcome: 'failed', error: 'Faktura nie istnieje.' })
          continue
        }
        if (invoice.paymentStatus === 'PAID') {
          batchResults.push({ id, outcome: 'already_paid' })
          continue
        }
        if (invoice.documentStatus === 'CANCELLED') {
          batchResults.push({ id, outcome: 'failed', error: 'Faktura jest anulowana.' })
          continue
        }

        // Keep per-invoice partial success while the imported preflight remains
        // atomic for the complete batch.
        const savepoint = `bulk_payment_${index}`
        await tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`)
        try {
          // Inside the savepoint: a failed invoice also takes its balance change back.
          const charge = accountId ? await chargeInvoicePayment(tx, invoice, accountId, changedBy) : null
          const updated = await tx.ksefInvoice.updateMany({
            where: {
              id,
              paymentStatus: { not: 'PAID' },
              updatedAt: invoice.updatedAt,
              invoiceImportDraft: { is: null },
            },
            data: { paymentStatus: 'PAID', paidAt, ...(charge && 'invoiceData' in charge ? charge.invoiceData : {}) },
          })
          if (updated.count !== 1) {
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`)
            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`)
            batchResults.push({
              id,
              outcome: 'failed',
              error: 'Faktura zmieniła się w trakcie operacji. Odśwież listę.',
            })
            continue
          }
          await tx.costAuditLog.create({
            data: {
              invoiceId: id,
              action: 'payment.bulk-paid',
              actorId: auth.session.user.id,
              beforeJson: JSON.stringify({ paymentStatus: invoice.paymentStatus, paidAt: invoice.paidAt }),
              afterJson: JSON.stringify({
                paymentStatus: 'PAID', paidAt: paidAt.toISOString(),
                ...(charge && 'change' in charge ? { balanceChange: charge.change } : {}),
              }),
            },
          })
          await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`)
          if (charge && 'change' in charge) {
            lastChange = charge.change
            deducted = Math.round((deducted + charge.change.amount) * 100) / 100
          } else if (charge) {
            skipped[charge.skipped] += 1
          }
          batchResults.push({ id, outcome: 'paid' })
        } catch {
          await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`)
          await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`)
          batchResults.push({
            id,
            outcome: 'failed',
            error: 'Nie udało się zapisać płatności. Spróbuj ponownie.',
          })
        }
      }
      const change = lastChange as BalanceChange | null
      return {
        results: batchResults,
        balance: accountId
          ? {
              accountId,
              accountName: change?.accountName ?? null,
              currency: change?.currency ?? null,
              amount: deducted,
              newBalance: change?.newBalance ?? null,
              skipped,
            }
          : null,
      }
    })
    return NextResponse.json({ results, paidAt: paidAt.toISOString(), balance })
  } catch (error) {
    if (error instanceof PaymentAccountError) return NextResponse.json({ error: error.message }, { status: 409 })
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
