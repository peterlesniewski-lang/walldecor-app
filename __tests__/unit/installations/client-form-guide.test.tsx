import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClientInstallationForm, type ClientFormProjection } from '@/components/installations/client-form/client-installation-form'

const token = 'z'.repeat(43)
const help = 'Jak przygotować ścianę pod tapetę?'
const primer = 'Gruntowanie pod tapetę'
const paper = [{ name: 'Tapetowanie', products: [] }]
const order: ClientFormProjection = {
  brand: 'WallDecor',
  number: 'MON-20261213-1000',
  contact: { label: 'WallDecor', email: 'salon@example.com' },
  rooms: [{ name: 'Salon', scopes: paper }],
  form: {
    templateVersion: 1,
    questions: [{ key: 'primer', label: 'Czy ściana została zagruntowana?', type: 'YES_NO_UNKNOWN' }],
  },
  submission: {
    status: 'DRAFT', revisionNumber: 1, draftVersion: 0, submittedAt: null,
    answers: [{ questionKey: 'primer', value: 'UNKNOWN', isUnknown: true }],
  },
  canStartCorrection: false, visitFee: null, files: [],
}

describe('client wall preparation checklist', () => {
  const oldScroll = Element.prototype.scrollIntoView
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
    const records = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      get length() { return records.size },
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => records.set(key, value),
      key: (i: number) => Array.from(records.keys())[i] ?? null,
    })
    vi.stubGlobal('crypto', webcrypto)
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Element.prototype.scrollIntoView = oldScroll
    history.replaceState(null, '', '/')
  })

  it('keeps form answers and focus when opening the primer step, checking it and returning', async () => {
    render(<ClientInstallationForm token={token} initialProjection={order} />)
    const link = screen.getByRole('link', { name: help })
    const unknown = screen.getByRole('button', { name: 'Nie wiem', pressed: true })
    expect(unknown.closest('fieldset')?.nextElementSibling?.contains(link)).toBe(true)
    fireEvent.click(link)
    await screen.findByRole('button', { name: /Gruntowanie pod tapetę/, expanded: true })
    expect(unknown.closest('main')?.hidden).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: primer }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Wróć do formularza' })[0])
    await waitFor(() => expect(document.activeElement).toBe(link))
    expect(screen.getByRole('button', { name: 'Nie wiem', pressed: true })).toBe(unknown)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('includes older wallpaper forms without a primer question and excludes other services', () => {
    const form = { templateVersion: 1, questions: [] }
    const view = render(<ClientInstallationForm token={token} initialProjection={{ ...order, form }} />)
    expect(screen.getByRole('link', { name: help })).toBeTruthy()
    view.unmount()
    const rooms = [{ name: 'Hol', scopes: [{ name: 'Listwy', products: [] }] }]
    render(<ClientInstallationForm token={token} initialProjection={{ ...order, form, rooms }} />)
    expect(screen.queryByText(help)).toBeNull()
  })

  it('persists only step IDs and separates qualifying rooms and orders after submission', async () => {
    const submitted: ClientFormProjection = {
      ...order,
      rooms: [...order.rooms, { name: 'Hol', scopes: [] }, { name: 'Gabinet', scopes: paper }],
      submission: { ...order.submission, status: 'SUBMITTED' },
    }
    const view = render(<ClientInstallationForm token={token} initialProjection={submitted} />)
    expect(screen.queryByRole('link', { name: /Hol/ })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Salon · 0/7' }))
    await screen.findByText(/Lista zapisuje się na tym urządzeniu/)
    fireEvent.click(screen.getByRole('checkbox', { name: primer }))
    history.back()
    await screen.findByRole('link', { name: 'Salon · 1/7' })
    expect(screen.getByRole('link', { name: 'Gabinet · 0/7' })).toBeTruthy()
    expect(localStorage.length).toBe(1)
    const key = localStorage.key(0)!
    expect(key).toMatch(/^wd:prep:[0-9a-f]{64}$/)
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(['primer'])
    view.unmount()
    const refreshed = render(<ClientInstallationForm token={token} initialProjection={submitted} />)
    await screen.findByRole('link', { name: 'Salon · 1/7' })
    refreshed.unmount()
    const other = { ...submitted, number: 'MON-20261213-1001' }
    render(<ClientInstallationForm token={token} initialProjection={other} />)
    fireEvent.click(screen.getByRole('link', { name: 'Salon · 0/7' }))
    await screen.findByText(/Lista zapisuje się na tym urządzeniu/)
    expect((screen.getByRole('checkbox', { name: primer }) as HTMLInputElement).checked).toBe(false)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps an in-memory list when storage is disabled and opens a direct hash safely', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('disabled') })
    history.replaceState(null, '', '/#przygotowanie-sciany-1')
    render(<ClientInstallationForm token={token} initialProjection={order} />)
    const checkbox = await screen.findByRole('checkbox', { name: primer })
    fireEvent.click(checkbox)
    expect(screen.getByText(/Lista jest dostępna do zamknięcia strony/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Wróć do formularza' })[0])
    expect(location.hash).toBe('')
    fireEvent.click(screen.getByRole('link', { name: help }))
    expect((await screen.findByRole('checkbox', { name: primer }) as HTMLInputElement).checked).toBe(true)
  })
})
