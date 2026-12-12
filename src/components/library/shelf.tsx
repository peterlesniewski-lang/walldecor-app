'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveShelf } from '@/app/(dashboard)/biblioteka/actions'
import { salons } from '@/lib/loans/model'
import type { Candidate } from './confirm-bar'
import css from './library.module.css'

export function ShelfForm({
  center,
  items,
  done,
}: {
  center: string
  items: Candidate[]
  done?: () => void
}) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [message, set] = useState('')
  const batch = !!done
  return (
    <form
      className={css.shelf}
      onSubmit={(e) => {
        e.preventDefault()
        const shelf = String(new FormData(e.currentTarget).get('shelf') ?? '').trim()
        if (!items.length || busy) return
        if (
          (batch || !shelf) &&
          !window.confirm(
            salons[center] +
              ' · ' +
              (shelf ? 'Ustawić lokalizację „' + shelf + '”' : 'Usunąć lokalizację') +
              ' dla ' +
              items.length +
              ' szt.?',
          )
        )
          return
        set('')
        start(async () => {
          try {
            const response = await saveShelf({ center, items, shelf })
            if (response.error) {
              set(response.error)
              return
            }
            set('Zapisano lokalizację · ' + response.count + ' szt.')
            done?.()
            router.refresh()
          } catch {
            set('Nie udało się potwierdzić zapisu. Sprawdź listę.')
          }
        })
      }}
    >
      <label>
        Regał / półka
        <input
          name="shelf"
          defaultValue={batch ? '' : items[0]?.shelf}
          placeholder="np. A-03"
          maxLength={40}
          disabled={busy}
        />
      </label>
      <button disabled={busy || !items.length}>
        {busy ? 'Zapisuję…' : batch ? 'Zapisz regał (' + items.length + ')' : 'Zapisz regał'}
      </button>
      {message && <span role="status">{message}</span>}
    </form>
  )
}
