'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowDownToLine, FileCheck2, FilePlus2, Monitor, Printer, QrCode } from 'lucide-react'
import type { Center, Doc, Mode, Panel, Purpose, StaffCommand, Station } from '@/lib/display/contract'
import { callDisplay, centerNames, displayFile, formatStamp, readMessage, useDisplayPoll } from './client'
import { DocumentPages } from './document'
import css from './display.module.css'

type Tab = 'new' | 'history' | 'stations'
type ChosenLoan = { id: number; version: number }

const states: Record<string, string> = {
  sent: 'Wysłano · oczekuje na tablet',
  shown: 'Dokument wyświetlony',
  sign: 'Oczekuje na podpis',
  saving: 'Trwa zapis PDF',
  signed: 'Kopia gotowa',
  refused: 'Klient odmówił',
  correction: 'Klient prosi o poprawkę',
  cancelled: 'Anulowano',
  expired: 'Czas upłynął',
  closed: 'Prezentacja zakończona',
}

const documentStates: Record<string, string> = {
  prepared: 'Bez podpisu',
  saving: 'Podpis przyjęty · trwa zapis',
  signed: 'Podpisany',
  failed: 'Zapis wymaga ponowienia',
}

const purposeNames: Record<Purpose, string> = {
  preview: 'Tylko podgląd',
  receipt: 'Potwierdzenie odbioru',
  order: 'Akceptacja zamówienia',
}

const pageSize = 25
const maxFileSize = 20 * 1024 * 1024
const maxDocumentTitle = 200
const selectionKey = (center: Center, user: string) => 'wall-decor.display.station.' + user + '.' + center

function FileLinks({ doc }: { doc: Doc }) {
  const signed = doc.status === 'signed'
  // Linked uploads have a loan ID, but only generated confirmations have a loan version.
  const generated = doc.version !== undefined
  if (!signed && doc.status !== 'prepared') return null
  return (
    <div className={css.inline}>
      {(signed || generated) && (
        <a
          href={displayFile('staff', { doc: doc.id, kind: 'pdf' })}
          download
          rel="noreferrer"
          className={css.quiet}
        >
          <ArrowDownToLine size={17} /> {signed ? 'Pobierz podpisany PDF' : 'Pobierz PDF'}
        </a>
      )}
      {!generated && (
        <a
          href={displayFile('staff', { doc: doc.id, kind: 'original' })}
          download
          rel="noreferrer"
          className={css.quiet}
        >
          <ArrowDownToLine size={17} /> Pobierz oryginał PDF
        </a>
      )}
      {signed && (
        <a
          href={displayFile('staff', { doc: doc.id, kind: 'pdf' }) + '&view=print'}
          target="_blank"
          rel="noreferrer"
          className={css.quiet}
        >
          <Printer size={17} /> Otwórz do druku
        </a>
      )}
    </div>
  )
}

