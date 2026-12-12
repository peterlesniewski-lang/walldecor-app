import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { plusDays } from '@/lib/loans/reminders'
import type { Basket } from '@/lib/loans/cart'
import { Where } from '@/components/library/where'
import { saveLoan } from '@/app/(dashboard)/wyp/actions'
import { Thumbnail } from '@/components/library/cover'
import { coverName, itemCover, type NamedCover } from '@/lib/loans/model'
import { CopyPicker } from './picker'
import {
  registerLabel,
  normalize,
  type LoanCopy,
  defaultDue,
  architectMethod,
  findArchitects,
  type ArchitectContact,
  issueMethods,
  methods,
  money,
  numberOf,
  salons,
  snapshot,
  type Loan,
} from '@/lib/loans/model'
import { Scanner } from './scanner'
import { cents, issueErrors, changeErrors, type Fields } from '@/lib/loans/validation'
import css from './loans.module.css'

export type Destination = 'print' | 'tablet' | 'register'
export type Edit = { kind: 'issue' } | { kind: 'deadline' | 'return'; loan: Loan; preselected?: number[] }
export function Editor({
  edit,
  day,
  staff,
  center,
  history,
  catalog = [],
  manual = new Map<string, NamedCover>(),
  suggestions,
  copies,
  enabled,
  requested,
  basket,
  displayCenters = [],
  refresh,
  close,
  saved,
}: {
  edit: Edit
  day: string
  staff: string
  center: string
  catalog?: import('@/lib/loans/model').CatalogName[]
  history: (ArchitectContact & { items?: Loan['items'] })[]
  manual?: Map<string, NamedCover>
  suggestions: string[]
  copies: LoanCopy[]
  enabled: string[]
  requested?: number
  basket?: Basket
  displayCenters?: string[]
  refresh: () => void
  close: () => void
  saved: (loan: Loan, destination: Destination) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [issued, setIssued] = useState(day),
    [custom, setCustom] = useState<string | null>(null)
  const [books, setBooks] = useState(basket?.names.length ? basket.names : ['']),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [salon, setSalon] = useState(center)
  const linked = enabled.includes(salon)
  const [selected, setSelected] = useState(
    () => basket?.copies ?? copies.filter((c) => c.id === requested && !c.busy && !c.manualConflict),
  )
  const local = copies.filter((c) => c.centerId === salon)
  const unavailable = selected.some(
    (copy) => !local.some((c) => c.id === copy.id && !c.busy && !c.manualConflict),
  )
  const [checked, setChecked] = useState<number[]>(edit.kind === 'return' ? (edit.preselected ?? []) : [])
  const [refund, setRefund] = useState('0')
  const r = edit.kind === 'issue' ? null : edit.loan,
    s = r && snapshot(r)
  const [method, setMethod] = useState('')
  const [query, setQuery] = useState('')
  const [customer, setCustomer] = useState('')
  const [phone, setPhone] = useState('')
  const [office, setOffice] = useState('')
  const contacts = method === architectMethod ? findArchitects(history, salon, query) : []
  const [deposit, setDeposit] = useState('')
  const waived = r ? r.deposit === 0 : method === architectMethod
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const [deadline, setDeadline] = useState(s?.due ?? '')
  const [returned, setReturned] = useState(day)
  const [submitted, setSubmitted] = useState(false)
  const [server, setServer] = useState<Fields>({})
  const rows = books.map((name, index) => ({ name: name.trim(), index })).filter((row) => row.name)
  const input =
    edit.kind === 'issue'
      ? {
          kind: edit.kind,
          centerId: salon,
          customer: customer.trim(),
          phone: phone.trim(),
          ...(waived ? { office: office.trim() } : {}),
          issued,
          due: custom ?? defaultDue(issued),
          ...(!linked ? { transition: true as const } : {}),
          items: [...rows.map((row) => row.name), ...selected.map((c) => c.id)],
          deposit: waived ? 0 : cents(deposit),
          method,
        }
      : edit.kind === 'deadline'
        ? { kind: edit.kind, id: edit.loan.id, version: edit.loan.version, due: deadline }
        : {
            kind: edit.kind,
            id: edit.loan.id,
            version: edit.loan.version,
            day: returned,
            items: checked,
            refund: cents(refund),
            method: method || null,
          }
  const localErrors = input.kind === 'issue' ? issueErrors(input, day) : changeErrors(r!, input, day)
  if (!r && !linked && salon) {
    const coded = new Set(local.flatMap((c) => [normalize(c.name), normalize(c.code)]))
    rows.forEach(({ name }, i) => {
      if (coded.has(normalize(name)))
        localErrors[`book${i}`] =
          'Wybierz egzemplarz z kodem z listy powyżej. Dla innej sztuki bez kodu dopisz numer.'
    })
  }
  if (!r && linked && rows.length)
    localErrors.items = 'Salon wymaga teraz kodów. Usuń wpisy bez kodu i wybierz egzemplarze.'
  const visible: Fields = {
    ...server,
    ...(submitted ? localErrors : /[^+0-9 ()-]/.test(phone) ? { phone: localErrors.phone } : {}),
  }
  const errors: Fields = { ...visible }
  if (!r) {
    // Optional blank rows are omitted from the payload. Map compact indices back to visible inputs.
    for (const key of Object.keys(visible) as (keyof Fields)[]) if (key.startsWith('book')) delete errors[key]
    rows.forEach(({ index }, i) => {
      errors[`book${index}`] = visible[`book${i}`]
    })
  }
  function field(key: keyof Fields) {
    return errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': 'loan-error-' + key } : {}
  }
  function hint(key: keyof Fields) {
    return errors[key] ? (
      <span className={css.fieldError} id={'loan-error-' + key}>
        {errors[key]}
      </span>
    ) : null
  }
  const [focusRequest, requestFocus] = useState(0)
  // Move focus in the same frame that makes the server errors visible.
  useLayoutEffect(() => {
    if (!focusRequest) return
    const first = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"],[data-save-error]')
    first?.focus({ preventScroll: true })
    first?.scrollIntoView?.({ block: 'center' })
  }, [focusRequest])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setSubmitted(true)
    setServer({})
    setError('')
    if (Object.keys(localErrors).length) {
      requestFocus((n) => n + 1)
      return
    }
    const submitter = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const destination = submitter === 'print' || submitter === 'tablet' ? submitter : 'register'
    setBusy(true)
    try {
      const result = r ? await saveLoan(input, center || undefined) : await saveLoan(input)
      if (result.loan) saved(result.loan, destination)
      else {
        if (result.fields) setServer(result.fields)
        else setError(result.error)
        requestFocus((n) => n + 1)
        refresh()
      }
    } catch {
      requestFocus((n) => n + 1)
      setError('Nie można potwierdzić zapisu. Sprawdź połączenie i odśwież rejestr przed kolejną próbą.')
    } finally {
      setBusy(false)
    }
  }
  const payment = (
    <label>
      {r ? 'Forma zwrotu' : 'Forma płatności'}
      <select
        name="method"
        {...field('method')}
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        required={!r || Number(refund) > 0}
      >
        <option value="">Wybierz</option>
        {(r ? methods : issueMethods).map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
      {hint('method')}
    </label>
  )
  return (
    <dialog
      ref={ref}
      className={css.editor}
      aria-labelledby="loan-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form noValidate onSubmit={submit}>
        <small>WallDecor · {staff}</small>
        <h2 id="loan-title">
          {!r
            ? 'Nowe wypożyczenie'
            : edit.kind === 'deadline'
              ? 'Zmień termin'
              : s?.remaining.length
                ? 'Przyjmij zwrot'
                : 'Rozlicz kaucję'}
        </h2>
        <fieldset disabled={busy}>
          {r && s ? (
            <>
              <p>
                {r.customer} · {numberOf(r)} · {salons[r.centerId]}
              </p>
              {edit.kind === 'deadline' ? (
                <>
                  <label>
                    Nowy termin zwrotu
                    <input
                      required
                      type="date"
                      name="due"
                      {...field('due')}
                      min={r.issued}
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                    />
                    {hint('due')}
                  </label>
                  <div className={css.actions}>
                    {[3, 7].map((n) => (
                      <button
                        type="button"
                        key={n}
                        onClick={() => setDeadline(plusDays(s.due < day ? day : s.due, n))}
                      >
                        +{n} dni
                      </button>
                    ))}
                  </div>
                  <small>
                    {s.due < day ? 'Przedłużenie od dzisiaj.' : 'Przedłużenie od obecnego terminu.'} Zatwierdź
                    przyciskiem Zapisz.
                  </small>
                </>
              ) : (
                <>
                  {!!s.remaining.length && <p>Zaznacz tylko oddane wzorniki.</p>}
                  {s.remaining.some((i) => i.copyId != null) && (
                    <Scanner
                      title="Skanuj zwrot"
                      source={{
                        kind: 'return',
                        loans: [r],
                        center: r.centerId,
                        checked,
                        accept: (_, ids) => setChecked([...checked, ...ids]),
                      }}
                    />
                  )}
                  {hint('items')}
                  {s.remaining.map((i) => (
                    <label className={css.check} key={i.id}>
                      <input
                        type="checkbox"
                        name="item"
                        {...field('items')}
                        value={i.id}
                        checked={checked.includes(i.id)}
                        onChange={(e) =>
                          setChecked(
                            e.target.checked ? [...checked, i.id] : checked.filter((id) => id !== i.id),
                          )
                        }
                      />
                      <Thumbnail cover={itemCover(i, manual)} />
                      {registerLabel(i)}
                      <Where shelf={i.copy?.shelf} />
                    </label>
                  ))}
                  <label>
                    Data zwrotu
                    <input
                      type="date"
                      name="day"
                      {...field('day')}
                      required
                      value={returned}
                      onChange={(e) => setReturned(e.target.value)}
                      max={day}
                      min={r.events.filter((e) => !e.newDue).at(-1)?.day ?? r.issued}
                    />
                    {hint('day')}
                  </label>
                  {s.balance > 0 && (
                    <>
                      <p>
                        Do oddania klientowi <b>{money(s.balance)}</b>
                      </p>
                      <div className={css.pair}>
                        <label>
                          Zwrócono (zł)
                          <input
                            type="number"
                            required
                            min="0"
                            max={s.balance / 100}
                            step=".01"
                            name="refund"
                            {...field('refund')}
                            value={refund}
                            onChange={(e) => setRefund(e.target.value)}
                          />
                          {hint('refund')}
                        </label>
                        {payment}
                      </div>
                      <button
                        type="button"
                        className={css.link}
                        onClick={() => setRefund(String(s.balance / 100))}
                      >
                        Wpisz całe saldo
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              {center ? (
                <p>Salon · {salons[center]}</p>
              ) : (
                <label>
                  Salon
                  <select
                    required
                    name="center"
                    {...field('centerId')}
                    value={salon}
                    onChange={(e) => {
                      setQuery('')
                      setServer({})
                      setSalon(e.target.value)
                      setSelected([])
                    }}
                  >
                    <option value="">Wybierz salon</option>
                    {Object.entries(salons).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  {hint('centerId')}
                </label>
              )}
              <div className={css.pair}>
                {payment}
                <label>
                  Kaucja zwrotna (zł)
                  <input
                    name="deposit"
                    {...field('deposit')}
                    type="number"
                    min={waived ? '0' : '.01'}
                    step=".01"
                    value={waived ? '0' : deposit}
                    onChange={(e) => setDeposit(e.target.value)}
                    readOnly={waived}
                    required={!waived}
                  />
                  {hint('deposit')}
                </label>
              </div>
              {waived && (
                <>
                  {salon && (
                    <div className={css.contacts}>
                      <label>
                        Znajdź architekta w historii salonu
                        <input
                          type="search"
                          autoComplete="off"
                          placeholder="Biuro, nazwisko lub telefon"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.preventDefault()
                          }}
                        />
                      </label>
                      {contacts.map((contact) => (
                        <button
                          key={contact.id}
                          type="button"
                          onClick={() => {
                            setCustomer(contact.customer)
                            setPhone(contact.phone)
                            setOffice(contact.office)
                            setQuery('')
                          }}
                        >
                          {contact.customer} · {contact.phone}
                          {contact.office && <small>{contact.office}</small>}
                        </button>
                      ))}
                      {query.trim() && !contacts.length && (
                        <small role="status">Brak wyników. Wpisz dane poniżej.</small>
                      )}
                    </div>
                  )}
                  <label>
                    Nazwa biura (opcjonalnie)
                    <input
                      name="office"
                      {...field('office')}
                      maxLength={150}
                      value={office}
                      onChange={(e) => setOffice(e.target.value)}
                    />
                    {hint('office')}
                  </label>
                </>
              )}
              <div className={css.pair}>
                <label>
                  Imię i nazwisko
                  <input
                    name="customer"
                    {...field('customer')}
                    required
                    maxLength={150}
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value)}
                  />
                  {hint('customer')}
                </label>
                <label>
                  Telefon
                  <input
                    name="phone"
                    {...field('phone')}
                    type="tel"
                    placeholder="np. 500 000 000"
                    autoComplete="tel"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                  {hint('phone')}
                </label>
                <label>
                  Data wydania
                  <input
                    type="date"
                    required
                    max={day}
                    name="issued"
                    {...field('issued')}
                    value={issued}
                    onChange={(e) => setIssued(e.target.value)}
                  />
                  {hint('issued')}
                </label>
                <label>
                  Termin zwrotu
                  <input
                    type="date"
                    required
                    name="due"
                    {...field('due')}
                    min={issued}
                    value={custom ?? defaultDue(issued)}
                    onChange={(e) => setCustom(e.target.value)}
                  />
                  {hint('due')}
                </label>
              </div>
              <button className={css.link} type="button" onClick={() => setCustom(null)}>
                Ustaw 3 dni od wydania
              </button>
              <p>
                <b>Wzorniki i katalogi</b>
              </p>
              {requested !== undefined &&
                !copies.some((c) => c.id === requested && !c.busy && !c.manualConflict) && (
                  <p role="alert">
                    Wskazany egzemplarz jest niedostępny. Sprawdź salon i wybierz inną sztukę.
                  </p>
                )}
              {!salon ? (
                <p>Najpierw wybierz salon.</p>
              ) : (
                <>
                  {!linked && (
                    <small>
                      Wyszukaj wzornik lub wpisz go ręcznie. Przy pozycjach bez kodu sprawdź obecność w
                      salonie. Potwierdzone egzemplarze możesz też skanować.
                    </small>
                  )}
                  {(linked || local.length > 0) && (
                    <Scanner
                      title="Skanuj wzorniki"
                      source={{
                        kind: 'issue',
                        manualCount: rows.length,
                        copies,
                        center: salon,
                        selected,
                        accept: (added) => {
                          setServer({})
                          setSelected([...selected, ...added])
                        },
                      }}
                    />
                  )}
                  {hint('items')}
                  <CopyPicker
                    transition={
                      linked
                        ? undefined
                        : {
                            catalog,
                            covers: manual,
                            names: rows.map((r) => r.name),
                            open: new Set(
                              history
                                .filter((l) => l.centerId === salon)
                                .flatMap((l) =>
                                  (l.items ?? [])
                                    .filter((i) => !i.copyId && i.returnedAtVersion === null)
                                    .map((i) => normalize(i.name)),
                                ),
                            ),
                            add: (name) => {
                              setServer({})
                              const i = books.findIndex((b) => !b.trim())
                              setBooks(i < 0 ? [...books, name] : books.map((v, j) => (j === i ? name : v)))
                            },
                          }
                    }
                    validation={field('items')}
                    key={salon}
                    copies={local}
                    selected={selected}
                    setSelected={(next) => {
                      setServer({})
                      setSelected(next)
                    }}
                    refresh={refresh}
                  />
                  {(!linked || rows.length > 0) && (
                    <>
                      <p>
                        <b>Bez kodu</b> · z listy lub wpisane ręcznie
                      </p>
                      <datalist id="copies">
                        {suggestions.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                      {books.map((b, i) => (
                        <div key={i}>
                          <div className={css.line}>
                            <Thumbnail cover={manual.get(coverName(b))} />
                            <input
                              {...field(`book${i}`)}
                              aria-label={'Wzornik ' + (i + 1)}
                              list="copies"
                              placeholder="Producent i kolekcja"
                              required={books.length === 1 && !selected.length}
                              maxLength={150}
                              value={b}
                              onChange={(e) => {
                                setServer({})
                                setBooks(books.map((v, j) => (i === j ? e.target.value : v)))
                              }}
                            />
                            {(books.length > 1 || !!b) && (
                              <button
                                type="button"
                                aria-label={'Usuń wzornik ' + (i + 1)}
                                onClick={() => {
                                  setServer({})
                                  setBooks(books.length === 1 ? [''] : books.filter((_, j) => j !== i))
                                }}
                              >
                                ×
                              </button>
                            )}
                          </div>
                          {hint(`book${i}`)}
                        </div>
                      ))}
                      <button
                        type="button"
                        className={css.link}
                        disabled={linked || books.length + selected.length >= 100}
                        onClick={() => setBooks([...books, ''])}
                      >
                        ＋ Dodaj wzornik ręcznie
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {waived && <small>Wypożyczenie bez kaucji. Przy zwrocie wystarczy przyjąć wzorniki.</small>}
          {!waived && edit.kind !== 'deadline' && (
            <small>Wpis dotyczy rejestru wypożyczeń. Operację w kasie salonu zapisz osobno.</small>
          )}
          {error && (
            <p data-save-error tabIndex={-1} role="alert">
              {error}
            </p>
          )}
          <div className={css.actions}>
            <button disabled={!r && unavailable} className={css.primary} value="print">
              Zapisz i drukuj
            </button>
            <button disabled={!r && unavailable}>Zapisz</button>
            {displayCenters.includes(r?.centerId ?? salon) && (
              <button value="tablet" disabled={!r && unavailable}>
                Zapisz i przejdź do podpisu
              </button>
            )}
            <button type="button" onClick={close}>
              Anuluj
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  )
}
