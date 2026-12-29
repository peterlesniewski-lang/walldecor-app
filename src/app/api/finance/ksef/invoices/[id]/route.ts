import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { KsefInvoiceUpdateSchema } from '@/lib/validations/ksef-inbox'
import { applySupplierRuleToNewInvoices } from '@/lib/finance/ksef-rule-application'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import { roundMoney } from '@/lib/finance/ksef-inbox'
import { withAiQueueMutation } from '@/lib/ai/queue'
import {
  assertLegacyInvoiceWriteAllowed,
  invoiceImportReviewRequiredResponse,
} from '@/lib/invoice-import/legacy-write-guard'
import { differenceFromSupplierRule } from '@/lib/finance/ksef-rule-exception'
import type { Prisma } from '@/generated/prisma'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireFinanceAdmin()
  if (auth.error) {
    auth.error.headers.set('Cache-Control', 'private, no-store')
    return auth.error
  }

  const { id } = await params
  const invoice = await prisma.ksefInvoice.findUnique({
    where: { id },
    select: {
      id: true, supplierName: true, supplierNip: true, invoiceNumber: true,
      issueDate: true, grossAmount: true, currency: true, status: true,
    },
  })
  const headers = { 'Cache-Control': 'private, no-store' }
  if (!invoice) return NextResponse.json({ error: 'Invoice not found' }, { status: 404, headers })
  return NextResponse.json({ invoice }, { headers })
}

async function replaceWholeInvoicePart(
  tx: Prisma.TransactionClient,
  {
    invoiceId,
    invoiceNumber,
    grossAmount,
    costCenterId,
    tagIds,
  }: {
    invoiceId: string
    invoiceNumber: string
    grossAmount: number
    costCenterId: string
    tagIds: string[]
  }
) {
  const existingParts = await tx.ksefInvoicePart.findMany({
    where: { invoiceId },
    select: { id: true },
  })
  const partIds = existingParts.map((part) => part.id)

  if (partIds.length > 0) {
    await tx.ksefInvoicePartTag.deleteMany({ where: { partId: { in: partIds } } })
    await tx.ksefInvoicePartAllocation.deleteMany({ where: { partId: { in: partIds } } })
    await tx.ksefInvoicePart.deleteMany({ where: { id: { in: partIds } } })
  }

  const part = await tx.ksefInvoicePart.create({
    data: {
      invoiceId,
      label: invoiceNumber,
      grossAmount: roundMoney(grossAmount),
      order: 0,
    },
  })

  if (tagIds.length > 0) {
    await tx.ksefInvoicePartTag.createMany({
      data: tagIds.map((tagId) => ({ partId: part.id, tagId })),
    })
  }

  await tx.ksefInvoicePartAllocation.create({
    data: {
      partId: part.id,
      costCenterId,
      percent: 100,
    },
  })
}

const INVOICE_RESPONSE_INCLUDE = {
  costCenter: true,
  subCategory: { include: { category: true } },
  supplierRule: true,
  parts: {
    include: {
      tags: { include: { tag: true } },
      allocations: true,
    },
    orderBy: { order: 'asc' },
  },
} satisfies Prisma.KsefInvoiceInclude

/**
 * What saving one invoice's classification did to the supplier rule:
 * NONE — no rule involved (no NIP or no full classification);
 * CREATED — the supplier had no rule, so this classification became one;
 * KEPT — the supplier has a rule and it stays as it was (this invoice is an exception);
 * UPDATED — the caller asked to rewrite the rule (`updateSupplierRule`).
 */
type SupplierRuleOutcome = 'NONE' | 'CREATED' | 'KEPT' | 'UPDATED'

