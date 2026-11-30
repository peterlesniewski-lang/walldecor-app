import { describe, expect, it } from 'vitest'
import { resolveCenterRevenueNet, subiektRevenueNet } from '@/lib/finance/revenue-net'

const row = (channel: string, amount: number) => ({ channel, amount })
const cell = (channel: string, grossAmount: number, netAmount: number) => ({ channel, grossAmount, netAmount })
const basis = (netAmount: number, grossAmountSnapshot: number) => ({ netAmount, grossAmountSnapshot })

describe('net revenue of a salon from Subiekt GT', () => {
  it('should take the Subiekt net when every channel matches the saved gross to the grosz', () => {
    const resolved = resolveCenterRevenueNet({
      rows: [row('SALON', 77411.84), row('MONTAZ', 43359.04)],
      subiekt: [cell('SALON', 77411.84, 65845.9), cell('MONTAZ', 43359.04, 37002.15)],
      basis: null,
    })
    expect(resolved).toEqual({ status: 'confirmed', net: 102848.05, source: 'subiekt', subiektGross: null })
  })

  it('should not use the Subiekt net when the saved gross differs by one grosz', () => {
    expect(subiektRevenueNet([row('SALON', 1230.01)], [cell('SALON', 1230, 1000)])).toBeNull()
  })

  it('should not use the Subiekt net when the totals match but the channel split differs', () => {
    expect(subiektRevenueNet([row('SALON', 1000), row('MONTAZ', 230)], [cell('SALON', 1230, 1000)])).toBeNull()
  })

  it('should treat a saved zero channel without a Subiekt cell as matching', () => {
    expect(subiektRevenueNet([row('SALON', 1230), row('MONTAZ', 0)], [cell('SALON', 1230, 1000)])).toBe(1000)
  })

  it('should prefer the Subiekt net over a hand-entered net for the same gross', () => {
    const resolved = resolveCenterRevenueNet({ rows: [row('SALON', 1230)], subiekt: [cell('SALON', 1230, 1000.48)], basis: basis(1000, 1230) })
    expect(resolved).toMatchObject({ net: 1000.48, source: 'subiekt' })
  })

  it('should fall back to the hand-entered net when the Subiekt reading differs', () => {
    const resolved = resolveCenterRevenueNet({ rows: [row('SALON', 1230)], subiekt: [cell('SALON', 1500, 1220)], basis: basis(1000, 1230) })
    expect(resolved).toEqual({ status: 'confirmed', net: 1000, source: 'manual', subiektGross: null })
  })

  it('should report a missing net with the Subiekt gross when the reading differs and nothing was entered', () => {
    const resolved = resolveCenterRevenueNet({ rows: [row('SALON', 1230)], subiekt: [cell('SALON', 1500, 1220)], basis: null })
    expect(resolved).toEqual({ status: 'missing', net: null, source: null, subiektGross: 1500 })
  })

  it('should report a missing net without a Subiekt gross when there is no reading for the month', () => {
    expect(resolveCenterRevenueNet({ rows: [row('SALON', 1230)], subiekt: [], basis: null }))
      .toEqual({ status: 'missing', net: null, source: null, subiektGross: null })
  })

  it('should keep a stale hand-entered net out once the gross has changed', () => {
    expect(resolveCenterRevenueNet({ rows: [row('SALON', 1230)], subiekt: [], basis: basis(1000, 1229.99) }))
      .toMatchObject({ status: 'stale', net: null })
  })

  it('should confirm a zero net for a zero gross month read from Subiekt', () => {
    expect(resolveCenterRevenueNet({ rows: [row('SALON', 0)], subiekt: [cell('SALON', 0, 0)], basis: null }))
      .toMatchObject({ status: 'confirmed', net: 0, source: 'subiekt' })
  })

  it('should accept a negative Subiekt net for a correction month with a negative gross', () => {
    expect(resolveCenterRevenueNet({ rows: [row('SALON', -50)], subiekt: [cell('SALON', -50, -40.65)], basis: null }))
      .toMatchObject({ status: 'confirmed', net: -40.65, source: 'subiekt' })
  })

  it('should leave a negative gross unsupported when Subiekt does not confirm it', () => {
    expect(resolveCenterRevenueNet({ rows: [row('SALON', -50)], subiekt: [], basis: null })).toMatchObject({ status: 'unsupported', net: null })
  })

  it('should reject a Subiekt net larger than the gross', () => {
    expect(subiektRevenueNet([row('SALON', 1000)], [cell('SALON', 1000, 1200)])).toBeNull()
  })

  it('should reject a zero Subiekt net for a positive gross', () => {
    expect(subiektRevenueNet([row('SALON', 1000)], [cell('SALON', 1000, 0)])).toBeNull()
  })
})
