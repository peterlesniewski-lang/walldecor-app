import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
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
  expect(screen.getByRole('status').textContent).toContain('Tryb przejściowy')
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

it('opens the full cover in place and preserves the salon filter when dismissed', () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  render(<Catalog rows={[{ ...row, cover: { revision: 'photo' } }]} enabled={[]} />)
  choose('Salon', 'PUL')
  const trigger = screen.getByRole('button', { name: /Powiększ okładkę/ })
  expect(document.querySelector('img[src*="size=full"]')).toBeNull()
  fireEvent.click(trigger)
  const photo = screen.getByAltText('Okładka katalogu Alpha')
  expect((photo as HTMLImageElement).src).toBe(location.origin + '/api/biblioteka/okladka/photo?size=full')
  fireEvent.click(photo)
  fireEvent.click(screen.getByRole('button', { name: 'Zamknij podgląd' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('dialog'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect((screen.getByLabelText('Salon') as HTMLSelectElement).value).toBe('PUL')
  expect(shown()).toBe(true)
})

it('selects all filtered collections beyond the first page, respecting salon, status and individual exclusions', () => {
  const rows = Array.from({ length: 73 }, (_, i) => ({
    ...row,
    id: i + 1,
    name: 'Alpha ' + i,
    copies: [
      { id: i * 4 + 1, code: 'P' + i, centerId: 'PUL', status: 'ready', busy: false },
      { id: i * 4 + 2, code: 'P2' + i, centerId: 'PUL', status: 'pending', busy: false },
      { id: i * 4 + 3, code: 'J' + i, centerId: 'JAG', status: 'ready', busy: false },
      { id: i * 4 + 4, code: 'X' + i, centerId: 'PUL', status: 'retired', busy: false },
    ],
  }))
  render(<Catalog rows={rows} enabled={[]} printCenter="PUL" />)
  fireEvent.click(screen.getByText('Drukuj etykiety QR'))
  fireEvent.click(screen.getByText('Zaznacz wszystkie wyniki (73)'))
  expect(screen.getByText('Etykiety QR · 73')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Etykiety · Alpha 0'))
  fireEvent.click(screen.getByLabelText(/Uwzględnij też/))
  expect(screen.getByText('Etykiety QR · 144')).toBeTruthy()
  choose('Salon', 'JAG')
  expect((screen.getByText('Etykiety QR · 0') as HTMLButtonElement).disabled).toBe(true)
})

it('filters by inclusive validity and returns to a filtered card with its unit cost visible', () => {
  render(<Catalog rows={[{ ...row, validUntil: '2020-01-02', costCents: 0 }]} enabled={[]} />)
  choose('Salon', 'PUL')
  choose('Widok', 'expired')
  expect(screen.getByText(/Ważność minęła/)).toBeTruthy()
  expect(screen.getByText(/Koszt · 0,00/)).toBeTruthy()
  expect(decodeURIComponent(screen.getByRole('link', { name: /Alpha/ }).getAttribute('href')!)).toContain(
    'center=PUL&filter=expired',
  )
  for (const v of ['current', 'undated']) {
    choose('Widok', v)
    expect(shown()).toBe(false)
  }
})

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
it('limits batch selection to pending, unblocked copies of the chosen authorized salon, including later pages', () => {
  const rows = Array.from({ length: 62 }, (_, i) => ({
    ...row,
    id: i + 1,
    name: 'Alpha ' + i,
    updatedAt: new Date(),
    review: i === 1 ? 'review' : '',
    copies: [
      { ...row.copies[0], id: i * 5 + 1, code: 'P' + i },
      { ...row.copies[0], id: i * 5 + 2, code: 'J' + i, centerId: 'JAG' },
      { ...row.copies[0], id: i * 5 + 3, code: 'B' + i, busy: true },
      { ...row.copies[0], id: i * 5 + 4, code: 'M' + i, manualConflict: true },
      { ...row.copies[0], id: i * 5 + 5, code: 'R' + i, status: 'repair' },
    ],
  }))
  render(<Catalog rows={rows} enabled={[]} editable={['PUL']} />)
  choose('Salon', 'JAG')
  expect(screen.queryByText('Potwierdź wiele')).toBeNull()
  choose('Salon', 'PUL')
  fireEvent.click(screen.getByText('Potwierdź wiele'))
  fireEvent.click(screen.getByText('Zaznacz wszystkie wyniki (61)'))
  fireEvent.click(screen.getByLabelText('Potwierdź Alpha 0 · P0'))
  expect(screen.getByText('Potwierdź wybrane (60)')).toBeTruthy()
  choose('Salon', 'JAG')
  expect(screen.queryByText(/Potwierdź wybrane/)).toBeNull()
})

it('keeps the basket when filtering and limits shelf edits to matching copies', () => {
  const copies = [
    { ...row.copies[0], id: 11, status: 'ready', shelf: 'Z-08' },
    { ...row.copies[0], id: 12, code: 'P2' },
  ]
  render(<Catalog rows={[{ ...row, updatedAt: new Date(), copies }]} enabled={[]} actorId="worker" />)
  choose('Salon', 'PUL')
  fireEvent.click(screen.getByLabelText('Do koszyka · Alpha · P1'))
  choose('Szukaj w bibliotece', 'none')
  expect(screen.getByText('Wypożycz (1)').getAttribute('href')).toBe('/wyp?salon=PUL&koszyk=11')
  choose('Salon', 'JAG')
  expect(screen.queryByText('Wypożycz (1)')).toBeNull()
  choose('Salon', 'PUL')
  choose('Szukaj w bibliotece', 'Z-08')
  expect(screen.getByText('Wypożycz (1)')).toBeTruthy()
  fireEvent.click(screen.getByText('Przypisz regał'))
  expect(screen.getByLabelText('Regał · Alpha · P1')).toBeTruthy()
  expect(screen.queryByLabelText('Regał · Alpha · P2')).toBeNull()
  choose('Szukaj w bibliotece', '')
  choose('Dostępność', 'noShelf')
  expect(screen.getByLabelText('Regał · Alpha · P2')).toBeTruthy()
  expect(screen.queryByLabelText('Regał · Alpha · P1')).toBeNull()
})
