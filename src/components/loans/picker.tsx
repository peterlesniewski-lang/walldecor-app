import { Where } from '@/components/library/where'
import { Thumbnail } from '@/components/library/cover'
import { useState } from 'react'
import {
  matchCopy,
  normalize,
  coverName,
  type CatalogName,
  type NamedCover,
  type LoanCopy,
} from '@/lib/loans/model'
import css from './loans.module.css'

export function CopyPicker({
  copies,
  selected,
  setSelected,
  refresh,
  validation,
  transition,
}: {
  copies: LoanCopy[]
  selected: LoanCopy[]
  setSelected: (copies: LoanCopy[]) => void
  refresh: () => void
  transition?: {
    catalog: CatalogName[]
    covers: Map<string, NamedCover>
    names: string[]
    open: Set<string>
    add: (name: string) => void
  }
  validation?: Pick<React.AriaAttributes, 'aria-invalid' | 'aria-describedby'>
}) {
  const [query, setQuery] = useState('')
  const [last, added] = useState('')
  const [limit, more] = useState(40)
  const [showBusy, setShowBusy] = useState(false)
  const matches = copies.flatMap((copy) => {
    if ((!showBusy && copy.busy) || selected.some((c) => c.id === copy.id)) return []
    const design = matchCopy(copy, query)
    return design === undefined ? [] : [{ copy, design }]
  })
  const coded = new Set(copies.map((c) => normalize(c.name)))
  const chosen = new Set(transition?.names.map(normalize))
  const total = selected.length + (transition?.names.length ?? 0)
  const terms = query
    .split(/[\s+]+/)
    .map(normalize)
    .filter(Boolean)
  const names =
    transition?.catalog.filter((c) => {
      const key = normalize(c.name)
      if (coded.has(key) || chosen.has(key) || (!showBusy && transition.open.has(key))) return false
      const text = normalize([c.name, c.brand, c.aliases, c.tags].join('|'))
      return terms.every((t) => text.includes(t))
    }) ?? []
  const count = matches.length + names.length
  return (
    <>
      {selected.map((copy) => {
        const current = copies.find((c) => c.id === copy.id)
        return (
          <div key={copy.id} className={css.line}>
            <span>
              <Thumbnail cover={current?.cover} />
              {current?.name ?? copy.name} · {copy.code}
              {(!current || current.busy || current.manualConflict) && (
                <span role="alert"> · Niedostępny, usuń z wydania</span>
              )}
            </span>
            <button
              type="button"
              aria-label={'Usuń ' + copy.code}
              onClick={() => setSelected(selected.filter((c) => c.id !== copy.id))}
            >
              Usuń
            </button>
          </div>
        )
      })}
      <label>
        {transition ? 'Szukaj w Bibliotece' : 'Szukaj egzemplarza'}
        <input
          type="search"
          {...validation}
          placeholder="Marka, kolekcja, kod, wzór lub tag"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            more(40)
            added('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
        />
      </label>
      <label className={css.check}>
        <input type="checkbox" checked={showBusy} onChange={(e) => setShowBusy(e.target.checked)} />
        Pokaż również wypożyczone
      </label>
      <small role="status">
        {last && transition?.names.includes(last) && (
          <>
            Dodano bez kodu · {last}
            <br />
          </>
        )}
        Wybrano {total} z maks. 100 · Wyniki {count}
      </small>
      <div className={css.copies}>
        {matches.slice(0, limit).map(({ copy, design }) => (
          <button
            type="button"
            key={copy.id}
            disabled={copy.busy || copy.manualConflict || total >= 100}
            onClick={() => {
              setSelected([...selected, copy])
              setQuery('')
            }}
          >
            <span>
              <Thumbnail cover={copy.cover} />
              {copy.name} · <code>{copy.code}</code>
              <Where shelf={copy.shelf} due={copy.due} />
              {design && <small>Pasuje {design}</small>}
            </span>
            <span>
              {copy.busy ? 'Wypożyczony' : copy.manualConflict ? 'Sprawdź wpis bez kodu' : '＋ Dodaj'}
            </span>
          </button>
        ))}
        {transition &&
          names.slice(0, Math.max(0, limit - matches.length)).map((c) => {
            const busy = transition.open.has(normalize(c.name))
            return (
              <button
                type="button"
                key={'name' + c.id}
                disabled={busy || total >= 100}
                onClick={() => {
                  added(c.name)
                  transition.add(c.name)
                  setQuery('')
                  more(40)
                }}
              >
                <span>
                  <Thumbnail cover={transition.covers.get(coverName(c.name))} />
                  {c.name}
                  <small>Bez kodu · sprawdź obecność w salonie</small>
                </span>
                <span>{busy ? 'Wydany po nazwie' : '＋ Dodaj'}</span>
              </button>
            )
          })}
        {count > limit && (
          <button type="button" onClick={() => more(limit + 40)}>
            Pokaż kolejne
          </button>
        )}
        {!count && (
          <p>
            {transition
              ? 'Brak wyników. Możesz wpisać nazwę ręcznie poniżej.'
              : 'Brak pasujących egzemplarzy.'}
          </p>
        )}
      </div>
      <div className={css.line}>
        <a href="/biblioteka?request=1" target="_blank" rel="noopener">
          Brakuje książki? Zgłoś w Bibliotece ↗
        </a>
        <button type="button" className={css.link} onClick={refresh}>
          Odśwież listę
        </button>
      </div>
    </>
  )
}
