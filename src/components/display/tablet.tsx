'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CircleCheck, Maximize, TabletSmartphone, WifiOff } from 'lucide-react'
import type { Active, Tablet, TabletCommand } from '@/lib/display/contract'
import {
  callDisplay,
  centerNames,
  DisplayRequestError,
  readMessage,
  useDisplayPoll,
  useRemaining,
} from './client'
import { DocumentPages } from './document'
import { SignaturePad } from './signature-pad'
import css from './display.module.css'

type Action = Exclude<TabletCommand, { op: 'pairStart' | 'poll' }>

const warningAtSeconds = 30
const lostAfterMs = 15_000

function DownloadCode({ grant }: { grant: NonNullable<Active['grant']> }) {
  const [image, setImage] = useState('')
  const [error, setError] = useState(false)
  const seconds = useRemaining(grant.expiresAt)

  useEffect(() => {
    let disposed = false
    const address = new URL('/odbior', window.location.origin)
    address.hash = grant.token
    void import('qrcode')
      .then(({ toDataURL }) =>
        toDataURL(address.toString(), { width: 340, errorCorrectionLevel: 'M', margin: 4 }),
      )
      .then((url) => {
        if (!disposed) setImage(url)
      })
      .catch(() => {
        if (!disposed) setError(true)
      })
    return () => {
      disposed = true
    }
  }, [grant.token])

  if (!seconds) return <p>Kod wygasł. Poproś pracownika o nowy, jeśli potrzebujesz kopii.</p>
  return (
    <section className={css.downloadCode} aria-label="Odbiór kopii przez kod QR">
      <h2>Pobierz swoją kopię</h2>
      <p>Otwórz aparat telefonu i zeskanuj kod.</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image && <img src={image} alt="Kod QR do pobrania PDF" width={240} height={240} />}
      {!image && !error && <p role="status">Przygotowuję kod QR…</p>}
      {error && <p role="alert">Nie można wyświetlić kodu. Poproś pracownika o nowy.</p>}
      <p className={css.mono}>Ważny jeszcze {seconds} s</p>
    </section>
  )
}

