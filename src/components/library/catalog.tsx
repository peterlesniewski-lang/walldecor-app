'use client'
import Link from 'next/link'
import { CartBar, useBasket, type Choice } from './cart'
import { Where } from './where'
import { QuickState } from './copy-state'
import { TermsSummary } from './terms'
import { ConfirmBar, type Candidate } from './confirm-bar'
import { today } from '@/lib/loans/model'
import { Labels } from './labels'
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
  updatedAt?: Date
  validUntil?: string | null
  costCents?: number | null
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
  copies: {
    id?: number
    shelf?: string
    due?: string
    manualConflict?: boolean
    code: string
    centerId: string
    status: string
    busy: boolean
  }[]
}
const availabilityLabels = {
  all: 'Każda dostępność',
  stock: 'Mamy na stanie',
  free: 'Dostępne do wypożyczenia',
  busy: 'Wypożyczone',
  pending: 'Do sprawdzenia',
  unconfirmed: 'Egzemplarze do potwierdzenia',
  missing: 'Brak w salonie',
  repair: 'W naprawie',
  noShelf: 'Bez regału',
}
type Availability = keyof typeof availabilityLabels

function inventory(r: Row, s: string) {
  const copies = r.copies.filter((c) => c.centerId === s && c.status !== 'retired')
  const verified = s === 'PUL' ? r.pulVerified : r.jagVerified
  const source = s === 'PUL' ? r.pul : r.jag
  const pending = copies.filter((c) => c.status === 'pending').length
  const ready = copies.filter((c) => c.status === 'ready')
  const free = ready.filter((c) => !c.busy && !c.manualConflict).length
  const busy = copies.filter((c) => c.busy).length
  const repair = copies.filter((c) => c.status === 'repair').length
  return { copies, verified, source, pending, ready, free, busy, repair }
}

function matchesStock(r: Row, s: string, filter: Availability) {
  if (filter === 'all') return true
  const i = inventory(r, s)
  switch (filter) {
    case 'stock':
      return !!i.copies.length || (!i.verified && i.source === 'yes')
    case 'free':
      return !r.archived && !r.review && i.free > 0
    case 'busy':
      return i.busy > 0
    case 'unconfirmed':
      return i.pending > 0
    case 'pending':
      return !i.verified || i.pending > 0
    case 'missing':
      return !i.copies.length && (i.verified || ['no', 'retired'].includes(i.source))
    case 'noShelf':
      return i.copies.some((c) => !c.shelf)
    case 'repair':
      return i.repair > 0
  }
}

