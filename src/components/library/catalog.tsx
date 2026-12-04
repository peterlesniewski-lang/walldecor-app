'use client'
import Link from 'next/link'
import { compareLabels, parts } from '@/lib/library/names'
import { useMemo, useState } from 'react'
import { matchCopy, salons } from '@/lib/loans/model'
import css from './library.module.css'
export const stockLabels: Record<string, string> = {
  yes: 'Tak wg arkusza',
  no: 'Brak wg arkusza',
  unknown: 'Nie ustalono',
  retired: 'Wycofany',
}
const web: Record<string, string> = {
  VISIBLE: 'Na stronie',
  PARTIAL: 'Częściowo',
  ABSENT: 'Brak na stronie',
  REVIEW: 'Do sprawdzenia',
}
type Row = {
  id: number
  name: string
  brand: string
  aliases: string
  tags: string
  searchText: string
  archived: boolean
  pul: string
  jag: string
  pulVerified: boolean
  jagVerified: boolean
  linked: boolean
  matchReason: string
  awaitingVisibility: boolean
  checked: string
  webStatus: string
  webHint: string
  review: string
  approved: string[]
  pending: number
  mismatch: boolean
  error: boolean
  editorial: string
  copies: { code: string; centerId: string; status: string; busy: boolean }[]
}
const filters = {
  all: 'Wszystkie',
  linked: 'Powiązane z IdoSell',
  manual: 'IdoSell · do powiązania',
  stock: 'Do spisu',
  review: 'Uwagi do importu',
  unlinked: 'Sprawdź stronę',
  absent: 'Mamy w salonie, brak na stronie',
  partial: 'Częściowo na stronie',
  mismatch: 'Rozbieżność salonów',
  tags: 'Tagi do oceny',
  empty: 'Bez tagów',
  unknownBrand: 'Bez producenta',
  archive: 'Archiwum',
}
const tags = (r: Row) => [
  ...new Set([...r.tags.split(','), ...r.approved].map((t) => t.trim()).filter(Boolean)),
]
function status(r: Row, s: string, enabled: string[]) {
  const copies = r.copies.filter((c) => c.centerId === s && c.status !== 'retired')
  const pending = copies.filter((c) => c.status === 'pending').length
  const verified = s === 'PUL' ? r.pulVerified : r.jagVerified
  const ready = copies.filter((c) => c.status === 'ready')
  if (!copies.length) return verified ? 'Brak' : stockLabels[s === 'PUL' ? r.pul : r.jag] || 'Do sprawdzenia'
  const free = ready.filter((c) => !c.busy).length
  return (
    <>
      {ready.length > 0 &&
        (enabled.includes(s) && !r.archived ? (
          <strong data-free={free > 0}>
            {free}/{ready.length} wolne
          </strong>
        ) : (
          <span>{ready.length} potw.</span>
        ))}
      {pending > 0 && <small>{pending} do sprawdzenia</small>}
      {copies.length > pending + ready.length && (
        <small>W naprawie · {copies.length - pending - ready.length}</small>
      )}
    </>
  )
}
export function Catalog({
  rows,
  enabled,
  review = false,
}: {
  rows: Row[]
  enabled: string[]
  review?: boolean
}) {
  const [q, search] = useState(''),
    [filter, set] = useState(review ? 'manual' : 'all'),
    [center, salon] = useState(''),
    [limit, more] = useState(60)
  const [sort, order] = useState<{ field: 'brand' | 'title'; desc: boolean }>({ field: 'brand', desc: false })
  const [producer, choose] = useState('')
  const labelled = useMemo(() => rows.map((r) => ({ ...r, ...parts(r.name, r.brand) })), [rows])
  const producers = useMemo(
    () => [...new Set(labelled.map((r) => r.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl')),
    [labelled],
  )
  function heading(field: 'brand' | 'title', label: string) {
    const active = sort.field === field
    return (
      <th scope="col" aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}>
        <button
          className={css.sort}
          onClick={() => {
            order({ field, desc: active && !sort.desc })
            more(60)
          }}
        >
          {label} <span aria-hidden="true">{active ? (sort.desc ? '↓' : '↑') : '↕'}</span>
        </button>
      </th>
    )
  }
  const found = labelled
    .flatMap((r) => {
      if (producer && producer !== r.brand) return []
      if (r.archived !== (filter === 'archive')) return []
      if (center && !r.copies.some((c) => c.centerId === center && c.status === 'ready' && !c.busy)) return []
      const flags: Record<string, boolean> = {
        linked: r.linked,
        manual: !r.linked,
        unknownBrand: !r.brand,
        stock: !r.pulVerified || !r.jagVerified,
        review: !!r.review,
        unlinked: !r.webStatus || r.webStatus === 'REVIEW' || r.error,
        absent:
          r.webStatus === 'ABSENT' &&
          r.copies.some((c) => ['ready', 'repair'].includes(c.status)) &&
          !/nie dodajemy/i.test(r.editorial || r.webHint),
        partial: r.webStatus === 'PARTIAL',
        mismatch: r.mismatch,
        tags: r.pending > 0,
        empty: !tags(r).length,
      }
      if (flags[filter] === false) return []
      const design = matchCopy(
        { ...r, code: r.copies.map((c) => c.code).join('|'), centerId: '', busy: false },
        q,
      )
      return design === undefined ? [] : [{ r, design }]
    })
    .sort((a, b) => compareLabels(a.r, b.r, sort.field, sort.desc))
  return (
    <section className={css.catalog}>
      <div className={css.tools}>
        <input
          aria-label="Szukaj w bibliotece"
          type="search"
          placeholder="Wzornik, producent, kod, wzór lub tag…"
          value={q}
          onChange={(e) => {
            search(e.target.value)
            more(60)
          }}
        />
        <select
          aria-label="Producent"
          value={producer}
          onChange={(e) => {
            choose(e.target.value)
            more(60)
          }}
        >
          <option value="">Wszyscy producenci</option>
          {producers.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          aria-label="Widok"
          value={filter}
          onChange={(e) => {
            set(e.target.value)
            more(60)
          }}
        >
          {Object.entries(filters).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="Wolne w salonie" value={center} onChange={(e) => salon(e.target.value)}>
          <option value="">Oba salony</option>
          {enabled.map((s) => (
            <option key={s} value={s}>
              Wolne · {salons[s]}
            </option>
          ))}
        </select>
      </div>
      <p className={css.count}>
        Kolekcje · {found.length.toLocaleString('pl-PL')} / {rows.length.toLocaleString('pl-PL')}
      </p>
      <div className={css.scroll}>
        <table>
          <thead>
            <tr>
              {heading('brand', 'Producent')}
              {heading('title', 'Wzornik')}
              <th>Tagi</th>
              <th>Puławska</th>
              <th>Jagiellońska</th>
              <th>Sklep</th>
            </tr>
          </thead>
          <tbody>
            {found.slice(0, limit).map(({ r, design }) => (
              <tr key={r.id}>
                <td>{r.brand || <small>Do ustalenia</small>}</td>
                <td>
                  <Link href={'/biblioteka?id=' + r.id}>{r.title}</Link>
                  {design && <small>Pasuje · {design}</small>}
                  {r.review && <small>Wymaga decyzji</small>}
                </td>
                <td>
                  {tags(r)
                    .slice(0, 2)
                    .map((t) => (
                      <button key={t} className={css.tag} onClick={() => search(t)}>
                        {t}
                      </button>
                    ))}
                  {tags(r).length > 2 && <Link href={'/biblioteka?id=' + r.id}> +{tags(r).length - 2}</Link>}
                  {!tags(r).length && '—'}
                </td>
                <td>{status(r, 'PUL', enabled)}</td>
                <td>{status(r, 'JAG', enabled)}</td>
                <td>
                  {r.awaitingVisibility
                    ? 'Powiązano · widoczność do sprawdzenia'
                    : web[r.webStatus] || 'Nie sprawdzono'}
                  {filter === 'manual' && <small>{r.matchReason}</small>}
                  {r.linked && !r.awaitingVisibility && <small>Powiązano z IdoSell</small>}
                  {r.checked && (
                    <small>
                      {new Date(r.checked).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' })}
                    </small>
                  )}
                  {r.error && <small>Błąd odświeżenia</small>}
                  {r.webHint && <small>Arkusz · {r.webHint}</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!found.length && <p>Brak kolekcji w tym widoku.</p>}
      {found.length > limit && <button onClick={() => more(limit + 60)}>Pokaż kolejne</button>}
    </section>
  )
}
