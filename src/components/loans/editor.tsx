import { useEffect, useRef, useState, type FormEvent } from 'react'
import { saveLoan } from '@/app/(dashboard)/wyp/actions'
import { Thumbnail } from '@/components/library/cover'
import { coverName, itemCover, type NamedCover } from '@/lib/loans/model'
import { CopyPicker } from './picker'
import {
  registerLabel,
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
import css from './loans.module.css'

export type Destination = 'print' | 'tablet' | 'register'
export type Edit = { kind: 'issue' } | { kind: 'deadline' | 'return'; loan: Loan; preselected?: number[] }
export function Editor({
  edit,
  day,
  staff,
  center,
  history,
  manual = new Map<string, NamedCover>(),
  suggestions,
  copies,
  enabled,
  requested,
  displayCenters = [],
  refresh,
  close,
  saved,
}: {
  edit: Edit
  day: string
  staff: string
  center: string
  history: ArchitectContact[]
  manual?: Map<string, NamedCover>
  suggestions: string[]
  copies: LoanCopy[]
  enabled: string[]
  requested?: number
  displayCenters?: string[]
  refresh: () => void
  close: () => void
  saved: (loan: Loan, destination: Destination) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [issued, setIssued] = useState(day),
    [custom, setCustom] = useState<string | null>(null)
  const [books, setBooks] = useState(['']),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [salon, setSalon] = useState(center)
  const linked = enabled.includes(salon)
  const [selected, setSelected] = useState(() => copies.filter((c) => c.id === requested && !c.busy))
  const local = copies.filter((c) => c.centerId === salon)
  const unavailable = selected.some((copy) => !local.some((c) => c.id === copy.id && !c.busy))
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
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const f = new FormData(event.currentTarget),
      get = (k: string) => String(f.get(k) ?? '').trim()
    const input = !r
      ? {
          kind: 'issue',
          centerId: salon,
          customer: get('customer'),
          phone: get('phone'),
          ...(waived ? { office: office.trim() } : {}),
          issued,
          due: get('due'),
          items: linked ? selected.map((copy) => copy.id) : books.map((b) => b.trim()).filter(Boolean),
          deposit: Math.round(Number(get('deposit')) * 100),
          method,
        }
      : {
          kind: edit.kind,
          id: r.id,
          version: r.version,
          ...(edit.kind === 'deadline'
            ? { due: get('due') }
            : {
                day: get('day'),
                items: f.getAll('item').map(Number),
                refund: Math.round(Number(refund) * 100),
                method: method || null,
              }),
        }
    const submitter = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const destination = submitter === 'print' || submitter === 'tablet' ? submitter : 'register'
    setBusy(true)
    setError('')
    try {
      const result = r ? await saveLoan(input, center || undefined) : await saveLoan(input)
      if (result.loan) saved(result.loan, destination)
      else {
        setError(result.error)
        refresh()
      }
    } catch {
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
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        required={!r || Number(refund) > 0}
      >
        <option value="">Wybierz</option>
        {(r ? methods : issueMethods).map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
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
      <form onSubmit={submit}>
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
                <label>
                  Nowy termin zwrotu
                  <input required type="date" name="due" min={r.issued} defaultValue={s.due} />
                </label>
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
                  {s.remaining.map((i) => (
                    <label className={css.check} key={i.id}>
                      <input
                        type="checkbox"
                        name="item"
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
                    </label>
                  ))}
                  <label>
                    Data zwrotu
                    <input
                      type="date"
                      name="day"
                      required
                      defaultValue={day}
                      max={day}
                      min={r.events.filter((e) => !e.newDue).at(-1)?.day ?? r.issued}
                    />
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
                            value={refund}
                            onChange={(e) => setRefund(e.target.value)}
                          />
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
                    value={salon}
                    onChange={(e) => {
                      setQuery('')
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
                </label>
              )}
              <div className={css.pair}>
                {payment}
                <label>
                  Kaucja zwrotna (zł)
                  <input
                    name="deposit"
                    type="number"
                    min={waived ? '0' : '.01'}
                    step=".01"
                    value={waived ? '0' : deposit}
                    onChange={(e) => setDeposit(e.target.value)}
                    readOnly={waived}
                    required={!waived}
                  />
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
                      maxLength={150}
                      value={office}
                      onChange={(e) => setOffice(e.target.value)}
                    />
                  </label>
                </>
              )}
              <div className={css.pair}>
                <label>
                  Imię i nazwisko
                  <input
                    name="customer"
                    required
                    maxLength={150}
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value)}
                  />
                </label>
                <label>
                  Telefon
                  <input
                    name="phone"
                    type="tel"
                    required
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
                <label>
                  Data wydania
                  <input
                    type="date"
                    required
                    max={day}
                    value={issued}
                    onChange={(e) => setIssued(e.target.value)}
                  />
                </label>
                <label>
                  Termin zwrotu
                  <input
                    type="date"
                    required
                    name="due"
                    min={issued}
                    value={custom ?? defaultDue(issued)}
                    onChange={(e) => setCustom(e.target.value)}
                  />
                </label>
              </div>
              <button className={css.link} type="button" onClick={() => setCustom(null)}>
                Ustaw 3 dni od wydania
              </button>
              <p>
                <b>Wzorniki i katalogi</b>
              </p>
              {requested !== undefined && !copies.some((c) => c.id === requested && !c.busy) && (
                <p role="alert">Wskazany egzemplarz jest niedostępny. Sprawdź salon i wybierz inną sztukę.</p>
              )}
              {!salon ? (
                <p>Najpierw wybierz salon.</p>
              ) : linked ? (
                <>
                  <Scanner
                    title="Skanuj wzorniki"
                    source={{
                      kind: 'issue',
                      copies,
                      center: salon,
                      selected,
                      accept: (added) => setSelected([...selected, ...added]),
                    }}
                  />
                  <CopyPicker
                    key={salon}
                    copies={local}
                    selected={selected}
                    setSelected={setSelected}
                    refresh={refresh}
                  />
                </>
              ) : (
                <>
                  <small>
                    Skanowanie QR będzie dostępne po włączeniu wypożyczeń z Biblioteki dla tego salonu. Przy
                    kilku egzemplarzach dopisz numer do nazwy. Podpowiedzi obejmują historię i sfotografowane
                    kolekcje. Sprawdź dostępność w salonie.
                  </small>
                  <datalist id="copies">
                    {suggestions.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                  {books.map((b, i) => (
                    <div className={css.line} key={i}>
                      <Thumbnail cover={manual.get(coverName(b))} />
                      <input
                        aria-label={'Wzornik ' + (i + 1)}
                        list="copies"
                        placeholder="Producent i kolekcja"
                        required={books.length === 1}
                        maxLength={150}
                        value={b}
                        onChange={(e) => setBooks(books.map((v, j) => (i === j ? e.target.value : v)))}
                      />
                      {books.length > 1 && (
                        <button
                          type="button"
                          aria-label={'Usuń wzornik ' + (i + 1)}
                          onClick={() => setBooks(books.filter((_, j) => j !== i))}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    className={css.link}
                    disabled={books.length >= 100}
                    onClick={() => setBooks([...books, ''])}
                  >
                    ＋ Dodaj wzornik
                  </button>
                </>
              )}
            </>
          )}
          {waived && <small>Wypożyczenie bez kaucji. Przy zwrocie wystarczy przyjąć wzorniki.</small>}
          {!waived && edit.kind !== 'deadline' && (
            <small>Wpis dotyczy rejestru wypożyczeń. Operację w kasie salonu zapisz osobno.</small>
          )}
          {error && <p role="alert">{error}</p>}
          <div className={css.actions}>
            <button
              disabled={!r && linked && (!selected.length || unavailable)}
              className={css.primary}
              value="print"
            >
              Zapisz i drukuj
            </button>
            <button disabled={!r && linked && (!selected.length || unavailable)}>Zapisz</button>
            {displayCenters.includes(r?.centerId ?? salon) && (
              <button value="tablet" disabled={!r && linked && (!selected.length || unavailable)}>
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
