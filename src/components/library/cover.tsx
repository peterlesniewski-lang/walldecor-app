'use client'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { Camera, Images, X } from 'lucide-react'
import css from './cover.module.css'

export type CoverRef = { revision: string } | null | undefined
const base = '/api/biblioteka/okladka/'
export function Thumbnail({ cover, large = false }: { cover: CoverRef; large?: boolean }) {
  if (!cover) return null
  return (
    <Image
      unoptimized
      src={base + cover.revision + (large ? '?size=full' : '')}
      alt=""
      width={large ? 200 : 46}
      height={large ? 260 : 60}
      className={large ? css.large : css.thumb}
    />
  )
}
export function CoverPreview({
  cover,
  name,
  large = false,
}: {
  cover: CoverRef
  name: string
  large?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (!cover) return null
  return (
    <>
      <button
        type="button"
        className={css.zoom}
        aria-haspopup="dialog"
        aria-label={'Powiększ okładkę · ' + name}
        onClick={() => setOpen(true)}
      >
        <Thumbnail cover={cover} large={large} />
      </button>
      {open &&
        createPortal(
          <Lightbox
            key={cover.revision}
            name={name}
            revision={cover.revision}
            close={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  )
}

function Lightbox({ name, revision, close }: { name: string; revision: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={css.lightbox}
      aria-label={'Okładka · ' + name}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className={css.frame}>
        <div className={css.caption}>
          <span>{name}</span>
          <button type="button" aria-label="Zamknij podgląd" onClick={close}>
            <X size={24} aria-hidden />
          </button>
        </div>
        {failed ? (
          <p role="alert">Nie udało się wczytać okładki. Odśwież listę i spróbuj ponownie.</p>
        ) : (
          <Image
            unoptimized
            loading="eager"
            src={base + revision + '?size=full'}
            alt={'Okładka katalogu ' + name}
            width={1440}
            height={1440}
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </dialog>
  )
}

// Use the phone's decoder (including HEIC where supported) and send a small, oriented JPEG.
async function prepare(file: File) {
  if (file.size > 35 * 1024 * 1024) throw Error('Wybierz zdjęcie mniejsze niż 35 MB.')
  const url = URL.createObjectURL(file)
  try {
    const img = document.createElement('img')
    img.src = url
    await img.decode()
    const scale = Math.min(1, 1440 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), 'image/jpeg', 0.9),
    )
  } catch {
    throw Error('Telefon nie odczytał tego zdjęcia. Spróbuj zrobić nowe lub wybierz JPG.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function CoverEditor({
  id,
  name,
  cover,
  large = false,
  remove = false,
  archived = false,
}: {
  id: number
  name: string
  cover: CoverRef
  large?: boolean
  remove?: boolean
  archived?: boolean
}) {
  const router = useRouter()
  const camera = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState<{ blob: Blob; url: string; previous: string } | null>(null)
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [message, say] = useState('')
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url)
    },
    [preview],
  )
  function close() {
    dialog.current?.close()
    setPreview(null)
    fail('')
  }
  async function pick(file?: File) {
    if (!file) return
    wait(true)
    fail('')
    say('')
    try {
      const blob = await prepare(file)
      setPreview({ blob, url: URL.createObjectURL(blob), previous: cover?.revision || 'new' })
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function save(deleting = false) {
    if (deleting && !confirm('Usunąć zdjęcie okładki z obu salonów?')) return
    if (!deleting && !preview) return
    wait(true)
    fail('')
    say('')
    try {
      const res = await fetch(base + id, {
        method: deleting ? 'DELETE' : 'POST',
        headers: { 'x-cover-version': deleting ? cover!.revision : preview!.previous },
        body: deleting ? undefined : preview!.blob,
      })
      const result = await res.json()
      if (!res.ok) throw Error(result.error || 'Nie udało się zapisać.')
      close()
      say(deleting ? 'Usunięto zdjęcie.' : 'Zapisano okładkę.')
      router.refresh()
    } catch (e) {
      fail(e instanceof SyntaxError ? 'Odśwież stronę i sprawdź logowanie.' : (e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (archived) return <CoverPreview cover={cover} name={name} large={large} />
  return (
    <div className={css.editor}>
      <CoverPreview cover={cover} name={name} large={large} />
      <button
        className={css.open}
        type="button"
        aria-label={(cover ? 'Zmień okładkę · ' : 'Dodaj okładkę · ') + name}
        onClick={() => {
          fail('')
          say('')
          dialog.current?.showModal()
        }}
      >
        <Camera size={17} aria-hidden />
        {cover ? 'Zmień zdjęcie' : 'Dodaj okładkę'}
      </button>
      {message && <small role="status">{message}</small>}
      <dialog
        ref={dialog}
        className={css.dialog}
        aria-label={'Okładka · ' + name}
        onCancel={(e) => {
          e.preventDefault()
          if (!busy) close()
        }}
      >
        <div className={css.bar}>
          <span>OKŁADKA · OBA SALONY</span>
          <button type="button" disabled={busy} aria-label="Zamknij" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <h2>{name}</h2>
        {preview ? (
          <Image
            unoptimized
            alt="Podgląd nowej okładki"
            src={preview.url}
            width={360}
            height={460}
            className={css.preview}
          />
        ) : (
          <Thumbnail cover={cover} large />
        )}
        <p>
          {preview
            ? cover
              ? 'Zapis zastąpi dotychczasowe zdjęcie w obu salonach.'
              : 'Sprawdź, czy widać całą okładkę.'
            : 'Ustaw katalog na wprost. Zmieść w kadrze nazwę i wszystkie rogi okładki.'}
        </p>
        <input
          hidden
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Zdjęcie z aparatu"
          onChange={(e) => {
            void pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <input
          hidden
          ref={gallery}
          type="file"
          accept="image/*"
          aria-label="Zdjęcie z galerii"
          onChange={(e) => {
            void pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {preview && (
          <button type="button" className={css.save} disabled={busy} onClick={() => save()}>
            Zapisz okładkę
          </button>
        )}
        <div className={css.choices}>
          <button type="button" disabled={busy} onClick={() => camera.current?.click()}>
            <Camera size={19} />
            {preview ? 'Zrób ponownie' : 'Zrób zdjęcie'}
          </button>
          <button type="button" disabled={busy} onClick={() => gallery.current?.click()}>
            <Images size={19} />
            Wybierz plik
          </button>
        </div>
        {busy && <p role="status">Przetwarzam zdjęcie…</p>}
        {error && <p role="alert">{error}</p>}
        {remove && cover && !preview && (
          <button type="button" className={css.remove} disabled={busy} onClick={() => save(true)}>
            Usuń okładkę
          </button>
        )}
      </dialog>
    </div>
  )
}
