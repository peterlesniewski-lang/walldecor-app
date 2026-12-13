import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TemplateBuilder } from '@/components/installations/template-builder'
import { buildTileQuestions } from '@/lib/installations/tile-template'
import type { FormQuestion } from '@/lib/installations/form-visibility'

function raw(questions: FormQuestion[] = buildTileQuestions()) {
  return {
    id: 'tapeta', familyId: 'tapeta', version: 1, name: 'Tapetowanie', status: 'DRAFT',
    questionDefinitions: questions.map(q => ({
      key: q.key, label: q.label, type: q.type, required: !!q.required, riskLevel: 'LOW', help: null,
      optionsJson: q.options ? JSON.stringify(q.tileMeta ? { options: q.options, tileMeta: q.tileMeta } : q.options) : null,
      conditionJson: q.condition ? JSON.stringify(q.condition) : null,
    })),
  }
}

const button = (name: string) => screen.getByRole('button', { name })
const init = (userId = 'admin') => render(<TemplateBuilder userId={userId} initialTemplates={[raw()]} />)
beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('Kreator kafelków', () => {
  it('creates a prefilled draft and retains the edited order through a failed PATCH and retry', async () => {
    const user = userEvent.setup()
    const request = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => raw() })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Błąd serwera' }) })
      .mockImplementation(async (_url: string, options: RequestInit) => ({
        ok: true, json: async () => raw(JSON.parse(String(options.body)).questions),
      }))
    vi.stubGlobal('fetch', request)
    render(<TemplateBuilder initialTemplates={[]} />)
    await user.click(button('Utwórz formularz tapetowania'))
    expect(JSON.parse(request.mock.calls[0][1].body).questions).toEqual(buildTileQuestions())
    const layout = within(screen.getByRole('region', { name: 'Układ pytań' }))
    const dataTransfer = { setData: vi.fn() }
    fireEvent.dragStart(button('Dodaj do formularza · Schody'), { dataTransfer })
    fireEvent.dragOver(layout.getByText('Okna'), { dataTransfer })
    fireEvent.drop(layout.getByText('Okna'), { dataTransfer })
    expect(button('W górę · Schody')).toHaveProperty('disabled', true)
    expect(button('Opublikuj v1')).toHaveProperty('disabled', true)
    await user.click(button('Zapisz szkic'))
    expect(await screen.findByText('Błąd serwera')).toBeTruthy()
    expect(button('W górę · Schody')).toHaveProperty('disabled', true)
    expect(button('Opublikuj v1')).toHaveProperty('disabled', true)
    await user.click(button('Zapisz szkic'))
    expect(request).toHaveBeenCalledTimes(3)
    expect(await screen.findByText('Zapisano szkic. Możesz go opublikować.')).toBeTruthy()
    await waitFor(() => expect(button('Opublikuj v1')).toHaveProperty('disabled', false))
    expect(button('W górę · Schody')).toHaveProperty('disabled', true)
    expect(request.mock.calls[1][1].body).toBe(request.mock.calls[2][1].body)
  })

  it('keeps tile-dependent questions in the real client preview without submitting trial answers', async () => {
    const user = userEvent.setup()
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    init()
    await user.click(button('Dodaj pytanie'))
    const q = 'Czy meble będą przesunięte?'
    fireEvent.change(screen.getByLabelText('Treść pytania'), { target: { value: q } })
    await user.selectOptions(screen.getByLabelText('Kiedy pokazać pytanie?'), 'door')
    await user.selectOptions(screen.getByLabelText('Którą odpowiedź wyjaśnić w salonie?'), 'NO')
    await user.click(button('Zapisz zmiany'))
    await user.click(button('Usuń · Drzwi'))
    expect(screen.getByText(/Najpierw zmień warunek w pytaniu/)).toBeTruthy()
    const phone = within(screen.getByRole('complementary', { name: 'Podgląd klienta' }))
    await user.click(phone.getByRole('button', { name: 'Tak, zgadza się' }))
    expect(phone.queryByText(q)).toBeNull()
    await user.click(phone.getByRole('button', { name: 'Drzwi' }))
    expect(phone.getByText(q)).toBeTruthy()
    expect(phone.getByText('Czy tapetujemy też skrzydło drzwi?')).toBeTruthy()
    await user.click(phone.getByRole('button', { name: 'Drzwi' }))
    expect(phone.queryByText(q)).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })

  it('saves block copies for this account only and rejects duplicate or reserved captions', async () => {
    const user = userEvent.setup()
    const first = init()
    await user.click(button('Konfiguruj · Okna'))
    const input = screen.getByLabelText('Podpis kafelka')
    for (const value of ['Drzwi', 'Nie wiem', 'Żadne z powyższych']) {
      fireEvent.change(input, { target: { value } })
      expect(button('Zapisz zmiany')).toHaveProperty('disabled', true)
    }
    fireEvent.change(input, { target: { value: 'Okno balkonowe' } })
    await user.click(button('Zapisz kopię w bibliotece'))
    expect(screen.getByText('Moje bloki')).toBeTruthy()
    first.unmount()
    const other = init('another')
    expect(screen.queryByText('Moje bloki')).toBeNull()
    other.unmount()
    init()
    expect(button('Usuń kopię · Okno balkonowe')).toBeTruthy()
  })
})
