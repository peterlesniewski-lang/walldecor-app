import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Active, Doc, Panel, Tablet, TabletCommand } from '@/lib/display/contract'
import { StaffDisplay } from '@/components/display/staff'
import { TabletScreen } from '@/components/display/tablet'
import { PhoneDownload } from '@/components/display/phone'

const documentFixture: Doc = {
  id: 'pdf-test',
  title: 'Wydanie testowe',
  center: 'PUL',
  purpose: 'receipt',
  statement: 'Potwierdzam odbiór.',
  pages: 2,
  hash: '0'.repeat(64),
  createdAt: '2026-12-08T10:00:00Z',
  author: 'Pracownik testowy',
  loan: 14,
  version: 3,
  status: 'prepared',
}

const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage?.clear()
  window.history.replaceState(null, '', '/')
})

it('prepares the requested loan version without sending and waits for an explicit staff action', async () => {
  const panel: Panel = {
    centers: ['PUL', 'JAG'],
    center: 'PUL',
    enabled: true,
    admin: true,
    manage: true,
    stations: [{ id: 'station-1', name: 'Lada 1', online: true, paired: true, busy: false }],
    docs: [],
    more: false,
  }
  const commands: Array<Record<string, unknown>> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const command = JSON.parse(String(init.body))
      commands.push(command)
      return response(command.op === 'panel' ? panel : command.op === 'loan' ? documentFixture : { ok: true })
    }),
  )
  const view = render(
    <StaffDisplay
      preferenceId="worker"
      initialCenter="PUL"
      initialLoan={{ id: 14, version: 3 }}
      initialMode="sign"
    />,
  )
  await screen.findByRole('heading', { name: 'Wydanie testowe' })
  expect(commands).toContainEqual({ op: 'loan', center: 'PUL', loan: 14, version: 3 })
  expect(commands.filter((request) => request.op === 'send')).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Poproś o podpis' }))
  await waitFor(() =>
    expect(commands).toContainEqual({
      op: 'send',
      center: 'PUL',
      station: 'station-1',
      doc: 'pdf-test',
      mode: 'sign',
    }),
  )
  view.unmount()
})

it('keeps the pairing code during polling and hides it after pairing', async () => {
  const expiresAt = new Date(Date.now() + 300_000).toISOString()
  let paired = false
  let started = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const command = JSON.parse(String(init.body))
      if (command.op === 'pairStart') {
        started = true
        return response({ paired: false, code: '018042', expiresAt })
      }
      return response(
        paired
          ? { paired: true, center: 'JAG', station: 'Lada A' }
          : started
            ? { paired: false, expiresAt }
            : { paired: false },
      )
    }),
  )
  const view = render(<TabletScreen />)
  fireEvent.click(await screen.findByRole('button', { name: 'Wygeneruj kod parowania' }))
  await screen.findByText('018042')
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  expect(screen.getByText('018042')).toBeTruthy()
  paired = true
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await screen.findByRole('heading', { name: 'Witamy w salonie' })
  expect(screen.queryByText('018042')).toBeNull()
  view.unmount()
})

it('acknowledges each new revision and immediately hides customer details on disconnection', async () => {
  const commands: TabletCommand[] = []
  let active: Active = {
    id: 'session-1',
    revision: 1,
    phase: 'sent',
    doc: documentFixture,
    expiresAt: new Date(Date.now() + 120_000).toISOString(),
  }
  let disconnected = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const command: TabletCommand = JSON.parse(String(init.body))
      commands.push(command)
      if (disconnected) throw new Error('offline')
      if (command.op === 'shown' && active.phase === 'sent') active = { ...active, phase: 'shown' }
      return response({ paired: true, station: 'Lada 1', center: 'PUL', active } satisfies Tablet)
    }),
  )
  const view = render(<TabletScreen />)
  await screen.findByRole('heading', { name: documentFixture.title })
  fireEvent.load(screen.getByRole('img', { name: /Strona 1 dokumentu/ }))
  await waitFor(() => expect(commands).toContainEqual({ op: 'shown', session: 'session-1', revision: 1 }))
  active = { ...active, phase: 'sign', revision: 2 }
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await screen.findByRole('heading', { name: 'Potwierdzenie klienta' })
  fireEvent.load(screen.getByRole('img', { name: /Strona 1 dokumentu/ }))
  await waitFor(() => expect(commands).toContainEqual({ op: 'shown', session: 'session-1', revision: 2 }))
  disconnected = true
  fireEvent(window, new Event('offline'))
  expect(screen.queryByText(documentFixture.title)).toBeNull()
  expect(screen.queryByRole('img', { name: /Strona 1 dokumentu/ })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Połączenie przerwane' })).toBeTruthy()
  disconnected = false
  active = { ...active, doc: { ...active.doc, title: 'Zmieniony dokument' }, revision: 3 }
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await screen.findByRole('heading', { name: 'Zmieniony dokument' })
  expect(screen.queryByText(documentFixture.title)).toBeNull()
  view.unmount()
})

