import { date, itemLabel, money, numberOf, salons, snapshot, type Loan } from './model'

export function receiptModel(loan: Loan, version: number) {
  const { event, due, remaining, returned, balance } = snapshot(loan, version)
  const positions = !event ? loan.items : event.newDue ? remaining : returned
  const title = !event
    ? 'Wypożyczenie wzorników i katalogów'
    : event.newDue
      ? 'Zmiana terminu zwrotu'
      : returned.length
        ? 'Potwierdzenie zwrotu'
        : 'Rozliczenie kaucji'

  return {
    number: numberOf(loan) + (event ? ' / ' + version : ''),
    salon: salons[loan.centerId],
    title,
    office: loan.office || null,
    customer: loan.customer,
    phone: loan.phone,
    issued: date(loan.issued),
    due: date(due),
    confirmed: event ? date(event.day) : null,
    previousDue: event?.newDue ? date(snapshot(loan, version - 1).due) : null,
    itemHeading: !event
      ? 'Wydane wzorniki i katalogi'
      : event.newDue
        ? 'U klienta'
        : 'Oddane wzorniki i katalogi',
    items: positions.map((item) => ({ id: item.id, label: itemLabel(item) })),
    remaining: event && !event.newDue ? remaining.map(itemLabel).join(', ') || 'brak wzorników' : null,
    depositLabel: loan.deposit === 0 ? 'Bez kaucji' : 'Kaucja zwrotna przy wydaniu',
    deposit: money(loan.deposit),
    method: loan.method,
    refund:
      loan.deposit > 0 && event && !event.newDue
        ? [money(event.refund), event.method].filter(Boolean).join(' ')
        : null,
    balance: loan.deposit > 0 && event ? money(balance) : null,
    staff: event?.staff ?? loan.staff,
  }
}
