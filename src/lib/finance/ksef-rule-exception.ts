import { normalizeSupplierNip } from '@/lib/finance/ksef-inbox'

/** The supplier rule fields that decide where a new invoice of that supplier lands. */
export interface SupplierRuleClassification {
  supplierNip: string | null
  active: boolean
  costCenterId: string
  tags?: Array<{ tagId?: string; tag?: { id: string } | null }>
}

export interface InvoiceClassification {
  costCenterId: string
  tagIds: string[]
}

/**
 * The rule that saving an invoice's classification would touch: the active rule with the
 * supplier's NIP. Rules matched only by a name pattern are never rewritten from an invoice
 * row, so they are not reported here.
 */
export function supplierRuleForNip<Rule extends SupplierRuleClassification>(
  rules: readonly Rule[],
  supplierNip: string | null | undefined
): Rule | null {
  const nip = normalizeSupplierNip(supplierNip)
  if (!nip) return null
  return rules.find((rule) => rule.active && normalizeSupplierNip(rule.supplierNip) === nip) ?? null
}

export function supplierRuleTagIds(rule: SupplierRuleClassification): string[] {
  return (rule.tags ?? []).flatMap((entry) => entry.tagId ? [entry.tagId] : entry.tag ? [entry.tag.id] : [])
}

export interface RuleDifference {
  costCenter: boolean
  tags: boolean
}

/**
 * How one invoice's classification departs from its supplier's rule, or null when it follows
 * the rule. A rule without tags (legacy subcategory rule) is compared by cost centre only.
 */
export function differenceFromSupplierRule(
  rule: SupplierRuleClassification,
  classification: InvoiceClassification
): RuleDifference | null {
  const ruleTags = new Set(supplierRuleTagIds(rule))
  const invoiceTags = new Set(classification.tagIds)
  const costCenter = rule.costCenterId !== classification.costCenterId
  const tags = ruleTags.size > 0
    && (ruleTags.size !== invoiceTags.size || [...ruleTags].some((tagId) => !invoiceTags.has(tagId)))
  return costCenter || tags ? { costCenter, tags } : null
}