it('preserves the form on extension and binds the signature to the active session', async () => {
  const commands: TabletCommand[] = []
  vi.stubGlobal('PointerEvent', MouseEvent)
  const canvas = {
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    clearRect: vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,test')
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 900,
    bottom: 280,
    width: 900,
    height: 280,
    toJSON: () => ({}),
  })
  let active: Active = {
    id: 'session-2',
    revision: 5,
    phase: 'sign',
    doc: documentFixture,
    expiresAt: new Date(Date.now() + 25_000).toISOString(),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const command: TabletCommand = JSON.parse(String(init.body))
      commands.push(command)
      if (command.op === 'extend')
        active = { ...active, expiresAt: new Date(Date.now() + 120_000).toISOString() }
      if (command.op === 'sign') {
        active = {
          ...active,
          phase: 'signed',
          revision: 6,
          doc: { ...documentFixture, signedAt: new Date().toISOString(), status: 'signed' },
        }
      }
      return response({ paired: true, station: 'Lada 1', center: 'PUL', active } satisfies Tablet)
    }),
  )
  const view = render(<TabletScreen />)
  await screen.findByRole('heading', { name: 'Potwierdzenie klienta' })
  fireEvent.load(screen.getByRole('img', { name: /Strona 1 dokumentu/ }))
  await waitFor(() => expect(commands).toContainEqual({ op: 'shown', session: 'session-2', revision: 5 }))
  const signer = screen.getByLabelText('Imię i nazwisko podpisującego') as HTMLInputElement
  const pad = screen.getByLabelText('Pole podpisu klienta')
  fireEvent.change(signer, { target: { value: 'Anna Testowa' } })
  await waitFor(() => expect(signer.disabled).toBe(false))
  fireEvent.pointerDown(pad, { clientX: 20, clientY: 28, button: 0 })
  fireEvent.pointerMove(pad, { clientX: 90, clientY: 50, button: 0 })
  fireEvent.pointerUp(pad, { clientX: 90, clientY: 50, button: 0 })
  const sign = screen.getByRole('button', { name: 'Podpisz i potwierdź' }) as HTMLButtonElement
  expect(sign.disabled).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Potrzebuję więcej czasu' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Potrzebuję więcej czasu' })).toBeNull())
  expect(signer.value).toBe('Anna Testowa')
  expect(sign.disabled).toBe(false)
  fireEvent.click(sign)
  await screen.findByRole('heading', { name: 'Dziękujemy' })
  expect(commands).toContainEqual({
    op: 'sign',
    session: 'session-2',
    revision: 5,
    signer: 'Anna Testowa',
    signature: 'data:image/png;base64,test',
  })
  view.unmount()
})

it('gives a fresh QR code precedence over an existing browser download', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response({ ready: true, expiresAt: new Date(Date.now() + 500_000).toISOString() })),
  )
  const view = render(<PhoneDownload />)
  await screen.findByRole('link', { name: 'Pobierz PDF' })
  window.history.replaceState(null, '', '/odbior#fresh-token-abcdef-0123456789')
  fireEvent(window, new HashChangeEvent('hashchange'))
  expect(window.location.hash).toBe('')
  expect(screen.queryByRole('link', { name: 'Pobierz PDF' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Pobierz dokument' })).toBeTruthy()
  view.unmount()
})

it('includes the optional order number in the prepared PDF title and presents its original download', async () => {
  const panel: Panel = {
    centers: ['PUL'],
    center: 'PUL',
    enabled: true,
    admin: false,
    manage: false,
    stations: [],
    docs: [],
    more: false,
  }
  const commands: Array<Record<string, unknown>> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      if (!(init.body instanceof FormData)) return response(panel)
      const command = JSON.parse(String(init.body.get('command')))
      commands.push(command)
      return response({ ...documentFixture, loan: 14, version: undefined, title: command.title })
    }),
  )
  const view = render(<StaffDisplay preferenceId="worker" initialMode="show" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Nowy PDF' }))
  fireEvent.change(screen.getByLabelText('Wybierz PDF'), {
    target: { files: [new File(['test-pdf'], 'Zamówienie.pdf', { type: 'application/pdf' })] },
  })
  fireEvent.change(screen.getByLabelText('Numer zamówienia (opcjonalnie)'), {
    target: { value: 'ZK-81' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Przygotuj podgląd' }))
  const file = await screen.findByRole('link', { name: 'Pobierz oryginał PDF' })
  expect(file.getAttribute('href')).toContain('kind=original')
  expect(commands).toContainEqual({
    op: 'upload',
    center: 'PUL',
    title: 'Zamówienie · ZK-81',
    purpose: 'preview',
  })
  view.unmount()
})
