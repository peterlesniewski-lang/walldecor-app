import { NextRequest, NextResponse } from 'next/server'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { prisma } from '@/lib/prisma'
import { KsefInvoiceNetFillSchema } from '@/lib/validations/ksef-inbox'
import { fillMissingInvoiceNet } from '@/lib/finance/invoice-net-fill'
import { withAiQueueMutation } from '@/lib/ai/queue'
import {
  assertLegacyInvoiceWriteAllowed,
  invoiceImportReviewRequiredResponse,
} from '@/lib/invoice-import/legacy-write-guard'

/** ADMIN: fill the missing net of a PLN document, also when it is already approved into costs. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = KsefInvoiceNetFillSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Wpisz kwotę netto (i opcjonalnie VAT) nie mniejszą niż zero.' }, { status: 400 })
  }

  const { id } = await params
  try {
    const outcome = await withAiQueueMutation(prisma, () => new Date(), async (tx) => {
      await assertLegacyInvoiceWriteAllowed(tx, id)
      const result = await fillMissingInvoiceNet(tx, { invoiceId: id, ...parsed.data, actorId: auth.session.user.id })
      if (result.kind === 'error') return result
      const invoice = await tx.ksefInvoice.findUnique({
        where: { id },
        include: { costCenter: true, subCategory: { include: { category: true } }, supplierRule: true },
      })
      return { ...result, invoice }
    })
    if (outcome.kind === 'error') return NextResponse.json({ error: outcome.error }, { status: outcome.status })
    return NextResponse.json({ invoice: outcome.invoice, costEventIds: outcome.costEventIds })
  } catch (error) {
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
