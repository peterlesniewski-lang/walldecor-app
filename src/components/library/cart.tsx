'use client'
import Link from 'next/link'
import { useState, useSyncExternalStore } from 'react'
import { ShoppingBag } from 'lucide-react'
import { Scanner } from '@/components/loans/scanner'
import { basketKey, parseIds } from '@/lib/loans/cart'
import { salons, type LoanCopy } from '@/lib/loans/model'
import css from './library.module.css'

export type Choice = { id: number; label: string; copy?: LoanCopy }
const event = 'wd:cart'
function subscribe(update: () => void) {
  window.addEventListener(event, update)
  window.addEventListener('pageshow', update)
  return () => {
    window.removeEventListener(event, update)
    window.removeEventListener('pageshow', update)
  }
}
function read(key: string) {
  try {
    return window.sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
export function useBasket(actor: string, center: string) {
  const key = basketKey(actor, center)
  const value = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => '',
  )
  const [error, setError] = useState('')
  function update(items: number[]) {
    if (items.length > 100) return setError('Na jednym dokumencie można wydać do 100 sztuk.')
    try {
      if (items.length) window.sessionStorage.setItem(key, items.join(','))
      else window.sessionStorage.removeItem(key)
      setError('')
      window.dispatchEvent(new Event(event))
    } catch {
      setError('Nie można zapisać koszyka w tej przeglądarce. Otwórz Wypożyczenia i skorzystaj z formularza.')
    }
  }
  return { ids: parseIds(value), update, error }
}
export function CartBar({
  center,
  choices,
  basket,
}: {
  center: string
  choices: Map<number, Choice>
  basket: ReturnType<typeof useBasket>
}) {
  const { ids, update, error } = basket
  const list = ids.map((id) => choices.get(id))
  const missing = list.some((i) => !i)
  const copies = Array.from(choices.values()).flatMap((c) => (c.copy ? [c.copy] : []))
  const selected = list.flatMap((c) => (c?.copy ? [c.copy] : []))
  const [open, expand] = useState(false)
  return (
    <aside className={css.basket} aria-label="Koszyk wzorników">
      {error && <p role="alert">{error}</p>}
      {missing && <p role="alert">Dostępność się zmieniła. Usuń niedostępne pozycje z koszyka.</p>}
      {(open || missing) && ids.length > 0 && (
        <div className={css.basketList}>
          {ids.map((id, i) => (
            <div key={id}>
              <span>{list[i]?.label ?? 'Niedostępna pozycja #' + Math.abs(id)}</span>
              <button onClick={() => update(ids.filter((n) => n !== id))}>Usuń</button>
            </div>
          ))}
          <button
            onClick={() => {
              if (window.confirm('Wyczyścić koszyk w salonie ' + salons[center] + '?')) update([])
            }}
          >
            Wyczyść koszyk
          </button>
        </div>
      )}
      <div className={css.basketLine}>
        <button onClick={() => expand(!open)} aria-expanded={open} disabled={!ids.length}>
          <ShoppingBag size={16} /> Koszyk ({ids.length}) · {salons[center]}
        </button>
        {copies.length > 0 && (
          <Scanner
            title="Skanuj do koszyka"
            source={{
              kind: 'issue',
              center,
              copies,
              selected,
              manualCount: ids.length - selected.length,
              accept: (add) => update([...ids, ...add.map((c) => c.id)]),
            }}
          />
        )}
        {ids.length > 0 && !missing && (
          <Link
            prefetch={false}
            className={css.action}
            href={'/wyp?salon=' + center + '&koszyk=' + ids.join(',')}
          >
            Wypożycz ({ids.length})
          </Link>
        )}
      </div>
      {ids.length > 0 && !open && !missing && (
        <small>
          {list
            .slice(0, 3)
            .map((i) => i?.label)
            .join(' · ')}
          {ids.length > 3 ? ' +' + (ids.length - 3) : ''}
        </small>
      )}
    </aside>
  )
}