const filters = {
  all: 'Wszystkie',
  current: 'Ważne kolekcje',
  expired: 'Po terminie ważności',
  undated: 'Bez daty ważności',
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
function status(r: Row, s: string) {
  const { copies, verified, source, pending, ready, free, busy, repair } = inventory(r, s)
  if (!copies.length) return verified ? 'Brak' : stockLabels[source] || 'Do sprawdzenia'
  return (
    <>
      {ready.length > 0 &&
        (!r.archived && !r.review ? (
          <strong data-free={free > 0}>
            {free}/{ready.length} wolne
          </strong>
        ) : (
          <span>{ready.length} potw.</span>
        ))}
      {copies.map((c) => (
        <Where key={c.code} code={copies.length > 1 ? c.code : undefined} shelf={c.shelf} due={c.due} />
      ))}
      {copies.some((c) => c.manualConflict) && <small>Sprawdź wpis bez kodu</small>}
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
  printCenter = null,
  editable = [],
  initial = '',
  actorId = '',
}: {
  editable?: string[]
  initial?: string
  actorId?: string
  rows: Row[]
  enabled: string[]
  review?: boolean
  printCenter?: string | null
}) {
  const params = new URLSearchParams(initial)
  const day = today()
  const [q, search] = useState(params.get('q') || ''),
    [filter, set] = useState(
      Object.hasOwn(filters, params.get('filter') || '') ? params.get('filter')! : review ? 'manual' : 'all',
    ),
    [center, salon] = useState(
      Object.hasOwn(salons, params.get('center') || '') ? params.get('center')! : '',
    ),
    [limit, more] = useState(Math.max(60, Number.parseInt(params.get('limit') || '60', 10) || 60))
  const [availability, setAvailability] = useState<Availability>(
    Object.hasOwn(availabilityLabels, params.get('stock') || '')
      ? (params.get('stock') as Availability)
      : 'all',
  )
  const visibleCenters = center ? [center] : Object.keys(salons)
  const [sort, order] = useState<{ field: 'brand' | 'title'; desc: boolean }>({
    field: params.get('sort') === 'title' ? 'title' : 'brand',
    desc: params.get('desc') === '1',
  })
  const [producer, choose] = useState(params.get('producer') || '')
  const view = new URLSearchParams()
  for (const [key, value] of Object.entries({
    q,
    center,
    producer,
    filter: filter === 'all' ? '' : filter,
    stock: availability === 'all' ? '' : availability,
    limit: limit > 60 ? String(limit) : '',
    sort: sort.field === 'brand' ? '' : sort.field,
    desc: sort.desc ? '1' : '',
  }))
    if (value) view.set(key, value)
  const detail = (id: number) =>
    '/biblioteka?id=' + id + (view.size ? '&list=' + encodeURIComponent(view.toString()) : '')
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
      const matchingCenters = visibleCenters.filter((s) => matchesStock(r, s, availability))
      if (!matchingCenters.length) return []
      const flags: Record<string, boolean> = {
        current: !!r.validUntil && r.validUntil >= day,
        expired: !!r.validUntil && r.validUntil < day,
        undated: !r.validUntil,
        linked: r.linked,
        manual: !r.linked,
        noCover: !r.cover,
        unknownBrand: !r.brand,
        stock: matchingCenters.some((s) => matchesStock(r, s, 'pending')),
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
            .map((c) => [c.code, c.shelf].join('|'))
            .join('|'),
          centerId: '',
          busy: false,
        },
        q,
      )
      return design === undefined ? [] : [{ r, design }]
    })
    .sort((a, b) => compareLabels(a.r, b.r, sort.field, sort.desc))
  const [printing, showPrint] = useState(false)
  const [pendingLabels, includePending] = useState(false)
  const [picked, pick] = useState<number[]>([])
  const [batch, setBatch] = useState<'confirm' | 'shelf' | null>(null)
  const operational =
    actorId && (!printCenter || !center || center === printCenter) ? center || printCenter || '' : ''
  const basket = useBasket(actorId, operational)
  const choices = useMemo(() => {
    const map = new Map<number, Choice>()
    if (!operational) return map
    for (const r of rows) {
      if (r.archived || r.review) continue
      const here = r.copies.filter((c) => c.centerId === operational)
      const ready = here.filter((c) => c.status === 'ready')
      for (const c of ready) {
        if (!c.id || c.busy || c.manualConflict) continue
        const copy = {
          id: c.id,
          name: r.name,
          brand: r.brand,
          aliases: r.aliases,
          searchText: r.searchText,
          tags: r.tags,
          code: c.code,
          centerId: c.centerId,
          busy: false,
        }
        map.set(c.id, { id: c.id, label: r.name + ' · ' + c.code, copy })
      }
      if (
        !enabled.includes(operational) &&
        !ready.length &&
        here.some((c) => c.status === 'pending') &&
        !here.some((c) => c.manualConflict)
      ) {
        map.set(-r.id, { id: -r.id, label: r.name + ' · bez kodu' })
      }
    }
    return map
  }, [rows, enabled, operational])
  function addButton(id: number, code: string) {
    const option = choices.get(id)
    if (!option) return null
    const inCart = basket.ids.includes(id)
    return (
      <button
        type="button"
        className={css.addCart}
        key={id}
        aria-pressed={inCart}
        aria-label={(inCart ? 'Usuń z koszyka · ' : 'Do koszyka · ') + option.label}
        onClick={() => basket.update(inCart ? basket.ids.filter((i) => i !== id) : [...basket.ids, id])}
      >
        {inCart ? '✓ W koszyku' : '＋ Do koszyka'}
        {code && ' · ' + code}
      </button>
    )
  }
  const shelfMode = batch === 'shelf'

  const [marked, mark] = useState<Candidate[]>([])
  const confirming =
    !!batch &&
    !printing &&
    (shelfMode ? !!center && operational === center : editable.includes(center)) &&
    filter !== 'archive'
  const candidates = new Map<number, Candidate[]>()
  if (confirming)
    for (const { r } of found) {
      if (!r.updatedAt || (!shelfMode && r.review) || r.archived) continue
      const updated = r.updatedAt.toISOString()
      const options = r.copies.flatMap((c) =>
        c.id &&
        c.centerId === center &&
        (shelfMode
          ? c.status !== 'retired' &&
            matchCopy({ ...r, code: [c.code, c.shelf].join('|'), centerId: center, busy: c.busy }, q) !==
              undefined &&
            (availability !== 'noShelf' || !c.shelf) &&
            (availability !== 'busy' || c.busy) &&
            (availability !== 'repair' || c.status === 'repair') &&
            (availability !== 'unconfirmed' || c.status === 'pending') &&
            (availability !== 'free' || (c.status === 'ready' && !c.busy && !c.manualConflict))
          : c.status === 'pending' && !c.busy && !c.manualConflict)
          ? [{ id: c.id, collectionId: r.id, updated, code: c.code, shelf: c.shelf ?? '' }]
          : [],
      )
      if (options.length) candidates.set(r.id, options)
    }
  const options = Array.from(candidates.values()).flat()
  const markedIds = new Set(marked.map((c) => c.id))
  const visibleMarked = marked.filter((c) => candidates.get(c.collectionId)?.some((o) => o.id === c.id))
  const selected = new Set(picked)
  const centers = visibleCenters.filter((s) => !printCenter || printCenter === s)
  const chosen = printing ? found.filter(({ r }) => selected.has(r.id)) : []
  const groups = chosen.map(({ r }) =>
    r.copies.flatMap((c) => {
      if (!c.id || r.archived || !centers.includes(c.centerId) || !matchesStock(r, c.centerId, availability))
        return []
      if (!['ready', 'repair'].includes(c.status) && !(pendingLabels && c.status === 'pending')) return []
      if (availability === 'free' && (c.status !== 'ready' || c.busy || c.manualConflict)) return []
      if (availability === 'busy' && !c.busy) return []
      if (availability === 'unconfirmed' && c.status !== 'pending') return []
      if (availability === 'repair' && c.status !== 'repair') return []
      if (availability === 'noShelf' && c.shelf) return []
      return [{ id: c.id, code: c.code, name: r.name, center: salons[c.centerId] }]
    }),
  )
  const labels = groups.flat()
  const skipped = groups.filter((g) => !g.length).length
  const all = found.length > 0 && chosen.length === found.length
  return (
    <section className={css.catalog}>
      <div className={css.tools}>
        <input
          aria-label="Szukaj w bibliotece"
          type="search"
          placeholder="Wzornik, producent, kod, regał lub tag…"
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
            mark([])
            setBatch(null)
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
          · Tryb przejściowy. Widać wolne kody. Sprawdź również wpisy bez kodu w rejestrze wypożyczeń.
        </p>
      )}
      <p className={css.count}>
        Kolekcje · {found.length.toLocaleString('pl-PL')} / {rows.length.toLocaleString('pl-PL')}
      </p>
      {filter !== 'archive' && (
        <>
          {!printing &&
            !confirming &&
            actorId &&
            (!center ? (
              <div className={css.salonSelect}>
                Koszyk i regały · wybierz salon{' '}
                {Object.entries(salons)
                  .filter(([id]) => !printCenter || id === printCenter)
                  .map(([id, name]) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => {
                        salon(id)
                        more(60)
                      }}
                    >
                      {name}
                    </button>
                  ))}
              </div>
            ) : (
              operational && (
                <button
                  type="button"
                  onClick={() => {
                    mark([])
                    setBatch('shelf')
                  }}
                >
                  Przypisz regał
                </button>
              )
            ))}
          {!printing &&
            !confirming &&
            editable.length > 0 &&
            (center ? (
              editable.includes(center) && (
                <button
                  type="button"
                  onClick={() => {
                    mark([])
                    setBatch('confirm')
                  }}
                >
                  Potwierdź wiele
                </button>
              )
            ) : (
              <small>Wybierz jeden salon w filtrze, aby potwierdzić wiele egzemplarzy.</small>
            ))}
          {!confirming && (
            <button type="button" aria-expanded={printing} onClick={() => showPrint(!printing)}>
              {printing ? 'Zamknij wybór etykiet' : 'Drukuj etykiety QR'}
            </button>
          )}
          {printing && (
            <div className={css.batch}>
              <strong>
                Etykiety QR · {centers.map((s) => salons[s]).join(' i ') || 'Wybierz swój salon'}
              </strong>
              <p>
                Jedna etykieta na egzemplarz z kodem. Druk obejmuje zaznaczone kolekcje z bieżących wyników,
                także poza widoczną stroną. Zmień filtr salonu, aby ograniczyć wydruk.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={pendingLabels}
                  onChange={(e) => includePending(e.target.checked)}
                />{' '}
                Uwzględnij też kody do sprawdzenia
              </label>
              {pendingLabels && (
                <p>
                  Przed naklejeniem sprawdź liczbę sztuk. Wydanie przez QR wymaga potwierdzenia egzemplarza w
                  spisie.
                </p>
              )}
              <button type="button" onClick={() => pick(found.map(({ r }) => r.id))}>
                Zaznacz wszystkie wyniki ({found.length})
              </button>
              <button type="button" onClick={() => pick([])}>
                Wyczyść wybór
              </button>
              <p role="status">
                Wybrane kolekcje · {chosen.length} / {found.length} · Bez etykiet w tym wyborze · {skipped}
              </p>
              {centers.map((s) => (
                <small key={s}>
                  {salons[s]} · {labels.filter((l) => l.center === salons[s]).length} szt.
                </small>
              ))}
              <Labels items={labels} />
            </div>
          )}
        </>
      )}
      {confirming && (
        <ConfirmBar
          shelfMode={shelfMode}
          center={center}
          options={options}
          selected={visibleMarked}
          choose={mark}
          skipped={found.length - candidates.size}
          close={() => {
            mark([])
            setBatch(null)
          }}
        />
      )}
      <div className={css.scroll}>
        <table>
          <thead>
            <tr>
              {confirming && (
                <th className={css.tick}>
                  <input
                    type="checkbox"
                    aria-label={
                      shelfMode
                        ? 'Wszystkie egzemplarze do przypisania regału'
                        : 'Wszystkie egzemplarze do potwierdzenia'
                    }
                    disabled={!options.length}
                    checked={!!options.length && visibleMarked.length === options.length}
                    ref={(el) => {
                      if (el)
                        el.indeterminate = visibleMarked.length > 0 && visibleMarked.length < options.length
                    }}
                    onChange={(e) => mark(e.target.checked ? options : [])}
                  />
                </th>
              )}
              {printing && filter !== 'archive' && (
                <th className={css.tick}>
                  <input
                    type="checkbox"
                    aria-label="Wszystkie wyniki do druku"
                    checked={all}
                    onChange={() => pick(all ? [] : found.map(({ r }) => r.id))}
                  />
                </th>
              )}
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
              <tr key={r.id} id={'collection-' + r.id}>
                {confirming && (
                  <td className={css.tick}>
                    {candidates.get(r.id)?.map((c) => (
                      <label key={c.id}>
                        <input
                          type="checkbox"
                          aria-label={(shelfMode ? 'Regał · ' : 'Potwierdź ') + r.name + ' · ' + c.code}
                          checked={markedIds.has(c.id)}
                          onChange={(e) =>
                            mark(
                              e.target.checked
                                ? [...visibleMarked, c]
                                : visibleMarked.filter((i) => i.id !== c.id),
                            )
                          }
                        />
                        {c.code}
                      </label>
                    )) ?? '—'}
                  </td>
                )}
                {printing && filter !== 'archive' && (
                  <td className={css.tick}>
                    <input
                      type="checkbox"
                      aria-label={'Etykiety · ' + r.name}
                      checked={selected.has(r.id)}
                      onChange={(e) =>
                        pick(e.target.checked ? [...picked, r.id] : picked.filter((id) => id !== r.id))
                      }
                    />
                  </td>
                )}
                <td className={css.maker}>{r.brand || <small>Do ustalenia</small>}</td>
                <td className={css.book}>
                  <CoverPreview cover={r.cover} name={r.name} />
                  <Link href={detail(r.id)}>{r.title}</Link>
                  <TermsSummary validUntil={r.validUntil} costCents={r.costCents} day={day} />
                  {design && <small>Pasuje · {design}</small>}
                  {r.review && <small>Wymaga decyzji</small>}
                </td>
                <td className={tags(r).length ? undefined : css.emptyTags}>
                  {tags(r)
                    .slice(0, 2)
                    .map((t) => (
                      <button key={t} className={css.tag} onClick={() => search(t)}>
                        {t}
                      </button>
                    ))}
                  {tags(r).length > 2 && <Link href={detail(r.id)}> +{tags(r).length - 2}</Link>}
                  {!tags(r).length && '—'}
                </td>
                {visibleCenters.map((s) => (
                  <td key={s} data-label={salons[s]}>
                    {status(r, s)}
                    {!printing && !confirming && s === operational && (
                      <>
                        {r.copies
                          .filter((c) => c.centerId === s && c.id && choices.has(c.id))
                          .map((c) =>
                            addButton(
                              c.id!,
                              r.copies.filter((other) => other.centerId === s && other.status === 'ready')
                                .length > 1
                                ? c.code
                                : '',
                            ),
                          )}
                        {addButton(-r.id, 'bez kodu')}
                      </>
                    )}
                    {!printing && !confirming && editable.includes(s) && !r.archived && r.updatedAt && (
                      <QuickState
                        row={{ id: r.id, updatedAt: r.updatedAt }}
                        review={!!r.review}
                        copies={r.copies.flatMap((c) =>
                          c.id && c.centerId === s && !c.busy ? [{ ...c, id: c.id }] : [],
                        )}
                      />
                    )}
                  </td>
                ))}
                <td data-label="Sklep">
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
      {operational && !printing && !confirming && filter !== 'archive' && (
        <CartBar key={operational} center={operational} choices={choices} basket={basket} />
      )}
      {!found.length && <p>Brak kolekcji w tym widoku.</p>}
      {found.length > limit && <button onClick={() => more(limit + 60)}>Pokaż kolejne</button>}
    </section>
  )
}
