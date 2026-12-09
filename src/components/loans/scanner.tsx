'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ScanLine, X } from 'lucide-react'
import { documentLabel, labelId, resolveScan, transfer, type Read, type Source } from '@/lib/loans/scan'
import css from './loans.module.css'

export function Scanner({ title, source }: { title: string; source: Source }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        <ScanLine size={18} />
        {title}
      </button>
      {open && <Session source={source} close={() => setOpen(false)} />}
    </>
  )
}

function Session({ source, close }: { source: Source; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [attempt, retry] = useState(0)
  const [camera, setCamera] = useState('')
  const [{ batch, message, warning }, set] = useState({
    batch: [] as Read[],
    message: 'Pokaż jeden kod na raz. Po odczycie podsuń kolejny.',
    warning: false,
  })
  const latest = useRef(source)
  useLayoutEffect(() => {
    latest.current = source
  }, [source])
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    const player = video.current!
    let stream: MediaStream | undefined,
      timer: number | undefined,
      stopped = false,
      previous = '',
      lastSeen = 0
    function stop(reason?: string) {
      if (stopped) return
      stopped = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      player.srcObject = null
      if (reason) setCamera(reason)
    }
    const pause = () => stop('Aparat wstrzymany. Lista została zachowana.')
    const visibility = () => {
      if (document.hidden) pause()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', pause)
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia)
          return stop('Aparat jest niedostępny. Otwórz aplikację przez HTTPS lub wybierz wzorniki ręcznie.')
        const decode = (await import('jsqr')).default
        if (stopped) return
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        })
        if (stopped) {
          media.getTracks().forEach((t) => t.stop())
          return
        }
        stream = media
        media.getVideoTracks()[0].onended = pause
        player.srcObject = media
        await player.play()
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        function frame() {
          if (stopped) return
          try {
            const w = player.videoWidth,
              h = player.videoHeight,
              side = Math.min(w, h),
              size = Math.min(600, side)
            if (side && player.readyState >= 2) {
              if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size
              ctx.drawImage(player, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size)
              const raw = decode(ctx.getImageData(0, 0, size, size).data, size, size, {
                inversionAttempts: 'dontInvert',
              })?.data
              const now = performance.now()
              if (raw) {
                if (raw !== previous || now - lastSeen > 850) {
                  const id = labelId(raw, location.origin),
                    current = latest.current
                  set((state) => {
                    const result = id
                      ? resolveScan(current, state.batch, id)
                      : 'To nie jest etykieta wzornika WallDecor.'
                    return typeof result === 'string'
                      ? { ...state, message: result, warning: true }
                      : { batch: [...state.batch, result], message: 'Dodano ' + result.label, warning: false }
                  })
                }
                previous = raw
                lastSeen = now
              }
            }
            timer = window.setTimeout(frame, 150)
          } catch {
            stop('Nie udało się odczytać obrazu. Spróbuj ponownie.')
          }
        }
        frame()
      } catch {
        stop('Nie udało się otworzyć aparatu. Zezwól na dostęp w przeglądarce lub wybierz wzorniki ręcznie.')
      }
    }
    void start()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', pause)
    }
  }, [attempt])
  const issue = source.kind === 'issue',
    loan = batch[0]?.loan
  return (
    <dialog
      ref={dialog}
      className={css.scanner}
      aria-label="Skaner QR"
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
    >
      <div className={css.scanBody}>
        <small>{issue ? 'WYDANIE' : 'ZWROT'} / QR</small>
        <h2>{issue ? 'Skanuj wzorniki' : 'Skanuj zwrot'}</h2>
        {!issue && <p>{loan ? documentLabel(loan) : 'Skanuj wzorniki z jednego wypożyczenia.'}</p>}
        <video ref={video} hidden={!!camera} muted playsInline autoPlay aria-label="Podgląd aparatu" />
        {camera && (
          <div role="alert">
            {camera}{' '}
            <button
              type="button"
              onClick={() => {
                setCamera('')
                retry((n) => n + 1)
              }}
            >
              Włącz aparat
            </button>
          </div>
        )}
        <div className={css.scanStatus} role="status" data-warning={warning}>
          {message}
        </div>
        <strong>Zeskanowano · {batch.length}</strong>
        <ul>
          {[...batch].reverse().map((x) => (
            <li key={x.copyId}>
              {x.label}
              <button
                type="button"
                aria-label={'Usuń ' + x.label}
                onClick={() =>
                  set((s) => ({
                    batch: s.batch.filter((b) => b.copyId !== x.copyId),
                    message: 'Usunięto z listy.',
                    warning: false,
                  }))
                }
              >
                <X size={18} />
              </button>
            </li>
          ))}
        </ul>
        <small>Sprawdzisz listę w formularzu przed zapisem.</small>
      </div>
      <div className={css.scanActions}>
        <button type="button" onClick={close}>
          Anuluj
        </button>
        <button
          type="button"
          className={css.primary}
          disabled={!batch.length}
          onClick={() => {
            if (transfer(source, batch)) close()
            else
              set((s) => ({
                ...s,
                message: 'Stan się zmienił. Sprawdź listę i zeskanuj ponownie.',
                warning: true,
              }))
          }}
        >
          {issue ? 'Dodaj' : 'Do zwrotu'} ({batch.length})
        </button>
      </div>
    </dialog>
  )
}
