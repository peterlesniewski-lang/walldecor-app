import type { SampleLoan, SampleLoanEvent, SampleLoanItem } from '@/generated/prisma'

export type Loan = SampleLoan & { items: SampleLoanItem[]; events: SampleLoanEvent[] }
export const salons: Record<string, string> = { PUL: 'Puławska', JAG: 'Jagiellońska' }
export const methods = ['Karta', 'Gotówka', 'BLIK', 'Przelew'] as const
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date())
export function defaultDue(day: string) {
  if (!day || !Number.isFinite(Date.parse(day))) return ''
  return new Date(Date.parse(day) + 3 * 86400000).toISOString().slice(0, 10)
}
export const date = (s: string) => s.split('-').reverse().join('.')
export const money = (n: number) => (n / 100).toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })
export const numberOf = (r: Loan) => 'W/' + r.issued.slice(0, 4) + '/' + String(r.id).padStart(3, '0')
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s()+.-]/g, '')
    .replaceAll('ł', 'l')
export function snapshot(r: Loan, version = r.version) {
  const events = r.events.filter((e) => e.version <= version)
  return {
    due: events.filter((e) => e.newDue).at(-1)?.newDue ?? r.originalDue,
    balance: r.deposit - events.reduce((n, e) => n + e.refund, 0),
    remaining: r.items.filter((i) => i.returnedAtVersion === null || i.returnedAtVersion > version),
    returned: r.items.filter((i) => i.returnedAtVersion === version),
    event: events.at(-1),
  }
}
export const labels = {
  late: 'Po terminie',
  due: 'Na dziś',
  open: 'W terminie',
  money: 'Do rozliczenia',
  done: 'Zamknięte',
}
export function status(r: Loan, day: string): keyof typeof labels {
  const s = snapshot(r)
  if (!s.remaining.length) return s.balance ? 'money' : 'done'
  return s.due < day ? 'late' : s.due === day ? 'due' : 'open'
}
