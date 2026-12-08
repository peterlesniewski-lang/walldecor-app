'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, FileCheck2, LockKeyhole } from 'lucide-react'
import type { Phone, PhoneCommand } from '@/lib/display/contract'
import { callDisplay, readMessage, useRemaining } from './client'
import css from './display.module.css'

export function PhoneDownload() {
  const grant = useRef<string | null>(null)
  const generation = useRef(0)
  const submitting = useRef(false)
  const invalidCode = useRef(false)
  const [hasCode, setHasCode] = useState(false)
  const [state, setState] = useState<Phone | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(true)
  const [visible, setVisible] = useState(true)
  const seconds = useRemaining(state?.expiresAt)
  const ready = visible && !hasCode && !checking && !!state?.ready && (!state.expiresAt || seconds > 0)

  useEffect(() => {
    let request: AbortController | undefined
    function read() {
      const current = ++generation.current
      request?.abort()
      const hash = window.location.hash.slice(1)
      if (hash) {
        window.history.replaceState(window.history.state, '', window.location.pathname)
        grant.current = /^[A-Za-z0-9_-]{20,200}$/.test(hash) ? hash : null
        invalidCode.current = !grant.current
        setHasCode(!!grant.current)
        setState(null)
        setChecking(false)
        setError(grant.current ? '' : 'Ten kod QR jest nieprawidłowy.')
        setVisible(true)
        return
      }
      if (grant.current || submitting.current || invalidCode.current) {
        setVisible(true)
        return
      }
      request = new AbortController()
      setVisible(true)
      setChecking(true)
      setError('')
      void callDisplay<Phone>('phone', { op: 'status' } satisfies PhoneCommand, request.signal)
        .then((result) => {
          if (current === generation.current) setState(result)
        })
        .catch((reason) => {
          if (current === generation.current) setError(readMessage(reason))
        })
        .finally(() => {
          if (current === generation.current) setChecking(false)
        })
    }

    function hide() {
      setVisible(false)
    }
    function resume() {
      if (document.visibilityState === 'hidden') hide()
      else if (!submitting.current) read()
    }

    read()
    window.addEventListener('hashchange', read)
    window.addEventListener('pageshow', resume)
    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', resume)
    return () => {
      generation.current += 1
      request?.abort()
      window.removeEventListener('hashchange', read)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [])

  async function redeem() {
    if (!grant.current || submitting.current || checking) return
    const requested = generation.current
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const result = await callDisplay<Phone>('phone', {
        op: 'redeem',
        token: grant.current,
      } satisfies PhoneCommand)
      if (requested !== generation.current) return
      setState(result)
      if (result.ready) {
        grant.current = null
        setHasCode(false)
        // The response installs the same-origin phone cookie before this navigation.
        window.location.assign('/api/display/phone/file')
      }
    } catch (reason) {
      if (requested === generation.current) setError(readMessage(reason))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <main className={css.phone}>
      <span className={css.phoneBrand}>WallDecor</span>
      <section>
        {ready ? <FileCheck2 size={30} aria-hidden /> : <LockKeyhole size={28} aria-hidden />}
        <h1>Twoja kopia dokumentu</h1>
        {error && (
          <p role="alert" className={css.notice}>
            {error}
          </p>
        )}
        {ready ? (
          <>
            <p>Dokument jest gotowy. Możesz go zapisać na telefonie.</p>
            <a className={css.primary} href="/api/display/phone/file" download rel="noreferrer">
              <Download size={18} /> Pobierz PDF
            </a>
            {state?.expiresAt && <p className={css.mono}>Dostęp wygasa za {Math.ceil(seconds / 60)} min</p>}
          </>
        ) : visible && hasCode ? (
          <>
            <p>Pobierz dokument, który udostępnił Ci pracownik salonu.</p>
            <button
              type="button"
              className={css.primary}
              disabled={busy || checking}
              onClick={() => {
                void redeem()
              }}
            >
              <Download size={18} /> {busy ? 'Otwieram…' : 'Pobierz dokument'}
            </button>
          </>
        ) : visible && !checking ? (
          <p>Brak aktywnego dostępu. Zeskanuj aktualny kod QR z ekranu w salonie.</p>
        ) : (
          <p role="status">Sprawdzam dostęp…</p>
        )}
      </section>
    </main>
  )
}
