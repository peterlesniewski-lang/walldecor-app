import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallationOrderForm } from '@/components/installations/order-form'
import { TwentyOrderPanel } from '@/components/installations/twenty-order-panel'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const id = 'a1111111-1111-4111-8111-111111111111'
const link = 'https://crm.walldecor.pl/object/etap/' + id
const label = /Zlecenie lub etap w Twenty/
const button = 'Pobierz dane klienta'
const value = (name: string) => (screen.getByLabelText(name) as HTMLInputElement).value
const change = (name: string | RegExp, text: string) => fireEvent.change(screen.getByLabelText(name), { target: { value: text } })

describe('Twenty links and contact preview', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it('lets an employee save just the canonical local reference without an API key', async () => {
    const api = vi.fn<(url: string, init: RequestInit) => Promise<Response>>().mockResolvedValue(Response.json({ id: 'card' }))
    vi.stubGlobal('fetch', api)
    render(<InstallationOrderForm mode="create" employees={[]} primaryEmployeeIdLocked="owner" twentyConfigured={false} />)
    change(label, link + '?from=board')
    expect(screen.queryByRole('button', { name: button })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz kartę' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/installations/card'))
    expect(api).toHaveBeenCalledOnce()
    expect(api.mock.calls[0][0]).toBe('/api/installations')
    const payload = JSON.parse(String(api.mock.calls[0][1].body))
    expect(payload).toMatchObject({ primaryEmployeeId: 'owner', externalId: id, externalSystem: 'TWENTY_ETAP' })
    expect(JSON.stringify(payload)).not.toContain('from=board')
  })

  it('explains unavailable import while keeping the link-only path functional', () => {
    render(<InstallationOrderForm mode="create" employees={[]} twentyConfigured={false} />)
    expect(screen.getByText(/Import z Twenty nie jest skonfigurowany/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: button })).toBeNull()
    change(label, link)
    expect(screen.getByRole('link', { name: 'Sprawdź w Twenty' }).getAttribute('href')).toBe(link)
  })

  it('previews data, waits for acceptance and never overwrites touched fields, including a cleared one', async () => {
    const api = vi.fn(async () => Response.json({ contact: {
      firstName: 'Anna', lastName: 'Testowa', email: 'anna@example.test', phone: '+48 123456789', city: 'Warszawa',
    } }))
    vi.stubGlobal('fetch', api)
    render(<InstallationOrderForm mode="create" employees={[]} twentyConfigured />)
    change(label, link)
    change('Telefon', '987654321')
    change('E-mail', 'custom@example.test')
    change('E-mail', '')
    fireEvent.click(screen.getByRole('button', { name: button }))
    await screen.findByText('Anna Testowa')
    expect(value('Klient')).toBe('')
    expect(value('Miejscowość')).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Uzupełnij puste pola' }))
    expect(value('Klient')).toBe('Anna Testowa')
    expect(value('Miejscowość')).toBe('Warszawa')
    expect(value('Telefon')).toBe('987654321')
    expect(value('E-mail')).toBe('')
    expect(api).toHaveBeenCalledOnce()
    expect(api).toHaveBeenCalledWith('/api/installations/twenty/lookup', expect.objectContaining({ body: JSON.stringify({ url: link }) }))
  })

  it('prevents invalid links and exposes only a safe return link on an existing order', () => {
    vi.stubGlobal('fetch', vi.fn())
    const view = render(<InstallationOrderForm mode="create" employees={[]} twentyConfigured />)
    change(label, 'https://example.test/record')
    fireEvent.click(screen.getByRole('button', { name: 'Utwórz kartę' }))
    expect(screen.getByRole('status').textContent).toContain('Sprawdź adres')
    expect(fetch).not.toHaveBeenCalled()
    view.unmount()
    const detail = render(<TwentyOrderPanel externalSystem="TWENTY_ETAP" externalId={id} />)
    expect(screen.getByRole('link', { name: /Otwórz etap/ }).getAttribute('href')).toBe(link)
    expect(screen.queryByRole('button')).toBeNull()
    detail.rerender(<TwentyOrderPanel externalSystem="TWENTY_ETAP" externalId="../permission" />)
    expect(screen.queryByRole('link')).toBeNull()
  })
})
