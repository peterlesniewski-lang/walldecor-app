'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BookOpen, FileCheck2, Monitor, Plus, Printer } from 'lucide-react'
import type { Doc, Mode } from '@/lib/display/contract'
import {
  date,
  labels,
  registerLabel,
  type LoanCopy,
  money,
  normalize,
  numberOf,
  salons,
  snapshot,
  status,
  type Loan,
} from '@/lib/loans/model'
import { Thumbnail, CoverPreview } from '@/components/library/cover'
import { coverName, itemCover, type NamedCover } from '@/lib/loans/model'
import { Where } from '../library/where'
import { Contact } from './contact'
import type { Basket } from '@/lib/loans/cart'
import { needsReminder, contactedToday } from '@/lib/loans/reminders'
import { Editor, type Edit, type Destination } from './editor'
import { Receipt } from './receipt'
import { Scanner } from './scanner'
import css from './loans.module.css'

const tabs = {
  active: 'Otwarte',
  remind: 'Przypomnienia',
  late: 'Po terminie',
  due: 'Na dziś',
  money: 'Do rozliczenia',
  done: 'Archiwum',
}
export function LoanRegister({
  loans,
  enabled,
  copies,
  namedCovers = [],
  catalog = [],
  requested,
  basket: initialCart,
  invalidCart: initialInvalid = false,
  switchable,
  centerId,
  staff,
  day,
  displayCenters = [],
  signatures = {},
}: {
  enabled: string[]
  catalog?: import('@/lib/loans/model').CatalogName[]
  namedCovers?: NamedCover[]
  copies: LoanCopy[]
  requested?: number
  invalidCart?: boolean
  basket?: Basket & { key: string; value: string }
  switchable?: boolean
  loans: Loan[]
  centerId: string | null
  staff: string
  day: string
  displayCenters?: string[]
  signatures?: Record<string, Doc>
}) {
  const router = useRouter()
  const manual = new Map(namedCovers.map((c) => [coverName(c.name), c]))
  const initial = copies.find((c) => c.id === requested)
  // Refreshes can change availability while the employee is filling in the form.
  // Keep the original selection until the editor is explicitly closed.
  const [basket, setBasket] = useState(initialCart)
  const [invalidCart] = useState(initialInvalid)
  const [query, setQuery] = useState(''),
    [center, setCenter] = useState(centerId ?? initial?.centerId ?? ''),
    [tab, setTab] = useState('active')
  const [id, setId] = useState<number>(),
    [edit, setEdit] = useState<Edit | null>(requested === undefined && !basket ? null : { kind: 'issue' })
  const [print, setPrint] = useState<{ loan: Loan; version: number } | null>(null)
  const detail = useRef<HTMLElement>(null)
  useEffect(() => {
    const clear = () => setPrint(null)
    window.addEventListener('afterprint', clear)
    return () => window.removeEventListener('afterprint', clear)
  }, [])
  useEffect(() => {
    const refresh = () => router.refresh()
    const timer = edit ? undefined : setInterval(refresh, 60000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [edit, router])
  function display(loan: Loan, version: number) {
    flushSync(() => setPrint({ loan, version }))
    window.print()
  }
  function select(id: number) {
    setId(id)
    if (window.matchMedia('(max-width: 1200px)').matches)
      requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'start' }))
  }
  function close() {
    setEdit(null)
    setBasket(undefined)
    if (requested !== undefined || basket)
      router.replace(switchable ? '/wyp?salon=' + (centerId ?? 'ALL') : '/wyp', { scroll: false })
  }
  function displayHref(loan: Loan, version: number, action: Mode) {
    return (
      '/ekran-klienta?' +
      new URLSearchParams({
        salon: loan.centerId,
        loan: String(loan.id),
        version: String(version),
        action,
      })
    )
  }
  function displayLinks(loan: Loan, version: number) {
    const signed = signatures[loan.id + ':' + version]
    const ready = signed?.status === 'signed'
    return (
      <div className={css.actions}>
        {displayCenters.includes(loan.centerId) && (
          <>
            {!ready && (
              <Link href={displayHref(loan, version, 'show')}>
                <Monitor size={15} /> Pokaż na tablecie
              </Link>
            )}
            {!signed && version === loan.version && (
              <Link href={displayHref(loan, version, 'sign')}>Do podpisu</Link>
            )}
          </>
        )}
        {signed &&
          (ready ? (
            <a
              href={'/api/display/staff/file?' + new URLSearchParams({ doc: signed.id, kind: 'pdf' })}
              target="_blank"
              rel="noreferrer"
            >
              <FileCheck2 size={15} /> Pobierz podpisany PDF
            </a>
          ) : (
            <small>Podpis przyjęty · PDF w przygotowaniu</small>
          ))}
      </div>
    )
  }
  function saved(loan: Loan, destination: Destination) {
    if (basket && edit?.kind === 'issue') {
      try {
        if (sessionStorage.getItem(basket.key) === basket.value) sessionStorage.removeItem(basket.key)
      } catch {
        /* Issued copies remain protected on the server. */
      }
    }
    close()
    setQuery('')
    setTab(status(loan, day) === 'done' ? 'done' : 'active')
    select(loan.id)
    if (destination === 'print') display(loan, loan.version)
    else if (destination === 'tablet') router.push(displayHref(loan, loan.version, 'sign'))
  }
  const needle = normalize(query.replaceAll('/', ''))
  const matches = loans.filter(
    (r) =>
      (!center || center === r.centerId) &&
      [numberOf(r), r.customer, r.office, r.phone, ...r.items.map(registerLabel)].some((v) =>
        normalize(v.replaceAll('/', '')).includes(needle),
      ),
  )
  const byTab = (t: string) =>
    matches.filter((r) =>
      t === 'active'
        ? status(r, day) !== 'done'
        : t === 'remind'
          ? needsReminder(r, day)
          : status(r, day) === t,
    )
  const rows = byTab(tab).sort((a, b) =>
    tab === 'done'
      ? +b.events.at(-1)!.createdAt - +a.events.at(-1)!.createdAt
      : snapshot(a).due.localeCompare(snapshot(b).due),
  )
  const r = rows.find((x) => x.id === id) ?? rows[0],
    s = r && snapshot(r)
  const badge = (x: Loan) => <strong className={css[status(x, day)]}>● {labels[status(x, day)]}</strong>
  if (invalidCart)
    return (
      <div role="alert">
        Koszyk zawiera niedostępne wzorniki lub zmienił się tryb wydawania.{' '}
        <Link
          className="underline"
          href={'/biblioteka?list=' + encodeURIComponent('center=' + (centerId ?? ''))}
        >
          Wróć do koszyka i sprawdź wybór
        </Link>
      </div>
    )
  return (
    <section className={css.root}>
      <small>OPERACJE　 /　 {date(day)}</small>
      <div className="mt-2 flex items-center gap-4">
        <strong>{centerId ? salons[centerId] : 'Rejestr obu salonów'}</strong>
        {switchable && !edit && (
          <Link className="underline" href="/wyp">
            Zmień salon
          </Link>
        )}
      </div>
      <div className={css.line}>
        <h1>Wypożyczenia wzorników</h1>
        {(copies.some((c) => !center || center === c.centerId) ||
          loans.some(
            (l) =>
              (!center || l.centerId === center) &&
              l.items.some((i) => i.copyId != null && i.returnedAtVersion === null),
          )) && (
          <Scanner
            title="Zwrot z QR"
            source={{
              kind: 'return',
              loans,
              center,
              accept: (loan, ids) => {
                setQuery('')
                setTab('active')
                setId(loan.id)
                setEdit({ kind: 'return', loan, preselected: ids })
              },
            }}
          />
        )}
        <button className={css.primary} onClick={() => setEdit({ kind: 'issue' })}>
          <Plus size={18} />
          Nowe wypożyczenie
        </button>
      </div>
      <div className={css.layout}>
        <section>
          <nav aria-label="Stan wypożyczeń">
            {Object.entries(tabs).map(([t, title]) => (
              <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
                {title}　{byTab(t).length}
              </button>
            ))}
          </nav>
          {tab === 'remind' && (
            <p>
              Zwroty do jutra włącznie i zaległe, bez odnotowanego dziś SMS-a lub rozmowy dla aktualnego
              terminu.
            </p>
          )}
          <div className={css.tools}>
            <input
              type="search"
              aria-label="Szukaj wypożyczenia"
              placeholder="Klient, biuro, telefon, wzornik lub numer…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {!centerId && (
              <select aria-label="Filtr salonu" value={center} onChange={(e) => setCenter(e.target.value)}>
                <option value="">Oba salony</option>
                {Object.entries(salons).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            )}
          </div>
          {!rows.length && <p>Brak wypożyczeń w tym widoku.</p>}
          {rows.map((x) => {
            const state = snapshot(x)
            return (
              <button
                key={x.id}
                className={css.entry}
                aria-current={r.id === x.id}
                onClick={() => select(x.id)}
              >
                <span>
                  <b>{x.customer}</b>
                  {x.office && <small>{x.office}</small>}
                  <small>
                    {salons[x.centerId]} · {numberOf(x)}
                  </small>
                </span>
                <span>
                  <Thumbnail cover={itemCover(state.remaining[0] ?? x.items[0], manual)} />
                  {registerLabel(state.remaining[0] ?? x.items[0])}
                  {x.items.length > 1 && ' +' + (x.items.length - 1)}
                  <small>
                    U klienta {state.remaining.length} z {x.items.length}
                  </small>
                </span>
                <span>
                  {badge(x)}
                  {contactedToday(x, day) && <small>Kontakt dzisiaj</small>}
                  <small>
                    {state.remaining.length
                      ? date(state.due)
                      : state.balance
                        ? money(state.balance)
                        : date(state.event!.day)}
                  </small>
                </span>
              </button>
            )
          })}
        </section>
        <aside ref={detail} className={css.detail}>
          {r && s ? (
            <>
              <div className={css.line}>
                <small>
                  {numberOf(r)} · {salons[r.centerId]}
                </small>
                {badge(r)}
              </div>
              <h2>{r.customer}</h2>
              {r.office && <p>{r.office}</p>}
              <a href={'tel:' + r.phone.replace(/[^+0-9]/g, '')}>{r.phone}</a>
              <div className={css.block}>
                <small>
                  Wydano {date(r.issued)} · {r.staff}
                </small>
                <div className={css.line}>
                  <b>Zwrot do {date(s.due)}</b>
                  {!!s.remaining.length && (
                    <button className={css.link} onClick={() => setEdit({ kind: 'deadline', loan: r })}>
                      Zmień termin
                    </button>
                  )}
                </div>
              </div>
              <div className={css.block}>
                <b>
                  U klienta · {s.remaining.length} z {r.items.length}
                </b>
                {r.items.map((i) => (
                  <div key={i.id} className={css.line}>
                    <span>
                      {itemCover(i, manual) ? (
                        <CoverPreview cover={itemCover(i, manual)} name={i.name} />
                      ) : (
                        <BookOpen size={16} />
                      )}
                      {registerLabel(i)}
                      <Where shelf={i.copy?.shelf} />
                      {!i.copyId && <small>Bez kodu</small>}
                    </span>
                    <small>
                      {i.returnedAtVersion
                        ? 'Oddano ' + date(r.events[i.returnedAtVersion - 1].day)
                        : 'U klienta'}
                    </small>
                  </div>
                ))}
              </div>
              <div className={css.block}>
                <small>
                  {r.deposit === 0 ? 'Bez kaucji' : 'Kaucja zwrotna'} · {money(r.deposit)} · {r.method}
                </small>
                {r.deposit > 0 && <b>Do oddania klientowi　{money(s.balance)}</b>}
              </div>
              <div className={css.actions}>
                {status(r, day) !== 'done' && (
                  <button className={css.primary} onClick={() => setEdit({ kind: 'return', loan: r })}>
                    {s.remaining.length ? 'Przyjmij zwrot' : 'Rozlicz kaucję'}
                  </button>
                )}
                <button onClick={() => display(r, 0)}>
                  <Printer size={16} />
                  Drukuj wydanie
                </button>
              </div>
              <Contact key={r.id} loan={r} day={day} />
              {(displayCenters.includes(r.centerId) || signatures[r.id + ':0']) && displayLinks(r, 0)}
              {r.events.map((e) => (
                <div key={e.version} className={css.block}>
                  <small>
                    {date(e.day)} · {e.staff}
                  </small>
                  {e.newDue ? (
                    <p>Nowy termin · {date(e.newDue)}</p>
                  ) : (
                    <>
                      {snapshot(r, e.version).returned.map(registerLabel).join(', ')}
                      {r.deposit > 0 && (
                        <p>
                          Zwrot kaucji · {money(e.refund)} {e.method}
                        </p>
                      )}
                    </>
                  )}
                  <button className={css.link} onClick={() => display(r, e.version)}>
                    Drukuj potwierdzenie nr {e.version}
                  </button>
                  {(displayCenters.includes(r.centerId) || signatures[r.id + ':' + e.version]) &&
                    displayLinks(r, e.version)}
                </div>
              ))}
            </>
          ) : (
            <>
              <h2>Rejestr salonu</h2>
              <p>Po wybraniu wypożyczenia zobaczysz tutaj wzorniki, saldo kaucji i dokumenty do wydruku.</p>
            </>
          )}
        </aside>
      </div>
      {edit && (
        <Editor
          edit={edit}
          history={loans}
          catalog={catalog}
          staff={staff}
          center={center}
          day={day}
          manual={manual}
          suggestions={[
            ...new Set([
              ...namedCovers.map((c) => c.name),
              ...loans
                .filter((x) => !center || x.centerId === center)
                .flatMap((x) => x.items.map((i) => i.name)),
            ]),
          ].sort()}
          close={close}
          enabled={enabled}
          copies={copies}
          requested={requested}
          basket={basket}
          displayCenters={displayCenters}
          refresh={() => router.refresh()}
          saved={saved}
        />
      )}
      {print && createPortal(<Receipt {...print} />, document.body)}
    </section>
  )
}
