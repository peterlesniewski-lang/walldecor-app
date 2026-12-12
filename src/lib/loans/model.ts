import type { SampleLoanContact, SampleLoan, SampleLoanEvent, SampleLoanItem } from '@/generated/prisma'

export type Loan = SampleLoan & {
  items: (SampleLoanItem & {
    copy?: { code: string; shelf?: string; collection?: { cover: { revision: string } | null } } | null
  })[]
  contacts?: Pick<SampleLoanContact, 'id' | 'kind' | 'body' | 'staff' | 'createdAt' | 'due'>[]
  events: SampleLoanEvent[]
}
export const salons: Record<string, string> = { PUL: 'Puławska', JAG: 'Jagiellońska' }
export const methods = ['Karta', 'Gotówka', 'BLIK', 'Przelew'] as const
export const architectMethod = 'Biuro archi'
export const issueMethods = [...methods, architectMethod] as const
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
export type ArchitectContact = Pick<Loan, 'id' | 'centerId' | 'method' | 'office' | 'customer' | 'phone'>

// The register is ordered newest first, including closed loans.
export function findArchitects(history: ArchitectContact[], salon: string, query: string) {
  const needle = normalize(query)
  if (!salon || !needle) return []
  const seen = new Set<string>()
  const results: ArchitectContact[] = []
  for (const loan of history) {
    if (loan.centerId !== salon || loan.method !== architectMethod) continue
    const person = normalize(loan.customer) + ':' + normalize(loan.phone)
    const key = person + ':' + normalize(loan.office)
    if (seen.has(key)) continue
    seen.add(key)
    // Skip older entries without an office once the same contact has supplied one.
    seen.add(person + ':')
    if ([loan.office, loan.customer, loan.phone].some((value) => normalize(value).includes(needle))) {
      results.push(loan)
      if (results.length === 8) break
    }
  }
  return results
}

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

export const itemLabel = (item: Pick<SampleLoanItem, 'name' | 'copyCode'>) =>
  item.copyCode ? item.name + ' · ' + item.copyCode : item.name

// Reconciled legacy items have a current spine code, but no code on the original receipt.
export const registerLabel = (item: Loan['items'][number]) =>
  itemLabel({ name: item.name, copyCode: item.copyCode ?? item.copy?.code ?? null })

export const coverName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl')
export type NamedCover = { name: string; revision: string }
export function itemCover(item: Loan['items'][number], manual: Map<string, NamedCover>) {
  return item.copyId ? item.copy?.collection?.cover : manual.get(coverName(item.name))
}

export type CatalogName = {
  blocked?: boolean
  id: number
  name: string
  brand: string
  aliases: string
  tags: string
}
export type LoanCopy = {
  shelf?: string
  due?: string
  manualConflict?: boolean
  cover?: { revision: string } | null
  id: number
  centerId: string
  code: string
  name: string
  brand: string
  aliases: string
  tags: string
  searchText: string
  busy: boolean
}

// Each line describes one design. Never combine evidence from different designs.
export function matchCopy(copy: LoanCopy, query: string) {
  const common = normalize([copy.name, copy.brand, copy.code, copy.shelf, copy.aliases, copy.tags].join('|'))
  const terms = query
    .split(/[\s+]+/)
    .map(normalize)
    .filter((term) => term && !common.includes(term))
  if (!terms.length) return ''
  return copy.searchText.split(/\r?\n/).find((line) => {
    const text = normalize(line)
    return terms.every((term) => text.includes(term))
  })
}
