import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Editor } from '@/components/loans/editor'
import { saveLoan } from '@/app/(dashboard)/wyp/actions'

vi.mock('@/app/(dashboard)/wyp/actions', () => ({ saveLoan: vi.fn() }))

it('preselects a copy, refreshes on conflict and keeps customer details while replacing a busy copy', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const first = {
    id: 1,
    centerId: 'PUL',
    code: 'P-1',
    name: 'Lanai',
    brand: 'Arte',
    aliases: '',
    tags: '',
    searchText: 'Mauna japandi',
    busy: false,
  }
  const second = { ...first, id: 2, code: 'P-2', busy: true }
  const props = {
    edit: { kind: 'issue' } as const,
    day: '2024-04-01',
    staff: 'Jan',
    center: 'PUL',
    history: [
      {
        id: 4,
        centerId: 'PUL',
        method: 'Biuro archi',
        office: 'Łuk',
        customer: 'Anna Test',
        phone: '123 456 789',
      },
      {
        id: 3,
        centerId: 'PUL',
        method: 'Biuro archi',
        office: '',
        customer: 'Anna Test',
        phone: '123456789',
      },
      {
        id: 2,
        centerId: 'JAG',
        method: 'Biuro archi',
        office: 'Łuk',
        customer: 'Anna Test',
        phone: '111111111',
      },
      { id: 1, centerId: 'PUL', method: 'Karta', office: '', customer: 'Anna Test', phone: '222222222' },
    ],
    suggestions: [],
    enabled: ['PUL'],
    requested: 1,
    copies: [first, second],
    refresh: vi.fn(),
    close: vi.fn(),
    saved: vi.fn(),
  }
  const { rerender } = render(<Editor {...props} />)
  expect(screen.getByRole('button', { name: 'Usuń P-1' })).toBeTruthy()
  expect(screen.queryByText('P-2')).toBeNull()
  fireEvent.click(screen.getByLabelText(/Pokaż również/))
  expect((screen.getByRole('button', { name: /P-2/ }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText(/Imię/), { target: { value: 'Jan Test' } })
  fireEvent.change(screen.getByLabelText('Telefon'), { target: { value: '000000000' } })
  fireEvent.change(screen.getByLabelText(/Kaucja zwrotna/), { target: { value: '10' } })
  const payment = screen.getByLabelText(/Forma płatności/)
  const amount = screen.getByLabelText(/Kaucja zwrotna/) as HTMLInputElement
  fireEvent.change(payment, { target: { value: 'Biuro archi' } })
  expect(amount.value).toBe('0')
  expect(amount.readOnly).toBe(true)
  fireEvent.change(payment, { target: { value: 'Karta' } })
  expect(amount.readOnly).toBe(false)
  expect(amount.value).toBe('10')
  vi.mocked(saveLoan).mockResolvedValue({ error: 'Konflikt' })
  fireEvent.click(screen.getByRole('button', { name: 'Zapisz' }))
  await waitFor(() => expect(props.refresh).toHaveBeenCalled())
  expect(saveLoan).toHaveBeenCalledWith(expect.objectContaining({ items: [1], deposit: 1000 }))
  rerender(
    <Editor
      {...props}
      copies={[
        { ...first, busy: true },
        { ...second, busy: false },
      ]}
    />,
  )
  expect((screen.getByRole('button', { name: 'Zapisz' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Usuń P-1' }))
  fireEvent.click(screen.getByRole('button', { name: /P-2/ }))
  expect(screen.getByDisplayValue('Jan Test')).toBeTruthy()
  expect(screen.getByDisplayValue('000000000')).toBeTruthy()
  fireEvent.change(payment, { target: { value: 'Biuro archi' } })
  const search = screen.getByLabelText(/Znajdź architekta/)
  fireEvent.change(search, { target: { value: 'Anna' } })
  expect(screen.getAllByRole('button', { name: /Anna Test/ })).toHaveLength(1)
  fireEvent.change(search, { target: { value: 'luk' } })
  fireEvent.click(screen.getByRole('button', { name: /Anna Test/ }))
  expect(screen.getByDisplayValue('Łuk')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Zapisz i drukuj' }))
  await waitFor(() =>
    expect(saveLoan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        items: [2],
        deposit: 0,
        method: 'Biuro archi',
        office: 'Łuk',
        customer: 'Anna Test',
        phone: '123 456 789',
      }),
    ),
  )
})
