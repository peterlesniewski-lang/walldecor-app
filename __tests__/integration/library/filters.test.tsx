import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Catalog } from '@/components/library/catalog'

const row = {
  id: 1,
  name: 'Alpha',
  brand: 'Brand',
  aliases: '',
  tags: '',
  searchText: '',
  archived: false,
  pul: 'yes',
  jag: 'no',
  pulVerified: false,
  jagVerified: false,
  linked: false,
  matchReason: '',
  awaitingVisibility: false,
  checked: '',
  webStatus: '',
  webHint: '',
  review: '',
  approved: [],
  pending: 0,
  mismatch: false,
  error: false,
  editorial: '',
  copies: [{ code: 'P1', centerId: 'PUL', status: 'pending', busy: false }],
}
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const shown = () => !!screen.queryByRole('link', { name: /Alpha/ })
it('filters before activation, hides the other column and distinguishes pending, missing and free', () => {
  render(<Catalog rows={[row]} enabled={[]} />)
  choose('Salon', 'PUL')
  expect(screen.queryByRole('columnheader', { name: 'Jagiellońska' })).toBeNull()
  choose('Dostępność', 'stock')
  expect(shown()).toBe(true)
  choose('Dostępność', 'pending')
  expect(shown()).toBe(true)
  choose('Dostępność', 'free')
  expect(shown()).toBe(false)
  expect(screen.getByRole('status').textContent).toContain('nie są jeszcze aktywne')
  choose('Dostępność', 'missing')
  expect(shown()).toBe(false)
  choose('Salon', 'JAG')
  expect(shown()).toBe(true)
})
it('uses copies from the selected salon only, including mixed availability', () => {
  render(
    <Catalog
      rows={[
        {
          ...row,
          copies: [
            { code: 'P1', centerId: 'PUL', status: 'ready', busy: true },
            { code: 'P2', centerId: 'PUL', status: 'ready', busy: false },
            { code: 'J1', centerId: 'JAG', status: 'repair', busy: false },
          ],
        },
      ]}
      enabled={['PUL']}
    />,
  )
  choose('Salon', 'PUL')
  for (const filter of ['free', 'busy']) {
    choose('Dostępność', filter)
    expect(shown()).toBe(true)
  }
  choose('Dostępność', 'repair')
  expect(shown()).toBe(false)
  choose('Salon', 'JAG')
  expect(shown()).toBe(true)
  choose('Dostępność', 'busy')
  expect(shown()).toBe(false)
})