function ActiveDocument({
  active,
  send,
  busy,
}: {
  active: Active
  send: (action: Action) => Promise<boolean>
  busy: boolean
}) {
  const [signer, setSigner] = useState('')
  const [ink, setInk] = useState<HTMLCanvasElement | null>(null)
  const [decision, setDecision] = useState<'correct' | 'refuse' | 'close' | null>(null)
  const [ready, setReady] = useState(false)
  const [ackFailed, setAckFailed] = useState(false)
  const ackInFlight = useRef(false)
  const seconds = useRemaining(active.expiresAt)
  const phase = active.phase
  const canExtend = phase === 'sent' || phase === 'shown' || phase === 'sign'

  async function acknowledge() {
    if (ready || ackInFlight.current || !canExtend) return
    ackInFlight.current = true
    setAckFailed(false)
    try {
      const confirmed = await send({ op: 'shown', session: active.id, revision: active.revision })
      setReady(confirmed)
      setAckFailed(!confirmed)
    } finally {
      ackInFlight.current = false
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || !ink || !seconds || busy || !signer.trim()) return
    await send({
      op: 'sign',
      session: active.id,
      revision: active.revision,
      signer: signer.trim(),
      signature: ink.toDataURL('image/png'),
    })
  }

  async function act(op: 'extend' | 'close' | 'correct' | 'refuse' | 'retry') {
    await send({ op, session: active.id, revision: active.revision })
  }

  if (!seconds && canExtend) {
    return (
      <div className={css.tabletMessage}>
        <h1>Czas wyświetlania upłynął</h1>
        <p>Poproś pracownika o ponowne pokazanie dokumentu.</p>
      </div>
    )
  }

  if (phase === 'saving') {
    return (
      <div className={css.tabletMessage}>
        <h1>Zapis dokumentu</h1>
        <p role="status">Poczekaj na potwierdzenie. Podpisu nie trzeba składać ponownie.</p>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void act('retry')
          }}
        >
          Sprawdź zapis
        </button>
      </div>
    )
  }

  if (phase === 'signed') {
    return (
      <div className={css.tabletMessage}>
        <CircleCheck size={38} aria-hidden />
        <h1>Dziękujemy</h1>
        {active.doc.signedAt && <p>Potwierdzenie zostało zapisane.</p>}
        {active.grant ? (
          <DownloadCode key={active.grant.token} grant={active.grant} />
        ) : (
          <p>Możesz poprosić pracownika o kopię PDF.</p>
        )}
        <button
          type="button"
          className={css.primary}
          disabled={busy}
          onClick={() => {
            void act('close')
          }}
        >
          Zakończ
        </button>
      </div>
    )
  }

  if (!canExtend) {
    return (
      <div className={css.tabletMessage}>
        <h1>
          {phase === 'correction'
            ? 'Poprawka zgłoszona'
            : phase === 'refused'
              ? 'Odmowa zapisana'
              : 'Prezentacja zakończona'}
        </h1>
        <p>Pracownik może wyświetlić kolejny dokument.</p>
      </div>
    )
  }

  return (
    <main className={css.tabletDocument}>
      <div className={css.documentHeading}>
        <h1>{active.doc.title}</h1>
        {seconds <= warningAtSeconds && (
          <div className={css.notice}>
            <p role="status">Dokument zniknie za {seconds} s.</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void act('extend')
              }}
            >
              Potrzebuję więcej czasu
            </button>
          </div>
        )}
      </div>
      <DocumentPages
        doc={active.doc}
        scope="tablet"
        assetVersion={active.id + ':' + active.revision}
        onReady={() => {
          void acknowledge()
        }}
        onFailure={() => setReady(false)}
      />
      {ackFailed && (
        <div className={css.notice} role="alert">
          <p>Wyświetlenie dokumentu wymaga potwierdzenia połączenia.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void acknowledge()
            }}
          >
            Połącz ponownie
          </button>
        </div>
      )}
      {active.grant && <DownloadCode key={active.grant.token} grant={active.grant} />}
      {phase === 'sign' && (
        <form onSubmit={submit} className={css.signForm} autoComplete="off">
          <h2>Potwierdzenie klienta</h2>
          <p>{active.doc.statement}</p>
          <label>
            Imię i nazwisko podpisującego
            <input
              type="text"
              name="signer"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              required
              minLength={2}
              maxLength={120}
              value={signer}
              disabled={busy}
              onChange={(e) => setSigner(e.target.value)}
            />
          </label>
          <SignaturePad disabled={busy || !ready} onChange={setInk} />
          <div className={css.inline}>
            <button
              type="submit"
              className={css.primary}
              disabled={busy || !ready || !ink || signer.trim().length < 2}
            >
              {busy ? 'Zapisywanie…' : 'Podpisz i potwierdź'}
            </button>
            <button type="button" className={css.quiet} disabled={busy} onClick={() => setDecision('refuse')}>
              Odmów
            </button>
          </div>
        </form>
      )}
      <div className={css.documentActions}>
        <button type="button" disabled={busy} onClick={() => setDecision('correct')}>
          Zgłoś poprawkę
        </button>
        {phase !== 'sign' && (
          <button type="button" disabled={busy} onClick={() => setDecision('close')}>
            Zakończ
          </button>
        )}
      </div>
      {decision && (
        <section className={css.notice} aria-label="Potwierdź decyzję">
          <p>
            {decision === 'correct'
              ? 'Czy zgłosić pracownikowi potrzebę poprawki?'
              : decision === 'refuse'
                ? 'Czy odmówić podpisania tego dokumentu?'
                : 'Czy zakończyć podgląd dokumentu?'}
          </p>
          <div className={css.inline}>
            <button
              className={css.primary}
              type="button"
              disabled={busy}
              onClick={() => {
                void act(decision)
              }}
            >
              Potwierdź
            </button>
            <button type="button" onClick={() => setDecision(null)}>
              Wróć do dokumentu
            </button>
          </div>
        </section>
      )}
    </main>
  )
}

