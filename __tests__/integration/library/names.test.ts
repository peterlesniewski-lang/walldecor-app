import { expect, it } from 'vitest'
import { parts, fullName, compareLabels } from '@/lib/library/names'

it('separates whole multiword names at either edge and keeps ambiguous names intact', () => {
  expect(parts('Cole&Son The Gardens', '')).toEqual({ brand: 'Cole & Son', title: 'The Gardens' })
  expect(parts('Core Coordonne', '')).toEqual({ brand: 'Coordonné', title: 'Core' })
  expect(parts('Artefact', '').brand).toBe('')
  expect(parts('Arte Lanai York', '').brand).toBe('')
  expect(parts('Arte Lanai', 'Inna')).toEqual({ brand: 'Inna', title: 'Arte Lanai' })
  expect(fullName('Lanai', 'Arte')).toBe('Arte Lanai')
  expect(fullName('Arte Lanai', 'Arte')).toBe('Arte Lanai')
})
it('sorts all producers, then editions numerically, leaving unknown producers last', () => {
  const list = ['Nieznany', 'York A', 'Arte 10', 'Arte 2'].map((s) => parts(s, ''))
  expect(list.sort((a, b) => compareLabels(a, b, 'brand', false)).map((x) => x.title)).toEqual([
    '2',
    '10',
    'A',
    'Nieznany',
  ])
  expect(list.sort((a, b) => compareLabels(a, b, 'brand', true)).map((x) => x.title)).toEqual([
    'A',
    '2',
    '10',
    'Nieznany',
  ])
})
