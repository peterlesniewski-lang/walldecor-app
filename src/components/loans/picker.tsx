import { Thumbnail } from '@/components/library/cover'
import { useState } from 'react'
import { matchCopy, type LoanCopy } from '@/lib/loans/model'
import css from './loans.module.css'

export function CopyPicker({
  copies,
  selected,
  setSelected,
  refresh,
  validation,
}: {
  copies: LoanCopy[]
  selected: LoanCopy[]
  setSelected: (copies: LoanCopy[]) => void
  refresh: () => void
  validation?: Pick<React.AriaAttributes, 'aria-invalid' | 'aria-describedby'>
}) {
  const [query, setQuery] = useState('')
  const [showBusy, setShowBusy] = useState(false)
  const matches = copies.flatMap((copy) => {
    if ((!showBusy && copy.busy) || selected.some((c) => c.id === copy.id)) return []
    const design = matchCopy(copy, query)
    return design === undefined ? [] : [{ copy, design }]
  })
  return (
    <>
      {selected.map((copy) => {
        const current = copies.find((c) => c.id === copy.id)
        return (
          <div key={copy.id} className={css.line}>
            <span>
              <Thumbnail cover={current?.cover} />
              {current?.name ?? copy.name} · {copy.code}
              {(!current || current.busy) && <span role="alert"> · Niedostępny, usuń z wydania</span>}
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
        Szukaj egzemplarza
        <input
          type="search"
          {...validation}
          placeholder="Marka, kolekcja, kod, wzór lub tag"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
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
        Wybrano {selected.length} z maks. 100 · Pozostałe wyniki {matches.length}
      </small>
      <div className={css.copies}>
        {matches.map(({ copy, design }) => (
          <button
            type="button"
            key={copy.id}
            disabled={copy.busy || selected.length >= 100}
            onClick={() => {
              setSelected([...selected, copy])
              setQuery('')
            }}
          >
            <span>
              <Thumbnail cover={copy.cover} />
              {copy.name} · <code>{copy.code}</code>
              {design && <small>Pasuje {design}</small>}
            </span>
            <span>{copy.busy ? 'Wypożyczony' : '＋ Dodaj'}</span>
          </button>
        ))}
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