/** An ignored invoice comes back as MAPPED when its classification survived, otherwise NEW. */
async function restoredStatus(
  tx: Prisma.TransactionClient,
  invoice: { id: string; costCenterId: string | null; subCategoryId: string | null }
) {
  if (!invoice.costCenterId) return 'NEW' as const
  if (invoice.subCategoryId) return 'MAPPED' as const
  const taggedParts = await tx.ksefInvoicePart.count({ where: { invoiceId: invoice.id, tags: { some: {} } } })
  return taggedParts > 0 ? 'MAPPED' as const : 'NEW' as const
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = KsefInvoiceUpdateSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request body', details: parsed.error.flatten() }, { status: 400 })
  }

  const { id } = await params
  const data = parsed.data
  try {
    const outcome = await withAiQueueMutation(prisma, () => new Date(), async (tx) => {
      await assertLegacyInvoiceWriteAllowed(tx, id)
      const existing = await tx.ksefInvoice.findUnique({ where: { id } })
      if (!existing) return { kind: 'error' as const, status: 404, error: 'Invoice not found' }
      if (existing.status === 'APPROVED') {
        return { kind: 'error' as const, status: 409, error: 'Zatwierdzonej faktury nie można edytować.' }
      }

      const hasTagClassification = Boolean(data.costCenterId && data.tagIds && data.tagIds.length > 0)
      const hasClassification = Boolean(data.costCenterId && data.subCategoryId) || hasTagClassification
      const restoring = existing.status === 'IGNORED' && data.status === 'NEW' && !hasClassification
      const status = restoring
        ? await restoredStatus(tx, existing)
        : data.status ?? (hasClassification ? 'MAPPED' : existing.status)

      // A full classification of a supplier with a NIP meets that supplier's rule, if any.
      const ruleInvolved = hasClassification && Boolean(existing.supplierNip) && Boolean(data.costCenterId)
      const existingRule = ruleInvolved
        ? await tx.ksefSupplierRule.findFirst({
            where: { supplierNip: existing.supplierNip, active: true },
            include: { tags: true },
          })
        : null
      // One delivery booked elsewhere must not move the supplier for good: the rule changes
      // only when the caller explicitly asks for it.
      const keepsRule = Boolean(existingRule) && !data.updateSupplierRule
      const departsFromRule = keepsRule && existingRule && data.costCenterId
        ? Boolean(differenceFromSupplierRule(existingRule, { costCenterId: data.costCenterId, tagIds: data.tagIds ?? [] }))
          || (!hasTagClassification && existingRule.subCategoryId !== data.subCategoryId)
        : false
      // EXCEPTION marks an invoice deliberately classified against its supplier's rule, so the
      // inbox can tell it from invoices mapped by an earlier version of the rule. A rule
      // conflict is left for its own resolution.
      const ruleMatch = ruleInvolved && existing.ruleMatchStatus !== 'CONFLICT'
        ? {
            ruleMatchStatus: departsFromRule ? 'EXCEPTION' : 'MATCHED',
            ...(existingRule ? { supplierRuleId: existingRule.id } : {}),
          }
        : {}

      const invoice = await tx.ksefInvoice.update({
        where: { id },
        data: {
          status,
          costCenterId: data.costCenterId,
          subCategoryId: data.subCategoryId ?? (hasTagClassification ? null : existing.subCategoryId),
          notes: data.notes,
          ...ruleMatch,
        },
        include: INVOICE_RESPONSE_INCLUDE,
      })

      if (hasTagClassification && data.costCenterId && data.tagIds) {
        await replaceWholeInvoicePart(tx, {
          invoiceId: id,
          invoiceNumber: invoice.invoiceNumber,
          grossAmount: invoice.reportingGrossAmount ?? invoice.grossAmount,
          costCenterId: data.costCenterId,
          tagIds: data.tagIds,
        })
      }
      // The parts were replaced after the update above, so read the row again for the response.
      const currentInvoice = async () => hasTagClassification
        ? await tx.ksefInvoice.findUnique({ where: { id }, include: INVOICE_RESPONSE_INCLUDE })
        : invoice
      const done = async (appliedCount: number, ruleOutcome: SupplierRuleOutcome) => ({
        kind: 'success' as const,
        result: { invoice: await currentInvoice(), appliedCount, ruleOutcome },
      })

      if (!ruleInvolved || !invoice.supplierNip || !data.costCenterId) return done(0, 'NONE')
      if (keepsRule) return done(0, 'KEPT')

      if (hasTagClassification && data.tagIds) {
        const rule = existingRule
          ? await tx.ksefSupplierRule.update({
              where: { id: existingRule.id },
              data: {
                costCenterId: data.costCenterId,
                subCategoryId: data.subCategoryId ?? null,
                tags: {
                  deleteMany: {},
                  create: data.tagIds.map((tagId) => ({ tagId })),
                },
              },
              include: { tags: true },
            })
          : await tx.ksefSupplierRule.create({
              data: {
                supplierNip: invoice.supplierNip,
                supplierNamePattern: invoice.supplierName,
                costCenterId: data.costCenterId,
                subCategoryId: data.subCategoryId ?? null,
                active: true,
                tags: { create: data.tagIds.map((tagId) => ({ tagId })) },
              },
              include: { tags: true },
            })
        return done(await applySupplierRuleToNewInvoices(tx, rule), existingRule ? 'UPDATED' : 'CREATED')
      }

      // Legacy classification by subcategory, without tags.
      if (!data.subCategoryId) return done(0, 'NONE')
      const rule = existingRule
        ? await tx.ksefSupplierRule.update({
            where: { id: existingRule.id },
            data: {
              costCenterId: data.costCenterId,
              subCategoryId: data.subCategoryId,
            },
          })
        : await tx.ksefSupplierRule.create({
            data: {
              supplierNip: invoice.supplierNip,
              supplierNamePattern: invoice.supplierName,
              costCenterId: data.costCenterId,
              subCategoryId: data.subCategoryId,
              active: true,
            },
          })
      return done(await applySupplierRuleToNewInvoices(tx, rule), existingRule ? 'UPDATED' : 'CREATED')
    })

    if (outcome.kind === 'error') {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status })
    }
    return NextResponse.json(outcome.result)
  } catch (error) {
    const conflict = invoiceImportReviewRequiredResponse(error)
    if (conflict) return conflict
    throw error
  }
}
