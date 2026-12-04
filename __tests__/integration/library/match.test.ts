import { expect, it } from 'vitest'
import { plan, type Card } from '@/lib/library/match'

const card: Card = {
  id: 1,
  name: 'Cole & Son Geometric II',
  brand: 'Cole & Son',
  menuHint: '',
  review: '',
  archived: false,
  linked: [],
  touched: false,
}
const node = { id: 7, name: 'Geometric II', path: 'Tapety\\Producenci\\Cole &amp; Son\\Geometric II' }
it('requires a unique full edition under a producer, with or without a matching sheet ID', () => {
  for (const menuHint of ['', '7']) expect(plan([{ ...card, menuHint }], [node])[0].node?.id).toBe(7)
  for (const change of [
    { name: 'Cole & Son Geometric III' },
    { menuHint: '8' },
    { review: 'duplicate' },
    { touched: true },
    { brand: 'Arte' },
  ])
    expect(plan([{ ...card, ...change }], [node])[0].node).toBeUndefined()
  expect(plan([card], [node, { ...node, id: 8 }])[0].node).toBeUndefined()
  expect(plan([card], [{ ...node, path: node.path.replace('Producenci', 'Style') }])[0].node).toBeUndefined()
})
it('reserves existing links and shared hints, including archives', () => {
  for (const change of [{ linked: [7] }, { menuHint: '7' }, { name: card.name }]) {
    const other = { ...card, id: 2, name: 'Cole & Son Other', archived: true, ...change }
    expect(plan([card, other], [node])[0].node).toBeUndefined()
  }
})
