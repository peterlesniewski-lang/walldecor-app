'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { save, saveCount } from '@/app/(dashboard)/biblioteka/actions'
import type { StockRow } from '@/lib/library/count'
import { normalize, salons } from '@/lib/loans/model'
import { TermsFields } from './terms'
import { BrandField } from './brand'
import { CoverEditor } from './cover'
import { Labels } from './labels'
import { stockLabels } from './catalog'
import css from './library.module.css'
import st from './stock.module.css'

export function Stock({
  rows,
  center,
  both,
  approve,
  legacy,
  brands,
}: {
  brands: string[]
  rows: StockRow[]
  center: string
  both: boolean
  approve: boolean
  legacy: { name: string; loanId: number }[]
}) {
  const router = useRouter()
  const [created, resetBrand] = useState(0)
  const [brand, B] = useState(''),
    [query, Q] = useState(''),
    [filter, F] = useState('todo'),
    [page, P] = useState(0)
  const [draft, D] = useState<Record<number, { quantity: number; version: string }>>({})
  const [msg, M] = useState(''),
    [error, E] = useState(''),
    [busy, start] = useTransition()
  const done = rows.filter((r) => r.verified && !r.pending).length,
    waiting = rows.filter((r) => r.pending).length
  const state = (r: StockRow) => (r.pending ? 'waiting' : r.verified ? 'done' : 'todo')
  const qty = (r: StockRow) => draft[r.id]?.quantity ?? r.quantity
  const stale = (r: StockRow) => !!draft[r.id] && draft[r.id].version !== r.version
  const found = rows.filter(
    (r) =>
      (!brand || (r.brand || '—') === brand) &&
      (filter === 'all' ||
        filter === state(r) ||
        (filter === 'stock' && r.copies.length > 0) ||
        (filter === 'missingPhoto' && r.copies.length > 0 && (!r.cover || !!draft[r.id]))) &&
      normalize([r.brand, r.title, ...r.copies.flatMap((c) => [c.code, c.shelf])].join(' ')).includes(
        normalize(query),
      ),
  )
  const last = Math.max(0, Math.ceil(found.length / 50) - 1),
    index = Math.min(page, last),
    visible = found.slice(index * 50, index * 50 + 50)
  const labels = (r: StockRow) =>
    r.copies.map((c) => ({
      id: c.id,
      code: c.code,
      name: [r.brand, r.title].filter(Boolean).join(' '),
      center: salons[center],
    }))
  function send(group: StockRow[]) {
    if (group.some(stale)) {
      E('Karta zmieniła się podczas liczenia. Odrzuć lokalną zmianę i sprawdź stan.')
      return
    }
    const losses = group.filter((r) => qty(r) < r.copies.length)
    const zeros = group.filter((r) => !qty(r)).length
    if (
      (group.length > 1 || zeros || losses.length || group.some((r) => r.stale)) &&
      !confirm(
        [
          salons[center] +
            ' · ' +
            (approve ? 'Zatwierdzić' : 'Przekazać do zatwierdzenia') +
            ' kart: ' +
            group.length +
            '?',
          'Stan zerowy: ' + zeros + '. Uwzględnij też wydania ręczne.',
          ...losses.map((r) => r.title + ' · zmniejszenie z ' + r.copies.length + ' do ' + qty(r)),
        ].join('\n'),
      )
    )
      return
    E('')
    M('')
    start(async () => {
      try {
        const result = await saveCount({
          center,
          approve,
          rows: group.map((r) => ({ id: r.id, version: r.version, quantity: qty(r) })),
        })
        if (result.error) {
          E(result.error)
          return
        }
        D((prev) => {
          const next = { ...prev }
          for (const r of group) delete next[r.id]
          return next
        })
        M(
          (approve ? 'Zatwierdzono' : 'Przekazano kierownikowi') +
            ' · ' +
            (group.length === 1 ? group[0].title : group.length + ' kart'),
        )
        P(index)
        router.refresh()
      } catch {
        E('Sprawdź połączenie i odśwież spis przed ponownym zapisem.')
      }
    })
  }
  return (
    <section className={st.sheet}>
      <div className={css.heading}>
        <h2>Spis · {salons[center]}</h2>
        {both && <Link href="/biblioteka?view=stock">Zmień salon</Link>}
      </div>
      <div className={css.count}>
        Zatwierdzone karty · {done} / {rows.length} · {Math.round((100 * done) / (rows.length || 1))}%
      </div>
      <progress value={done} max={rows.length || 1} />
      <p>
        Do policzenia {rows.length - done - waiting} · Czeka na zatwierdzenie {waiting}. Spis obejmuje też
        karty bez sztuk w tym salonie.
      </p>
      <p>
        Podaj łączną liczbę sztuk. Licznik już uwzględnia przypisane wypożyczenia i naprawy.{' '}
        {approve ? 'Zatwierdzenie zmienia stan Biblioteki.' : 'Zapis trafi do kierownika lub administratora.'}
      </p>
      {!!legacy.length && (
        <details className={st.warning}>
          <summary>Wydania bez kodu · {legacy.length}. Uwzględnij je ręcznie w liczbie sztuk.</summary>
          {legacy.map((l, i) => (
            <p key={i}>
              #{l.loanId} · {l.name}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>+ Dodaj brakujący wzornik</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget,
              data = new FormData(form)
            E('')
            M('')
            start(async () => {
              try {
                const result = await save(data)
                if (result.error) {
                  E(result.error)
                  return
                }
                Q(String(data.get('name')))
                B('')
                F('todo')
                P(0)
                form.reset()
                resetBrand((n) => n + 1)
                M('Dodano kartę. Ustaw liczbę sztuk i zapisz spis.')
                router.refresh()
              } catch {
                E('Sprawdź, czy karta została utworzona.')
              }
            })
          }}
        >
          <input type="hidden" name="kind" value="new" />
          <BrandField key={created} names={brands} />
          <label>
            Wzornik
            <input name="name" required maxLength={150} />
          </label>
          <TermsFields />
          <button disabled={busy}>Dodaj kartę</button>
        </form>
      </details>
      <div className={css.tools}>
        <label>
          Szukaj
          <input
            type="search"
            placeholder="Wzornik lub kod"
            value={query}
            onChange={(e) => {
              Q(e.target.value)
              P(0)
            }}
          />
        </label>
        <label>
          Producent
          <select
            value={brand}
            onChange={(e) => {
              B(e.target.value)
              P(0)
            }}
          >
            <option value="">Wszyscy producenci</option>
            {Array.from(new Set(rows.map((r) => r.brand || '—'))).map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <label>
          Widok
          <select
            value={filter}
            onChange={(e) => {
              F(e.target.value)
              P(0)
            }}
          >
            <option value="todo">Do policzenia</option>
            <option value="waiting">Do zatwierdzenia · {waiting}</option>
            <option value="done">Zatwierdzone</option>
            <option value="stock">Z egzemplarzami</option>
            <option value="missingPhoto">Egzemplarze bez zdjęcia</option>
            <option value="all">Wszystkie</option>
          </select>
        </label>
      </div>
      <div className={css.count}>
        Wyniki · {found.length} / Strona {index + 1} z {last + 1}
      </div>
      <div className={css.tools}>
        <button
          disabled={
            busy || !visible.length || visible.some((r) => stale(r) || (approve && !!r.review) || r.stale)
          }
          onClick={() => send(visible)}
        >
          {approve ? 'Zatwierdź' : 'Przekaż'} widoczne · {visible.length}
        </button>
        <Labels items={visible.flatMap(labels)} />
      </div>
      <small>
        Akcje zbiorcze dotyczą tej strony. Etykiety obejmują istniejące egzemplarze. Nowe kody powstaną po
        zatwierdzeniu.
      </small>
      {!!Object.keys(draft).length && (
        <p>Policzono bez zapisu · {Object.keys(draft).length}. Zapisz przed opuszczeniem spisu.</p>
      )}
      <div className={st.feedback} aria-live="polite">
        {error ? <p role="alert">{error}</p> : msg && <p role="status">{msg}</p>}
      </div>
      {!visible.length && <p>Brak kart w tym widoku. Zmień filtr lub dodaj wzornik.</p>}
      {visible.map((r) => {
        const loans = r.copies.filter((c) => c.busy).length,
          repair = r.copies.filter((c) => c.status === 'repair').length
        const adjust = (quantity: number) => D({ ...draft, [r.id]: { quantity, version: r.version } })
        return (
          <div key={r.id} className={st.row}>
            <div>
              <small>
                {r.brand || 'Bez producenta'} ·{' '}
                {r.pending ? 'Do zatwierdzenia' : r.verified ? 'Zatwierdzono' : 'Do policzenia'}
              </small>
              <Link href={'/biblioteka?id=' + r.id} target="_blank">
                {r.title}
              </Link>
              <small>
                {stockLabels[r.source] || 'Brak danych z arkusza'} · W ewidencji {r.copies.length} · U
                klientów {loans} · W naprawie {repair}
              </small>
              <CoverEditor id={r.id} name={[r.brand, r.title].filter(Boolean).join(' ')} cover={r.cover} />
              {r.by && (
                <small>
                  Ostatni spis · {r.by} ·{' '}
                  {new Date(r.date!).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                  {r.approved && ' · zatwierdzenie ' + r.approved}
                </small>
              )}
              {r.review && <p>Administrator musi rozstrzygnąć uwagi na karcie przed zatwierdzeniem.</p>}
              {r.stale && <p role="alert">Stan zmienił się po zgłoszeniu. Sprawdź ponownie.</p>}
              {!!r.copies.length && (
                <details>
                  <summary>Kody i druk · {r.copies.length}</summary>
                  {r.copies.map((c) => (
                    <p key={c.id}>
                      <code>{c.code}</code> {c.shelf && 'Regał ' + c.shelf}{' '}
                      {c.busy ? 'U klienta' : c.status === 'repair' ? 'W naprawie' : ''}
                    </p>
                  ))}
                  <Labels items={labels(r)} />
                </details>
              )}
            </div>
            <div className={st.step}>
              <button
                aria-label={'Odejmij · ' + r.title}
                disabled={busy || stale(r) || qty(r) <= loans + repair}
                onClick={() => adjust(qty(r) - 1)}
              >
                −
              </button>
              <output aria-label={'Razem · ' + r.title}>{qty(r)}</output>
              <button
                aria-label={'Dodaj · ' + r.title}
                disabled={busy || stale(r) || qty(r) >= 100}
                onClick={() => adjust(qty(r) + 1)}
              >
                +
              </button>
            </div>
            <div>
              <button disabled={busy || stale(r) || (approve && !!r.review)} onClick={() => send([r])}>
                {approve ? (qty(r) ? 'Zatwierdź' : 'Potwierdź brak') : 'Przekaż wynik'}
              </button>
              {draft[r.id] && (
                <button
                  className={st.undo}
                  disabled={busy}
                  onClick={() =>
                    D((prev) => {
                      const next = { ...prev }
                      delete next[r.id]
                      return next
                    })
                  }
                >
                  {stale(r) ? 'Stan zmieniony · odrzuć wpis' : 'Cofnij zmianę'}
                </button>
              )}
            </div>
          </div>
        )
      })}
      {!!last && (
        <div className={css.tools}>
          <button disabled={!index} onClick={() => P(index - 1)}>
            Poprzednia
          </button>
          <button disabled={index >= last} onClick={() => P(index + 1)}>
            Następna
          </button>
        </div>
      )}
    </section>
  )
}
