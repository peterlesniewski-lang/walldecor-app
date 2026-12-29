import { describe, expect, it } from 'vitest'
import { differenceFromSupplierRule, supplierRuleForNip } from '@/lib/finance/ksef-rule-exception'

const rule = { id: 'rule-pul', supplierNip: '5250007133', active: true, costCenterId: 'PUL', tags: [{ tagId: 'tag-goods' }] }

describe('supplierRuleForNip', () => {
  it('should find the active rule of the supplier by NIP, ignoring formatting', () => {
    expect(supplierRuleForNip([rule], '525-000-71-33')?.id).toBe('rule-pul')
  })

  it('should skip an inactive rule', () => {
    expect(supplierRuleForNip([{ ...rule, active: false }], '5250007133')).toBeNull()
  })

  it('should not match a rule of another supplier or a name-only rule', () => {
    expect(supplierRuleForNip([{ ...rule, supplierNip: '1111111111' }, { ...rule, supplierNip: null }], '5250007133')).toBeNull()
  })

  it('should return nothing for an invoice without a NIP', () => {
    expect(supplierRuleForNip([{ ...rule, supplierNip: null }], null)).toBeNull()
  })
})

describe('differenceFromSupplierRule', () => {
  it('should report no difference when the invoice follows the rule', () => {
    expect(differenceFromSupplierRule(rule, { costCenterId: 'PUL', tagIds: ['tag-goods'] })).toBeNull()
  })

  it('should report a delivery booked to another cost centre', () => {
    expect(differenceFromSupplierRule(rule, { costCenterId: 'JAG', tagIds: ['tag-goods'] })).toEqual({ costCenter: true, tags: false })
  })

  it('should report different tags on the same cost centre', () => {
    expect(differenceFromSupplierRule(rule, { costCenterId: 'PUL', tagIds: ['tag-goods', 'tag-transport'] })).toEqual({ costCenter: false, tags: true })
  })

  it('should compare a rule without tags by cost centre only', () => {
    expect(differenceFromSupplierRule({ ...rule, tags: [] }, { costCenterId: 'PUL', tagIds: ['tag-goods'] })).toBeNull()
  })

  it('should read tag ids from nested tag objects returned by the rules API', () => {
    const fromApi = { ...rule, tags: [{ tag: { id: 'tag-goods' } }] }
    expect(differenceFromSupplierRule(fromApi, { costCenterId: 'PUL', tagIds: ['tag-goods'] })).toBeNull()
  })
})
