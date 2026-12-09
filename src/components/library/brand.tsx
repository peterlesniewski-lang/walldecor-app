'use client'
import { useState } from 'react'
import { brandKey, canonicalBrand } from '@/lib/library/names'

export function BrandField({ names, initial = '' }: { names: string[]; initial?: string }) {
  const [choice, choose] = useState(canonicalBrand(initial, names))
  const [draft, write] = useState('')
  const existing = names.find((n) => brandKey(n) === brandKey(draft))
  const adding = choice === ':new:'
  return (
    <>
      <label>
        Producent
        <select name={adding ? undefined : 'brand'} value={choice} onChange={(e) => choose(e.target.value)}>
          <option value="">Bez producenta</option>
          {names.map((n) => (
            <option key={n}>{n}</option>
          ))}
          <option value=":new:">＋ Dodaj nowego producenta</option>
        </select>
      </label>
      {adding && (
        <>
          <label>
            Nowy producent
            <input
              name="brand"
              required
              maxLength={100}
              pattern=".*\S.*"
              title="Wpisz nazwę producenta"
              value={draft}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          {existing && <small role="status">Ten producent już istnieje. Użyjemy nazwy „{existing}”.</small>}
        </>
      )}
    </>
  )
}
