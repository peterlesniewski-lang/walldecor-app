import { expect, it, vi } from 'vitest'
import { labelId, resolveScan, transfer, type Source } from '@/lib/loans/scan'
import type { Loan, LoanCopy } from '@/lib/loans/model'

const origin = 'https://app.walldecor.pl'
const prefix = origin + '/biblioteka?scan='
it('accepts only the physical label URL from this installation', () => {
  expect(labelId(prefix + '42', origin)).toBe(42)
  for (const raw of [
    '42',
    'https://other.invalid/biblioteka?scan=42',
    ...['', '0', '01', '-1', '1.2', '2147483648', '2#', '1&scan=2'].map((v) => prefix + v),
  ])
    expect(labelId(raw, origin)).toBeNull()
})
function read(source: Source, id: number) {
  const result = resolveScan(source, [], id)
  if (typeof result === 'string') throw Error(result)
  return result
}
it('checks availability, salon, manual selections, duplicates and the combined limit', () => {
  const copies = [1, 2, 3, 4].map(
    (id) =>
      ({ id, name: 'Arte', code: 'W' + id, busy: id === 2, centerId: id === 3 ? 'JAG' : 'PUL' }) as LoanCopy,
  )
  const s: Source = { kind: 'issue', copies, selected: [copies[3]], center: 'PUL', accept: vi.fn() }
  const first = read(s, 1)
  for (const id of [1, 2, 3, 4, 99]) expect(typeof resolveScan(s, [first], id)).toBe('string')
  expect(resolveScan({ ...s, selected: Array(100).fill(copies[3]) }, [], 1)).toMatch(/100/)
  expect(transfer(s, [first])).toBe(true)
  expect(s.accept).toHaveBeenCalledWith([copies[0]])
  copies[0].busy = true
  expect(transfer(s, [first])).toBe(false)
})
function loan(id: number, ids: number[], centerId = 'PUL') {
  return {
    id,
    centerId,
    items: ids.map((copyId) => ({
      id: 100 * id + copyId,
      copyId,
      name: 'Arte',
      returnedAtVersion: copyId === 9 ? 2 : null,
    })),
  } as Loan
}
it('selects open item IDs from a single document and refuses reassignment during refresh', () => {
  const loans = [loan(1, [1, 2, 9]), loan(2, [3]), loan(3, [4], 'JAG')]
  const s: Source = { kind: 'return', loans, center: 'PUL', accept: vi.fn() }
  const first = read(s, 1)
  expect(resolveScan(s, [first], 3)).toMatch(/Inne/)
  for (const id of [4, 9]) expect(typeof resolveScan(s, [], id)).toBe('string')
  expect(resolveScan({ ...s, checked: [101] }, [], 1)).toMatch(/zaznaczono/)
  expect(transfer(s, [first, read(s, 2)])).toBe(true)
  expect(s.accept).toHaveBeenCalledWith(loans[0], [101, 102])
  expect(transfer({ ...s, loans: [loan(5, [1])] }, [first])).toBe(false)
  expect(s.accept).toHaveBeenCalledTimes(1)
})
