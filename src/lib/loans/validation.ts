import { CashierDateSchema, MAX_MONEY_CENTS } from '@/lib/cashier/contracts'
import { architectMethod, date, money, normalize, snapshot, type Loan } from './model'

export type Fields = Partial<
  Record<
    | 'centerId'
    | 'customer'
    | 'phone'
    | 'office'
    | 'method'
    | 'deposit'
    | 'issued'
    | 'due'
    | 'items'
    | 'day'
    | 'refund'
    | `book${number}`,
    string
  >
>
export const phoneHint =
  'Wpisz numer telefonu, np. 500 000 000 lub +48 500 000 000. Podaj co najmniej 6 cyfr.'
export function validPhone(value: string) {
  const v = value.trim()
  return /^[+0-9 ()-]{6,30}$/.test(v) && v.replace(/\D/g, '').length >= 6
}
export function cents(value: string) {
  if (!value.trim()) return NaN
  const n = Number(value)
  return Number.isFinite(n) && Math.round(n * 100) / 100 === n ? Math.round(n * 100) : NaN
}
const amountHint = 'Wpisz kwotę w złotych, maksymalnie dwa miejsca po przecinku.'
export const fieldHints: Fields = {
  centerId: 'Wybierz salon.',
  customer: 'Wpisz imię i nazwisko (do 150 znaków).',
  phone: phoneHint,
  office: 'Skróć nazwę biura do 150 znaków.',
  method: 'Wybierz formę płatności.',
  deposit: amountHint,
  issued: 'Podaj poprawną datę wydania.',
  due: 'Podaj poprawny termin zwrotu.',
  day: 'Podaj poprawną datę zwrotu.',
  refund: amountHint,
  items: 'Podaj od 1 do 100 wzorników. Nazwa może mieć do 150 znaków.',
}
export function issueErrors(
  v: {
    centerId: string
    method: string
    deposit: number
    customer: string
    phone: string
    office?: string
    issued: string
    due: string
    items: (string | number)[]
  },
  today: string,
) {
  const errors: Fields = {}
  if (!v.centerId) errors.centerId = fieldHints.centerId
  if (!v.method) errors.method = fieldHints.method
  if (!Number.isInteger(v.deposit)) errors.deposit = 'Wpisz kwotę kaucji, np. 200 lub 200,50.'
  else if (v.deposit > MAX_MONEY_CENTS)
    errors.deposit = 'Maksymalna kaucja to ' + money(MAX_MONEY_CENTS) + '.'
  else if (v.deposit < 0) errors.deposit = 'Kaucja nie może być ujemna.'
  else if (v.method === architectMethod && v.deposit !== 0)
    errors.deposit = 'Dla biura archi kaucja wynosi 0 zł.'
  else if (v.method !== architectMethod && !v.deposit)
    errors.deposit = 'Wpisz kaucję większą od 0 zł. Bez kaucji wybierz „Biuro archi”.'
  if (!v.customer.trim() || v.customer.trim().length > 150) errors.customer = fieldHints.customer
  if (!validPhone(v.phone)) errors.phone = phoneHint
  if ((v.office?.trim().length ?? 0) > 150) errors.office = fieldHints.office
  if (!CashierDateSchema.safeParse(v.issued).success) errors.issued = fieldHints.issued
  else if (v.issued > today) errors.issued = 'Data wydania nie może być późniejsza niż ' + date(today) + '.'
  if (!CashierDateSchema.safeParse(v.due).success) errors.due = fieldHints.due
  else if (!errors.issued && v.due < v.issued)
    errors.due = 'Wybierz termin od ' + date(v.issued) + ' (dzień wydania).'
  const seen = new Set<string>()
  v.items.forEach((value, i) => {
    if (typeof value !== 'string') return
    const key = normalize(value)
    if (!key || value.trim().length > 150) errors[`book${i}`] = 'Podaj nazwę wzornika do 150 znaków.'
    else if (seen.has(key))
      errors[`book${i}`] = 'Ten wzornik jest już na liście. Przy drugim egzemplarzu dopisz jego numer.'
    seen.add(key)
  })
  if (v.items.length > 100) errors.items = 'Na jednym dokumencie możesz wydać do 100 wzorników.'
  if (!v.items.length && v.centerId) errors.items = 'Dodaj co najmniej jeden wzornik.'
  return errors
}
export function changeErrors(
  loan: Loan,
  v:
    | { kind: 'deadline'; due: string }
    | { kind: 'return'; day: string; items: number[]; refund: number; method: string | null },
  today: string,
) {
  const errors: Fields = {}
  const s = snapshot(loan)
  if (v.kind === 'deadline') {
    if (!CashierDateSchema.safeParse(v.due).success) errors.due = fieldHints.due
    else if (v.due < loan.issued) errors.due = 'Wybierz termin od ' + date(loan.issued) + ' (dzień wydania).'
    else if (v.due === s.due) errors.due = 'Wybierz inny termin. Obecny to ' + date(s.due) + '.'
    return errors
  }
  const min = loan.events.filter((e) => !e.newDue).at(-1)?.day ?? loan.issued
  if (!CashierDateSchema.safeParse(v.day).success) errors.day = fieldHints.day
  else if (v.day < min || v.day > today)
    errors.day = 'Wybierz datę zwrotu od ' + date(min) + ' do ' + date(today) + '.'
  if (!Number.isInteger(v.refund)) errors.refund = amountHint
  else if (v.refund < 0) errors.refund = 'Kwota zwrotu nie może być ujemna.'
  else if (v.refund > s.balance) errors.refund = 'Możesz zwrócić maksymalnie ' + money(s.balance) + '.'
  else if (!v.items.length && !v.refund) {
    if (!s.remaining.length) errors.refund = 'Wpisz kwotę zwracaną klientowi.'
    else
      errors.items = s.balance
        ? 'Zaznacz oddane wzorniki lub wpisz kwotę zwrotu.'
        : 'Zaznacz oddane wzorniki.'
  }
  if (v.refund > 0 && !v.method) errors.method = 'Wybierz formę zwrotu kaucji.'
  return errors
}