export function TabletScreen() {
  const [state, setState] = useState<Tablet | null>(null)
  const [shown, setShown] = useState(false)
  const [connected, setConnected] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const operation = useRef(0)
  const lastSeen = useRef(0)
  const waitingAt = useRemaining(state?.expiresAt)

  function update(data: Tablet) {
    lastSeen.current = performance.now()
    setState((previous) =>
      !data.paired && data.expiresAt && !data.code && previous?.code && previous.expiresAt === data.expiresAt
        ? { ...data, code: previous.code }
        : data,
    )
    const online = navigator.onLine !== false
    setConnected(online)
    setShown(online && document.visibilityState !== 'hidden')
  }

  const refresh = useDisplayPoll(
    async (signal) => {
      const observed = operation.current
      const data = await callDisplay<Tablet>('tablet', { op: 'poll' }, signal)
      return operation.current === observed && !writing.current ? data : null
    },
    (data) => (data?.active ? 2_000 : data?.paired ? 5_000 : 3_000),
    (data) => {
      if (data) update(data)
    },
    (reason) => {
      if (reason instanceof DisplayRequestError && (reason.status === 401 || reason.status === 403)) {
        setState({ paired: false })
        setShown(false)
        setError(readMessage(reason))
      }
    },
  )

  useEffect(() => {
    const guard = window.setInterval(() => {
      if (performance.now() - lastSeen.current >= lostAfterMs) {
        setConnected(false)
        setShown(false)
      }
    }, 500)
    const hide = () => setShown(false)
    const visibility = () => {
      if (document.visibilityState === 'hidden') hide()
    }
    const offline = () => {
      setConnected(false)
      hide()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', hide)
    window.addEventListener('offline', offline)
    return () => {
      window.clearInterval(guard)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('offline', offline)
    }
  }, [])

  async function send(command: TabletCommand) {
    if (writing.current) return false
    writing.current = true
    operation.current += 1
    setBusy(true)
    setError('')
    try {
      const result = await callDisplay<Tablet>('tablet', command)
      update(result)
      return true
    } catch (reason) {
      setError(readMessage(reason))
      if (reason instanceof DisplayRequestError && [401, 403, 409, 410].includes(reason.status))
        setShown(false)
      return false
    } finally {
      writing.current = false
      setBusy(false)
      refresh()
    }
  }

  const active = shown && connected ? state?.active : undefined
  return (
    <div className={css.tablet}>
      {state?.paired && shown && connected && !active ? (
        <main className={css.welcome}>
          <div>
            <p className={css.wordmark}>WallDecor</p>
            <h1>Witamy w salonie</h1>
            {state.center && <p>{centerNames[state.center]}</p>}
          </div>
          {document.fullscreenEnabled && (
            <button
              type="button"
              className={css.fullscreen}
              aria-label="Tryb pełnoekranowy"
              onClick={() => {
                void document.documentElement.requestFullscreen().catch(() => {})
              }}
            >
              <Maximize size={20} />
            </button>
          )}
        </main>
      ) : (
        <>
          <header className={css.tabletBar}>
            <b>WallDecor</b>
            <span>{state?.center && centerNames[state.center]}</span>
          </header>
          {error && (
            <p role="alert" className={css.tabletAlert}>
              {error}
            </p>
          )}
          {active ? (
            <ActiveDocument key={active.id + ':' + active.revision} active={active} busy={busy} send={send} />
          ) : state?.paired ? (
            <main className={css.tabletMessage}>
              {!connected && <WifiOff size={28} aria-hidden />}
              <h1>{connected ? 'Przywracanie podglądu' : 'Połączenie przerwane'}</h1>
              <p>Gdy połączenie wróci, tablet sprawdzi aktualny dokument.</p>
              <button type="button" onClick={refresh}>
                Sprawdź połączenie
              </button>
            </main>
          ) : (
            <main className={css.tabletMessage}>
              <TabletSmartphone size={30} aria-hidden />
              <h1>Połącz tablet ze stanowiskiem</h1>
              {state?.code && waitingAt > 0 ? (
                <>
                  <p>Wpisz kod w module Ekran klienta na komputerze pracownika.</p>
                  <output className={css.pairCode} aria-label="Kod parowania">
                    {state.code}
                  </output>
                  <p className={css.mono}>
                    Ważny jeszcze {Math.floor(waitingAt / 60)}:{String(waitingAt % 60).padStart(2, '0')}
                  </p>
                </>
              ) : (
                <button
                  className={css.primary}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void send({ op: 'pairStart' })
                  }}
                >
                  {busy ? 'Generuję kod…' : 'Wygeneruj kod parowania'}
                </button>
              )}
            </main>
          )}
        </>
      )}
    </div>
  )
}
