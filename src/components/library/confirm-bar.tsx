'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ShelfForm } from './shelf'
import { approveBatch } from '@/app/(dashboard)/biblioteka/actions'
import { salons } from '@/lib/loans/model'
import css from './library.module.css'

export type Candidate = { id: number; collectionId: number; updated: string; code: string; shelf?: string }
export function ConfirmBar({
  shelfMode = false,
  center,
  options,
  selected,
  choose,
  skipped,
  close,
}: {
  shelfMode?: boolean
  center: string
  options: Candidate[]
  selected: Candidate[]
  choose: (items: Candidate[]) => void
  skipped: number
  close: () => void
}) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [message, set] = useState('')
  function submit() {
    if (
      !window.confirm(
        salons[center] +
          ' · Do potwierdzenia ' +
          selected.length +
          ' szt. Czy wszystkie są w salonie i nadają się do wypożyczenia? Pełny spis zatwierdza się osobno.',
      )
    )
      return
    set('')
    start(async () => {
      try {
        const result = await approveBatch({ center, items: selected })
        if (result.error) {
          set(result.error)
          return
        }
        choose([])
        set('Potwierdzono ' + result.count + ' szt. w salonie ' + salons[center] + '.')
        router.refresh()
      } catch {
        set('Nie udało się potwierdzić zapisu. Odśwież listę.')
      }
    })
  }
  return (
    <div
      className={css.confirmBar}
      aria-label={shelfMode ? 'Lokalizacja egzemplarzy' : 'Potwierdzanie egzemplarzy'}
      role="region"
    >
      <div aria-live="polite">
        <strong>
          {salons[center]} · Wybrano {selected.length} z {options.length} szt.
        </strong>
        <small>Pominięte kolekcje · {skipped}</small>
      </div>
      <button
        disabled={busy || !options.length}
        onClick={() => {
          set('')
          choose(options)
        }}
      >
        Zaznacz wszystkie wyniki ({options.length})
      </button>
      {shelfMode ? (
        <ShelfForm center={center} items={selected} done={() => choose([])} />
      ) : (
        <button disabled={busy || !selected.length} onClick={submit}>
          {busy ? 'Zapisuję…' : 'Potwierdź wybrane (' + selected.length + ')'}
        </button>
      )}
      <button className={css.secondary} disabled={busy || !selected.length} onClick={() => choose([])}>
        Odznacz
      </button>
      <button className={css.secondary} disabled={busy} onClick={close}>
        Zakończ wybór
      </button>
      {message && <span role="status">{message}</span>}
    </div>
  )
}