export function StaffDisplay({
  preferenceId,
  initialCenter,
  initialLoan,
  initialMode,
}: {
  preferenceId: string
  initialCenter?: Center
  initialLoan?: ChosenLoan
  initialMode: Mode
}) {
  const [requestedCenter, setRequestedCenter] = useState(initialCenter)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [tab, setTab] = useState<Tab>(initialLoan ? 'new' : 'stations')
  const [selected, setSelected] = useState('')
  const [device, setDevice] = useState('')
  const [syncedAt, setSyncedAt] = useState(0)
  const [customDoc, setCustomDoc] = useState<Doc | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [reference, setReference] = useState('')
  const [purpose, setPurpose] = useState<Purpose>('preview')
  const [relatedLoan, setRelatedLoan] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [pollError, setPollError] = useState('')
  const [message, setMessage] = useState('')
  const [loanError, setLoanError] = useState('')
  const [loanRefresh, setLoanRefresh] = useState(0)
  const writing = useRef(false)
  const loadedLoan = useRef('')
  const request = useRef({ center: requestedCenter, query, offset })

  const refresh = useDisplayPoll(
    (signal) => {
      const { center, query, offset } = request.current
      return callDisplay<Panel>(
        'staff',
        { op: 'panel', center, search: query || undefined, offset } satisfies StaffCommand,
        signal,
      )
    },
    (data) => (data?.stations.some((s) => s.busy) ? 2_000 : 5_000),
    (value) => {
      setPanel(value)
      setSyncedAt(Date.now())
      setPollError('')
    },
    (reason) => {
      setSyncedAt(0)
      setPollError(readMessage(reason))
    },
  )

  useEffect(() => {
    request.current = { center: requestedCenter, query, offset }
    refresh()
  }, [requestedCenter, query, offset, refresh])

  const center = panel?.center
  const staffReady = !!panel && !pollError && (!requestedCenter || center === requestedCenter)
  const enabled = !!panel?.enabled
  const stations = panel?.stations
  const remembered = stations?.find((s) => s.id === device)
  const station = remembered ?? (stations?.length === 1 ? stations[0] : undefined)
  const active = station?.active
  const listed = panel?.docs.find((d) => d.id === selected)
  const selectedDoc = listed ?? customDoc
  const doc =
    active?.doc.id === selected && active.doc.status !== 'prepared'
      ? active.doc
      : (selectedDoc ?? active?.doc)
  const historyReady = !!doc && doc.status === 'signed'
  const online = staffReady && !!station?.online && syncedAt > 0
  const documentTitle = [title.trim(), reference.trim()].filter(Boolean).join(' · ')

  useEffect(() => {
    if (!center) return
    try {
      setDevice(localStorage.getItem(selectionKey(center, preferenceId)) ?? '')
    } catch {
      setDevice('')
    }
  }, [center, preferenceId])

  useEffect(() => {
    if (!enabled || !initialLoan || !center || (initialCenter && center !== initialCenter)) return
    const key = [center, initialLoan.id, initialLoan.version].join(':')
    if (loadedLoan.current === key) return
    const controller = new AbortController()
    loadedLoan.current = key
    void callDisplay<Doc>(
      'staff',
      { op: 'loan', center, loan: initialLoan.id, version: initialLoan.version } satisfies StaffCommand,
      controller.signal,
    )
      .then((prepared) => {
        if (controller.signal.aborted) return
        setCustomDoc(prepared)
        setSelected(prepared.id)
        setLoanError('')
        refresh()
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setLoanError(readMessage(reason))
      })
    return () => {
      if (loadedLoan.current === key) loadedLoan.current = ''
      controller.abort()
    }
  }, [enabled, center, initialCenter, initialLoan, loanRefresh, refresh])

  function navigate(next: Tab) {
    setTab(next)
    setError('')
    setMessage('')
  }

  function chooseCenter(next: Center) {
    if (next === center) return
    if (file && !window.confirm('Zmiana salonu usunie plik, który czeka na wgranie. Kontynuować?')) return
    setRequestedCenter(next)
    setSelected('')
    setCustomDoc(null)
    setFile(null)
    setTitle('')
    setReference('')
    setCode('')
    setName('')
    setRelatedLoan('')
    setQuery('')
    setSearch('')
    setOffset(0)
    setError('')
    setMessage('')
  }

  function chooseStation(id: string) {
    setDevice(id)
    if (center) {
      try {
        localStorage.setItem(selectionKey(center, preferenceId), id)
      } catch {
        /* Optional preference. */
      }
    }
  }

  function chooseFile(next: File | undefined) {
    if (!next) return
    setError('')
    setMessage('')
    if (
      !next.type || next.type === 'application/octet-stream'
        ? !/\.pdf$/i.test(next.name)
        : next.type !== 'application/pdf'
    ) {
      setError('Wybierz plik w formacie PDF.')
      return
    }
    if (!next.size || next.size > maxFileSize) {
      setError('Wybierz niepusty plik PDF do 20 MB.')
      return
    }
    setFile(next)
    setTitle(next.name.replace(/\.pdf$/i, '').slice(0, maxDocumentTitle))
    setReference('')
    setSelected('')
    setCustomDoc(null)
  }

  async function run<T>(command: StaffCommand | FormData, label: string, success?: string) {
    if (!staffReady || writing.current) return null
    writing.current = true
    setBusy(label)
    setError('')
    setMessage('')
    try {
      const result = await callDisplay<T>('staff', command)
      if (success) setMessage(success)
      refresh()
      return result
    } catch (reason) {
      setError(readMessage(reason))
      refresh()
      return null
    } finally {
      writing.current = false
      setBusy('')
    }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!center || !file || !title.trim() || documentTitle.length > maxDocumentTitle) return
    const command: StaffCommand = {
      op: 'upload',
      center,
      title: documentTitle,
      purpose,
      ...(relatedLoan ? { loan: Number(relatedLoan) } : {}),
    }
    const body = new FormData()
    body.set('command', JSON.stringify(command))
    body.set('file', file)
    const result = await run<Doc>(body, 'Przygotowuję podgląd…', 'Dokument gotowy do sprawdzenia.')
    if (result) {
      setCustomDoc(result)
      setSelected(result.id)
      setFile(null)
    }
  }

  function selectDoc(document: Doc) {
    setSelected(document.id)
    setCustomDoc(document)
    setError('')
    setMessage('')
  }

  function changePresentation(mode: Mode) {
    if (!center || !station || !doc) return
    if (active?.doc.id === doc.id && mode === 'sign' && ['sent', 'shown'].includes(active.phase)) {
      void run(
        { op: 'request', center, station: station.id, session: active.id, revision: active.revision },
        'Wysyłam prośbę…',
      )
    } else {
      void run({ op: 'send', center, station: station.id, doc: doc.id, mode }, 'Wysyłam dokument…')
    }
  }

  function reissueQR(document: Doc, target: Station) {
    if (!center) return
    if (
      !window.confirm(
        'Pokazać kod QR na stanowisku „' +
          target.name +
          '”? Upewnij się, że przed tabletem jest właściwy klient.',
      )
    )
      return
    void run(
      { op: 'qr', center, station: target.id, doc: document.id },
      'Tworzę kod…',
      'Kod jest dostępny na tablecie.',
    )
  }

  function changeStationAction(op: 'disconnect' | 'clear', target: Station) {
    if (!center) return
    const prompt = op === 'clear' ? 'Zakończyć prezentację na stanowisku „' : 'Odłączyć tablet stanowiska „'
    if (!window.confirm(prompt + target.name + '”?')) return
    void run({ op, center, station: target.id }, op === 'clear' ? 'Czyszczę ekran…' : 'Odłączam…')
  }

  return (
    <div className={css.staff}>
      <header className={css.staffHeader}>
        <div>
          <p className={css.eyebrow}>WallDecor · Operacje salonu</p>
          <h1>Ekran klienta</h1>
        </div>
        {panel && (
          <label>
            Salon
            <select
              value={requestedCenter ?? panel.center}
              disabled={!!busy}
              onChange={(e) => chooseCenter(e.target.value as Center)}
            >
              {panel.centers.map((id) => (
                <option key={id} value={id}>
                  {centerNames[id]}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {pollError && (
        <div className={css.notice} role="alert">
          <p>{pollError}</p>
          <div className={css.inline}>
            <button type="button" onClick={refresh}>
              Ponów
            </button>
            {requestedCenter && <Link href="/ekran-klienta">Wróć do dostępnych salonów</Link>}
          </div>
        </div>
      )}
      {!panel ? (
        !pollError && <p role="status">Sprawdzam dostęp do stanowisk…</p>
      ) : (
        <>
          <nav className={css.tabs} aria-label="Ekran klienta">
            <button type="button" aria-pressed={tab === 'stations'} onClick={() => navigate('stations')}>
              <Monitor size={17} /> Stanowiska
            </button>
            <button type="button" aria-pressed={tab === 'new'} onClick={() => navigate('new')}>
              <FilePlus2 size={17} /> {initialLoan ? 'Wypożyczenie / PDF' : 'Nowy PDF'}
            </button>
            <button type="button" aria-pressed={tab === 'history'} onClick={() => navigate('history')}>
              <FileCheck2 size={17} /> Historia
            </button>
          </nav>
          {error && (
            <p className={css.notice} role="alert">
              {error}
            </p>
          )}
          {(busy || message) && (
            <p className={css.message} role="status">
              {busy || message}
            </p>
          )}
          {!enabled && (
            <div className={css.notice}>
              <p>
                Nowe prezentacje są wyłączone w salonie {center && centerNames[center]}. Podpisane dokumenty
                pozostają w historii.
              </p>
              {panel.admin && center && (
                <button
                  type="button"
                  className={css.primary}
                  disabled={!!busy || !staffReady}
                  onClick={() => {
                    if (window.confirm('Włączyć Ekran klienta w salonie ' + centerNames[center] + '?')) {
                      void run({ op: 'enable', center, enabled: true }, 'Włączam salon…')
                    }
                  }}
                >
                  Włącz w tym salonie
                </button>
              )}
            </div>
          )}
          <div className={css.staffGrid}>
            <div>
              {tab === 'stations' && (
                <section className={css.panel}>
                  <div className={css.row}>
                    <h2>Stanowiska w salonie</h2>
                    <a href="/ekran" target="_blank" rel="noreferrer">
                      Otwórz stronę tabletu
                    </a>
                  </div>
                  {!stations?.length && (
                    <p>Brak stanowisk w salonie. Kierownik lub administrator może dodać pierwszą ladę.</p>
                  )}
                  <div className={css.stationList}>
                    {stations?.map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        className={css.stationRow}
                        aria-pressed={station?.id === row.id}
                        onClick={() => chooseStation(row.id)}
                      >
                        <span>
                          <b>{row.name}</b>
                          <small>
                            {row.online ? 'Połączony' : row.paired ? 'Brak połączenia' : 'Niesparowany'}
                          </small>
                        </span>
                        <span className={row.online ? css.green : css.dim}>
                          {row.busy ? 'Zajęty' : row.online ? 'Gotowy' : '●'}
                        </span>
                      </button>
                    ))}
                  </div>
                  {panel.manage && enabled && center && (
                    <details className={css.details}>
                      <summary>Dodaj stanowisko</summary>
                      <form
                        onSubmit={async (event) => {
                          event.preventDefault()
                          if (await run({ op: 'create', center, name: name.trim() }, 'Dodaję stanowisko…'))
                            setName('')
                        }}
                      >
                        <label>
                          Nazwa stanowiska
                          <input
                            required
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            minLength={2}
                            maxLength={70}
                            placeholder="np. Lada 1"
                          />
                        </label>
                        <button
                          className={css.primary}
                          disabled={!!busy || !staffReady || name.trim().length < 2}
                        >
                          Dodaj
                        </button>
                      </form>
                    </details>
                  )}
                </section>
              )}
              {tab === 'new' && (
                <section className={css.panel}>
                  {initialLoan && (
                    <p>
                      <Link href={'/wyp?salon=' + (center ?? initialCenter ?? '')}>Wróć do wypożyczeń</Link>
                    </p>
                  )}
                  {initialLoan &&
                    enabled &&
                    !doc &&
                    (loanError ? (
                      <div className={css.notice} role="alert">
                        <p>{loanError}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setLoanError('')
                            setLoanRefresh((n) => n + 1)
                          }}
                        >
                          Ponów przygotowanie
                        </button>
                      </div>
                    ) : (
                      <p role="status">Przygotowuję potwierdzenie wypożyczenia…</p>
                    ))}
                  {enabled && (
                    <details className={css.details} open={!initialLoan || file !== null}>
                      <summary>Dodaj PDF z komputera</summary>
                      <form onSubmit={upload}>
                        <label
                          className={drag ? css.dropActive : css.drop}
                          onDragOver={(event) => {
                            event.preventDefault()
                            setDrag(true)
                          }}
                          onDragLeave={() => setDrag(false)}
                          onDrop={(event) => {
                            event.preventDefault()
                            setDrag(false)
                            chooseFile(event.dataTransfer.files[0])
                          }}
                        >
                          <FilePlus2 size={23} aria-hidden />
                          <b>{file?.name ?? 'Przeciągnij PDF lub wybierz plik'}</b>
                          <small>Do 20 MB · do 50 stron</small>
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            aria-label="Wybierz PDF"
                            onChange={(event) => {
                              chooseFile(event.target.files?.[0])
                              event.target.value = ''
                            }}
                          />
                        </label>
                        {file && (
                          <div className={css.formGrid}>
                            <label>
                              Nazwa dokumentu
                              <input
                                required
                                maxLength={maxDocumentTitle}
                                value={title}
                                onChange={(event) => setTitle(event.target.value)}
                              />
                            </label>
                            <label>
                              Numer zamówienia (opcjonalnie)
                              <input
                                maxLength={80}
                                value={reference}
                                onChange={(event) => setReference(event.target.value)}
                              />
                            </label>
                            {documentTitle.length > maxDocumentTitle && (
                              <p className={css.notice} role="alert">
                                Nazwa i numer mogą łącznie zajmować do {maxDocumentTitle} znaków.
                              </p>
                            )}
                            <label>
                              Cel prezentacji
                              <select
                                value={purpose}
                                onChange={(event) => setPurpose(event.target.value as Purpose)}
                              >
                                {Object.entries(purposeNames).map(([id, value]) => (
                                  <option key={id} value={id}>
                                    {value}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Identyfikator wypożyczenia (opcjonalnie)
                              <input
                                type="number"
                                step={1}
                                min={1}
                                max={2147483647}
                                value={relatedLoan}
                                onChange={(event) => setRelatedLoan(event.target.value)}
                              />
                            </label>
                            <button
                              className={css.primary}
                              disabled={
                                !!busy ||
                                !staffReady ||
                                !title.trim() ||
                                documentTitle.length > maxDocumentTitle
                              }
                            >
                              Przygotuj podgląd
                            </button>
                          </div>
                        )}
                      </form>
                    </details>
                  )}
                  {doc && <DocumentCard key={doc.id} doc={doc} />}
                </section>
              )}
              {tab === 'history' && (
                <section className={css.panel}>
                  <h2>Dokumenty salonu</h2>
                  <form
                    className={css.inline}
                    onSubmit={(event) => {
                      event.preventDefault()
                      setQuery(search.trim())
                      setOffset(0)
                      if (query === search.trim() && offset === 0) refresh()
                    }}
                  >
                    <label className={css.search}>
                      Szukaj w historii
                      <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        maxLength={100}
                        type="search"
                        placeholder="Nazwa lub numer dokumentu"
                      />
                    </label>
                    <button type="submit" disabled={!staffReady}>
                      Szukaj
                    </button>
                  </form>
                  {!panel.docs.length && <p>Brak dokumentów w tym widoku.</p>}
                  <ul className={css.archive}>
                    {panel.docs.map((entry) => (
                      <li key={entry.id}>
                        <button
                          type="button"
                          aria-pressed={entry.id === selected}
                          onClick={() => selectDoc(entry)}
                        >
                          <b>{entry.title}</b>
                          <span>{documentStates[entry.status] ?? entry.status}</span>
                          <small>
                            {formatStamp(entry.signedAt ?? entry.createdAt)} · {entry.author}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {(offset > 0 || panel.more) && (
                    <div className={css.inline}>
                      <button
                        type="button"
                        disabled={!offset}
                        onClick={() => setOffset((n) => Math.max(0, n - pageSize))}
                      >
                        Poprzednie
                      </button>
                      <button
                        type="button"
                        disabled={!panel.more}
                        onClick={() => setOffset((n) => n + pageSize)}
                      >
                        Następne
                      </button>
                    </div>
                  )}
                  {doc && <DocumentCard key={doc.id} doc={doc} />}
                </section>
              )}
            </div>
            <aside className={css.panel} aria-label="Sterowanie ekranem klienta">
              <h2>Tablet</h2>
              {stations && stations.length > 0 ? (
                <label>
                  Stanowisko
                  <select
                    disabled={!!busy}
                    value={station?.id ?? ''}
                    onChange={(event) => chooseStation(event.target.value)}
                  >
                    <option value="" disabled>
                      Wybierz stanowisko
                    </option>
                    {stations.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name} ·{' '}
                        {row.online
                          ? row.busy
                            ? 'zajęty'
                            : 'gotowy'
                          : row.paired
                            ? 'offline'
                            : 'niesparowany'}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>Dodaj stanowisko, aby połączyć ekran.</p>
              )}
              {station && (
                <div className={css.stationControls}>
                  <p className={online ? css.green : css.dim} role="status">
                    {online ? '● Połączony' : station.paired ? '● Brak połączenia' : '● Czeka na parowanie'}
                  </p>
                  {station.busy && !active && <p>Stanowisko jest zajęte przez innego pracownika.</p>}
                  {active && (
                    <p className={css.activeState}>
                      <b>{states[active.phase]}</b>
                      <span>{active.doc.title}</span>
                    </p>
                  )}
                  {center && enabled && doc && (
                    <div className={css.stationActions}>
                      {doc.status === 'prepared' && (
                        <>
                          <button
                            type="button"
                            className={initialLoan && initialMode === 'show' ? css.primary : undefined}
                            disabled={!!busy || !online || station.busy}
                            onClick={() => changePresentation('show')}
                          >
                            Pokaż klientowi
                          </button>
                          <button
                            className={
                              initialLoan && initialMode === 'show' && !active ? undefined : css.primary
                            }
                            type="button"
                            disabled={
                              !!busy ||
                              !online ||
                              doc.purpose === 'preview' ||
                              (station.busy &&
                                !(active?.doc.id === doc.id && ['sent', 'shown'].includes(active.phase)))
                            }
                            onClick={() => changePresentation('sign')}
                          >
                            Poproś o podpis
                          </button>
                        </>
                      )}
                      {(historyReady ||
                        (doc.purpose === 'preview' &&
                          active?.doc.id === doc.id &&
                          ['sent', 'shown'].includes(active.phase))) && (
                        <button
                          type="button"
                          disabled={!!busy || !online || (station.busy && active?.doc.id !== doc.id)}
                          onClick={() => reissueQR(doc, station)}
                        >
                          <QrCode size={18} /> Pokaż QR klientowi
                        </button>
                      )}
                    </div>
                  )}
                  {active && center && (
                    <>
                      {(active.phase !== 'signed' ||
                        active.doc.status === 'signed' ||
                        (listed?.id === active.doc.id && listed.status === 'signed')) && (
                        <FileLinks
                          doc={
                            active.phase === 'signed' &&
                            listed?.id === active.doc.id &&
                            listed.status === 'signed'
                              ? listed
                              : active.doc
                          }
                        />
                      )}
                      {active.phase === 'saving' && (
                        <button
                          type="button"
                          disabled={!!busy || !staffReady}
                          onClick={() => {
                            void run(
                              {
                                op: 'retry',
                                center,
                                station: station.id,
                                session: active.id,
                                revision: active.revision,
                              },
                              'Sprawdzam zapis…',
                            )
                          }}
                        >
                          Ponów zapis PDF
                        </button>
                      )}
                    </>
                  )}
                  <div className={css.inline}>
                    {station.busy && (active || panel.manage) && (
                      <button
                        type="button"
                        disabled={!!busy || !staffReady}
                        onClick={() => changeStationAction('clear', station)}
                      >
                        Wyczyść ekran
                      </button>
                    )}
                    {center && doc?.status === 'signed' && (
                      <button
                        type="button"
                        className={css.quiet}
                        disabled={!!busy || !staffReady}
                        onClick={() => {
                          if (window.confirm('Odwołać wszystkie aktywne kody pobrania tego PDF?'))
                            void run({ op: 'revoke', center, doc: doc.id }, 'Odwołuję dostęp…')
                        }}
                      >
                        Odwołaj dostęp QR
                      </button>
                    )}
                  </div>
                  {panel.manage && enabled && center && (
                    <details className={css.details}>
                      <summary>{station.paired ? 'Zmień lub odłącz tablet' : 'Połącz tablet'}</summary>
                      <form
                        onSubmit={async (event) => {
                          event.preventDefault()
                          if (
                            station.paired &&
                            !window.confirm('Ponowne parowanie odłączy poprzedni tablet. Kontynuować?')
                          )
                            return
                          if (await run({ op: 'pair', center, station: station.id, code }, 'Łączę tablet…'))
                            setCode('')
                        }}
                      >
                        <p>
                          Na tablecie otwórz <b>app.walldecor.pl/ekran</b> i wygeneruj kod.
                        </p>
                        <label>
                          Kod z tabletu
                          <input
                            value={code}
                            onChange={(event) => setCode(event.target.value.replace(/\s/g, '').slice(0, 12))}
                            autoComplete="off"
                            required
                            inputMode="numeric"
                          />
                        </label>
                        <button className={css.primary} disabled={!!busy || !staffReady || !code}>
                          Połącz przy tej ladzie
                        </button>
                      </form>
                      {station.paired && (
                        <button
                          type="button"
                          disabled={!!busy || !staffReady}
                          onClick={() => changeStationAction('disconnect', station)}
                        >
                          Odłącz urządzenie
                        </button>
                      )}
                    </details>
                  )}
                </div>
              )}
              {panel.admin && enabled && center && (
                <details className={css.details}>
                  <summary>Ustawienia salonu</summary>
                  <button
                    type="button"
                    disabled={!!busy || !staffReady}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Wyłączyć nowe prezentacje i przerwać dostęp do bieżących dokumentów w salonie ' +
                            centerNames[center] +
                            '?',
                        )
                      ) {
                        void run({ op: 'enable', center, enabled: false }, 'Wyłączam prezentacje…')
                      }
                    }}
                  >
                    Wyłącz prezentacje
                  </button>
                </details>
              )}
            </aside>
          </div>
        </>
      )}
    </div>
  )
}

function DocumentCard({ doc }: { doc: Doc }) {
  return (
    <div className={css.documentCard}>
      <div className={css.row}>
        <h2>{doc.title}</h2>
        <span className={css.mono}>{documentStates[doc.status] ?? doc.status}</span>
      </div>
      <p>
        {purposeNames[doc.purpose]} · {doc.pages} str.
      </p>
      {doc.signer && (
        <p>
          <b>{doc.signer}</b>
          {doc.signedAt ? ' · ' + formatStamp(doc.signedAt) : ''}
        </p>
      )}
      <FileLinks doc={doc} />
      {doc.pages > 0 && <DocumentPages doc={doc} scope="staff" />}
    </div>
  )
}
