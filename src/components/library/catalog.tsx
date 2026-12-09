'use client'
import Link from 'next/link'
import { CoverPreview, type CoverRef } from './cover'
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
  cover?: CoverRef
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
const availabilityLabels = {
  all: 'Każda dostępność',
  stock: 'Mamy na stanie',
  free: 'Dostępne do wypożyczenia',
  busy: 'Wypożyczone',
  pending: 'Do sprawdzenia',
  missing: 'Brak w salonie',
  repair: 'W naprawie',
}
type Availability = keyof typeof availabilityLabels

function inventory(r: Row, s: string) {
  const copies = r.copies.filter((c) => c.centerId === s && c.status !== 'retired')
  const verified = s === 'PUL' ? r.pulVerified : r.jagVerified
  const source = s === 'PUL' ? r.pul : r.jag
  const pending = copies.filter((c) => c.status === 'pending').length
  const ready = copies.filter((c) => c.status === 'ready')
  const free = ready.filter((c) => !c.busy).length
  const busy = copies.filter((c) => c.busy).length
  const repair = copies.filter((c) => c.status === 'repair').length
  return { copies, verified, source, pending, ready, free, busy, repair }
}

function matchesStock(r: Row, s: string, filter: Availability, enabled: string[]) {
  if (filter === 'all') return true
  const i = inventory(r, s)
  switch (filter) {
    case 'stock':
      return !!i.copies.length || (!i.verified && i.source === 'yes')
    case 'free':
      return enabled.includes(s) && !r.archived && !r.review && i.free > 0
    case 'busy':
      return i.busy > 0
    case 'pending':
      return !i.verified || i.pending > 0
    case 'missing':
      return !i.copies.length && (i.verified || ['no', 'retired'].includes(i.source))
    case 'repair':
      return i.repair > 0
  }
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
  noCover: 'Bez zdjęcia okładki',
  unknownBrand: 'Bez producenta',
  archive: 'Archiwum',
}
const tags = (r: Row) => [
  ...new Set([...r.tags.split(','), ...r.approved].map((t) => t.trim()).filter(Boolean)),
]
function status(r: Row, s: string, enabled: string[]) {
  const { copies, verified, source, pending, ready, free, busy, repair } = inventory(r, s)
  if (!copies.length) return verified ? 'Brak' : stockLabels[source] || 'Do sprawdzenia'
  return (
    <>
      {ready.length > 0 &&
        (enabled.includes(s) && !r.archived && !r.review ? (
          <strong data-free={free > 0}>
            {free}/{ready.length} wolne
          </strong>
        ) : (
          <span>{ready.length} potw.</span>
        ))}
      {pending > 0 && <small>{pending} do sprawdzenia</small>}
      {busy > 0 && <small>Wypożyczone · {busy}</small>}
      {repair > 0 && <small>W naprawie · {repair}</small>}
      {!verified && !pending && <small>Spis do potwierdzenia</small>}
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
  const [availability, setAvailability] = useState<Availability>('all')
  const visibleCenters = center ? [center] : Object.keys(salons)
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
      const matchingCenters = visibleCenters.filter((s) => matchesStock(r, s, availability, enabled))
      if (!matchingCenters.length) return []
      const flags: Record<string, boolean> = {
        linked: r.linked,
        manual: !r.linked,
        noCover: !r.cover,
        unknownBrand: !r.brand,
        stock: matchingCenters.some((s) => matchesStock(r, s, 'pending', enabled)),
        review: !!r.review,
        unlinked: !r.webStatus || r.webStatus === 'REVIEW' || r.error,
        absent:
          r.webStatus === 'ABSENT' &&
          r.copies.some(
            (c) => matchingCenters.includes(c.centerId) && ['ready', 'repair'].includes(c.status),
          ) &&
          !/nie dodajemy/i.test(r.editorial || r.webHint),
        partial: r.webStatus === 'PARTIAL',
        mismatch: r.mismatch,
        tags: r.pending > 0,
        empty: !tags(r).length,
      }
      if (flags[filter] === false) return []
      const design = matchCopy(
        {
          ...r,
          code: r.copies
            .filter((c) => visibleCenters.includes(c.centerId))
            .map((c) => c.code)
            .join('|'),
          centerId: '',
          busy: false,
        },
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
        <select
          aria-label="Salon"
          value={center}
          onChange={(e) => {
            salon(e.target.value)
            more(60)
          }}
        >
          <option value="">Oba salony</option>
          {Object.entries(salons).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Dostępność"
          value={availability}
          onChange={(e) => {
            setAvailability(e.target.value as Availability)
            more(60)
          }}
        >
          {Object.entries(availabilityLabels).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {!center && availability !== 'all' && <p>Wystarczy, że warunek spełnia jeden z salonów.</p>}
      {availability === 'stock' && (
        <p>
          Uwzględniamy także wpisy z arkusza i egzemplarze do sprawdzenia. Stan potwierdzisz w karcie
          kolekcji.
        </p>
      )}
      {availability === 'missing' && (
        <p>Pokazujemy brak potwierdzony w spisie lub wskazany w arkuszu. Pomijamy nieznany stan.</p>
      )}
      {availability === 'busy' && (
        <p>
          Widoczne są wypożyczenia powiązane z konkretnym egzemplarzem. Wpisy ręczne sprawdzisz w rejestrze
          wypożyczeń.
        </p>
      )}
      {availability === 'free' && visibleCenters.some((s) => !enabled.includes(s)) && (
        <p role="status">
          {visibleCenters
            .filter((s) => !enabled.includes(s))
            .map((s) => salons[s])
            .join(', ')}{' '}
          · Wydania z Biblioteki nie są jeszcze aktywne. Do tego czasu sprawdzaj dostępność w rejestrze
          wypożyczeń.
        </p>
      )}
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
              {visibleCenters.map((s) => (
                <th key={s}>{salons[s]}</th>
              ))}
              <th>Sklep</th>
            </tr>
          </thead>
          <tbody>
            {found.slice(0, limit).map(({ r, design }) => (
              <tr key={r.id}>
                <td>{r.brand || <small>Do ustalenia</small>}</td>
                <td>
                  <CoverPreview cover={r.cover} name={r.name} />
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
                {visibleCenters.map((s) => (
                  <td key={s}>{status(r, s, enabled)}</td>
                ))}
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
