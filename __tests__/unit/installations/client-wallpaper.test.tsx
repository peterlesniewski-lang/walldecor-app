import { cleanup, render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { beforeEach, afterEach, describe, it, vi, expect } from 'vitest'
import { ClientInstallationForm, type ClientFormProjection } from '@/components/installations/client-form/client-installation-form'
import { MobileUpload } from '@/components/installations/client-form/mobile-upload'
import { WallpaperPreview } from '@/components/installations/client-form/wallpaper-form'
import { buildTileQuestions, defaultTileTemplate } from '@/lib/installations/tile-template'
import { expandTileQuestions } from '@/lib/installations/tile-rules'
import { filterVisibleAnswerValues, type FormAnswerValue } from '@/lib/installations/form-visibility'

const token = 'w'.repeat(43)
const confirm = 'Tak, zgadza się'
const primer = 'Czy ściana została zagruntowana pod tapetę?'
const paperDoor = 'Czy tapetujemy też skrzydło drzwi?'
const none = 'Żadne z powyższych'
const items = 'Co znajduje się na ścianie?'
const room = { name: 'Salon', measurements: ['Ściana 1 · 400 × 250 cm'], scopes: [{ name: 'Tapetowanie', products: [] }] }

function order(count = 1): ClientFormProjection {
  return {
    brand: 'WallDecor', number: 'MON-TEST', contact: { label: 'WallDecor', email: 'salon@example.com' },
    rooms: [room, { ...room, name: 'Sypialnia' }].slice(0, count),
    form: { templateVersion: 1, questions: expandTileQuestions(buildTileQuestions(), count) },
    submission: { status: 'DRAFT', revisionNumber: 1, draftVersion: 0, submittedAt: null, answers: [] },
    canStartCorrection: false, visitFee: null, files: [],
  }
}

function backend(projection: ClientFormProjection) {
  let draft = projection.submission
  let values: Record<string, FormAnswerValue> = {}
  const files: { id: string; originalFilename: string }[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    if (url.endsWith('/autosave')) {
      for (const answer of body.answers) {
        if (answer.value === null) delete values[answer.questionKey]
        else values[answer.questionKey] = answer.value
      }
      values = filterVisibleAnswerValues(projection.form.questions, values)
      draft = { ...draft, draftVersion: draft.draftVersion + 1, answers: Object.entries(values).map(([questionKey, value]) => ({ questionKey, value, isUnknown: value === 'UNKNOWN' })) }
      return Response.json(draft)
    }
    if (url.endsWith('/submit')) return Response.json({ ...draft, status: 'SUBMITTED' })
    if (url.endsWith('/correction')) return Response.json({ ...draft, revisionNumber: 2 })
    if (url.endsWith('/contact')) return Response.json({ requested: true })
    if (url.includes('/files')) {
      if (init?.method === 'POST') files.push({ id: String(files.length + 1), originalFilename: 'ściana.jpg' })
      return Response.json({ files })
    }
    throw new Error('Unexpected request ' + url)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<ClientInstallationForm initialProjection={projection} token={token} />)
  return { read: () => values, fetchMock }
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const choose = (group: string, name: string) => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name }))
const surface = () => fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Nowa po remoncie' } })
const pressed = (group: string, name: string) => within(screen.getByRole('group', { name: group })).getByRole('button', { name }).getAttribute('aria-pressed')

