import { describe, expect, it } from 'vitest'
import { getPreparationContext } from '@/lib/installations/preparation-context'
import { evaluateVisibleFormQuestions, type FormQuestion } from '@/lib/installations/form-visibility'

const primer: FormQuestion = { key: 'grunt', type: 'YES_NO_UNKNOWN', label: 'Czy ściana jest zagruntowana?' }
const long: FormQuestion = {
  ...primer,
  key: 'e2e_okna',
  label: 'Czy osoba przygotowująca powierzchnię potwierdziła, że została ona zagruntowana pod tapetę?',
}
const room = (name: string, scope: string) => ({ name, scopes: [{ name: scope, products: [] }] })
const salon = room('Salon', 'Tapetowanie testowe')
const curtains = room('Biuro', 'Zasłony')
describe('getPreparationContext', () => {
  it.each([['YES', 'Tak'], ['NO', 'Nie'], ['UNKNOWN', 'Nie wiem']])('supports %s in the existing card', (value, primed) => {
    expect(getPreparationContext([salon], [primer], { grunt: value })).toMatchObject({
      rooms: [{ index: 0, name: 'Salon' }], primerKeys: ['grunt'], primed,
    })
  })
  it('handles the old template without a scope, including a misleading technical key', () => {
    expect(getPreparationContext([{ name: 'Salon', scopes: [] }], [long], { e2e_okna: 'NO' })).toMatchObject({
      rooms: [{ index: 0, name: 'Salon' }], primerKeys: ['e2e_okna'], primed: 'Nie',
    })
    expect(getPreparationContext([], [long], {})?.rooms[0].index).toBe(-1)
  })
  it('keeps room indices and excludes unrelated scopes and ambiguous shared answers', () => {
    const other = { name: 'Salon', scopes: [{ name: 'Ściana 1', products: [{ name: 'Fototapeta Wallart' }] }] }
    const result = getPreparationContext([curtains, salon, other], [primer], { grunt: 'YES' })
    expect(result?.rooms).toMatchObject([{ index: 1, name: 'Salon' }, { index: 2, name: 'Salon', product: 'Fototapeta Wallart' }])
    expect(result?.primed).toBeUndefined()
    expect(getPreparationContext([salon], [primer, long], { grunt: 'YES', e2e_okna: 'NO' })?.primed).toBeUndefined()
  })
  it('never applies stale hidden answers and supports a scope-only fallback', () => {
    const visible = evaluateVisibleFormQuestions([{
      ...long, condition: { questionKey: 'missing', equals: 'YES' },
    }], { e2e_okna: 'YES' })
    expect(getPreparationContext([curtains], visible, { e2e_okna: 'YES' })).toBeNull()
    expect(getPreparationContext([salon], visible, { e2e_okna: 'YES' })).toEqual({
      rooms: [{ index: 0, name: 'Salon' }], primerKeys: [],
    })
  })
  it('does not equate plans or unrelated work with completed priming', () => {
    for (const scope of ['Malowanie', 'Montaż sztukaterii', 'Zasłony']) {
      expect(getPreparationContext([room('Pokój', scope)], [primer], { grunt: 'YES' })).toBeNull()
    }
    const plan = { ...primer, label: 'Czy ściana ma być zagruntowana?' }
    expect(getPreparationContext([salon], [plan], { grunt: 'YES' })?.primed).toBeUndefined()
    expect(getPreparationContext([salon], [{ ...primer, label: 'Czy listwy są zagruntowane?' }], {})?.primerKeys).toEqual([])
  })
  it('uses only declared options for single-choice questions', () => {
    const single: FormQuestion = { ...primer, type: 'SINGLE', options: ['Tak', 'Nie'] }
    expect(getPreparationContext([salon], [single], { grunt: 'Tak' })?.primed).toBe('Tak')
    expect(getPreparationContext([salon], [single], { grunt: 'Nie wiem' })?.primed).toBeUndefined()
  })
})