describe('three-step wallpaper form', () => {
  const show = HTMLDialogElement.prototype.showModal
  const close = HTMLDialogElement.prototype.close
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false }
    vi.stubGlobal('scrollTo', vi.fn())
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    HTMLDialogElement.prototype.showModal = show
    HTMLDialogElement.prototype.close = close
    history.replaceState(null, '', '/')
  })

  it('validates, copies and undoes per-room answers without touching primer, then clears hidden followups', async () => {
    const { read } = backend(order(2))
    expect(screen.getAllByText('Ściana 1 · 400 × 250 cm')).toHaveLength(2)
    click(confirm)
    click('Dalej · Sypialnia')
    expect(document.activeElement).toBe(screen.getByRole('combobox'))
    surface()
    choose(primer, 'Tak')
    choose(items, 'Drzwi')
    click('Ukryte')
    choose(paperDoor, 'Nie wiem')
    click('Dalej · Sypialnia')
    choose(primer, 'Nie')
    click('Tak samo jak w salonie')
    expect(pressed(primer, 'Nie')).toBe('true')
    expect(pressed(paperDoor, 'Nie wiem')).toBe('true')
    click('Cofnij')
    expect(pressed(primer, 'Nie')).toBe('true')
    expect(screen.queryByRole('group', { name: paperDoor })).toBeNull()
    click('Tak samo jak w salonie')
    choose(items, none)
    choose(items, 'Drzwi')
    expect(pressed(paperDoor, 'Nie wiem')).toBe('false')
    choose(items, none)
    click('Dalej')
    click('Wyślij formularz')
    await screen.findByText(/Formularz został wysłany/)
    expect(read()).toMatchObject({ wd_r0_primed: 'YES', wd_r1_primed: 'NO', wd_r0_paperDoor: 'UNKNOWN', wd_r1_items: [none] })
    expect(read()).not.toHaveProperty('wd_r1_paperDoor')
    expect(screen.getByRole('link', { name: /Sypialnia/ })).toBeTruthy()
    click('Zgłoś korektę')
    await screen.findByRole('button', { name: confirm })
    click(confirm)
    expect(pressed(primer, 'Tak')).toBe('true')
  })

  it('saves a scope correction and attachment, and requires explicit fee acceptance', async () => {
    const projection = order()
    projection.visitFee = { grossAmount: '150.00', clauseText: 'Treść opłaty', clauseVersion: 1, snapshotDigest: 'fee-123', clientAcceptedAt: null }
    const { read, fetchMock } = backend(projection)
    click('Chcę coś poprawić')
    fireEvent.change(screen.getByLabelText('Korekta zakresu'), { target: { value: 'Inna wysokość' } })
    click('Zapisz korektę')
    click('Dalej z korektą')
    surface()
    choose(primer, 'Nie wiem')
    choose(items, none)
    click('Dalej')
    expect((screen.getByRole('button', { name: 'Wyślij formularz' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Dodaj plik:/), { target: { files: [new File(['test'], 'ściana.jpg', { type: 'image/jpeg' })] } })
    await screen.findByText('Plik został dodany.')
    fireEvent.click(screen.getByRole('checkbox', { name: /Akceptuję informację/ }))
    click('Wyślij formularz')
    await screen.findByText(/Formularz został wysłany/)
    expect(read().wd_correction).toBe('Inna wysokość')
    const body = fetchMock.mock.calls.find(([url]) => url.endsWith('/submit'))?.[1]?.body
    expect(JSON.parse(String(body))).toMatchObject({ visitFeeAccepted: true, visitFeeSnapshotDigest: 'fee-123' })
    expect(screen.getByText('ściana.jpg')).toBeTruthy()
  })

  it('requests a callback once and returns to the same draft without submitting', async () => {
    const { fetchMock } = backend(order())
    click(confirm)
    surface()
    click('Nie ma mnie teraz na miejscu')
    click('Poproś o telefon z salonu')
    await screen.findByText(/Prośba o kontakt trafiła do salonu/)
    click('Wróć do wypełniania')
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('Nowa po remoncie')
    expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/contact'))).toHaveLength(1)
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/submit'))).toBe(false)
  })

  it('rejects PDF and oversized files and stops at four photos on the client', async () => {
    const { fetchMock } = backend(order())
    click(confirm)
    surface()
    choose(primer, 'Tak')
    choose(items, none)
    click('Dalej')
    const picker = screen.getByLabelText(/Dodaj plik:/) as HTMLInputElement
    const pick = (file: File) => fireEvent.change(picker, { target: { files: [file] } })
    expect(picker.accept).toBe('image/jpeg,image/png,image/webp')
    pick(new File(['doc'], 'doc.pdf', { type: 'application/pdf' }))
    expect(screen.getByText(/Pliki PDF nie są obsługiwane/)).toBeTruthy()
    pick(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'x.png', { type: 'image/png' }))
    expect(screen.getByText(/Zdjęcie jest za duże/)).toBeTruthy()
    for (let i = 0; i < 4; i++) {
      pick(new File(['x'], 'x.png', { type: 'image/png' }))
      await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(i + 1))
    }
    expect(picker.disabled).toBe(true)
    expect(fetchMock.mock.calls.filter(([url, opts]) => url.endsWith('/files') && opts?.method === 'POST')).toHaveLength(4)
  })

  it('limits the QR picker to photos for the new template', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ questionKey: 'wd_photos' })))
    render(<MobileUpload code="example" />)
    const input = await screen.findByLabelText('Wybierz z urządzenia') as HTMLInputElement
    expect(input.accept).toBe('image/jpeg,image/png,image/webp')
    fireEvent.change(input, { target: { files: [new File(['doc'], 'x.pdf', { type: 'application/pdf' })] } })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Pliki PDF nie są obsługiwane/)).toBeTruthy()
  })

  it('requires valid optional dimensions and keeps builder previews offline', async () => {
    vi.stubGlobal('fetch', vi.fn())
    const template = defaultTileTemplate()
    render(<WallpaperPreview questions={buildTileQuestions(template)} />)
    click(confirm)
    surface()
    choose(primer, 'Tak')
    choose(items, 'Ponad 280 cm')
    const input = screen.getByLabelText(/Wysokość w cm/)
    fireEvent.change(input, { target: { value: '245' } })
    click('Dalej')
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: '320' } })
    click('Dalej')
    click('Testuj wysyłkę')
    expect(screen.getByText('Podgląd zakończony')).toBeTruthy()
    expect(fetch).not.toHaveBeenCalled()
  })
})
