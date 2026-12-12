import { date, salons, snapshot, type Loan } from './model'

export function plusDays(from: string, days: number) {
  return new Date(Date.parse(from) + days * 86400000).toISOString().slice(0, 10)
}
const warsawDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' })
export function contactedToday(loan: Loan, day: string) {
  const { due } = snapshot(loan)
  return (
    loan.contacts?.some(
      (c) => c.kind !== 'note' && c.due === due && warsawDate.format(c.createdAt) === day,
    ) ?? false
  )
}
export function needsReminder(loan: Loan, day: string) {
  const { remaining, due } = snapshot(loan)
  return !!remaining.length && due <= plusDays(day, 1) && !contactedToday(loan, day)
}
export function reminderText(loan: Loan, day: string) {
  const { remaining, due } = snapshot(loan)
  const what = remaining.length === 1 ? 'wzornika' : 'wzorników'
  const when =
    due < day
      ? 'termin zwrotu ' + what + ' minął ' + date(due)
      : 'przypominamy o zwrocie ' +
        what +
        ' ' +
        (due === day ? 'dzisiaj, ' : due === plusDays(day, 1) ? 'jutro, ' : 'do ') +
        date(due)
  return (
    'Dzień dobry, ' +
    when +
    ' (' +
    remaining.length +
    ' szt.)' +
    '. W razie potrzeby przedłużenia prosimy o kontakt. WallDecor, salon ' +
    salons[loan.centerId] +
    '.'
  )
}
export function smsUrl(phone: string, text: string, apple: boolean) {
  const digits = phone.replace(/\D/g, '')
  const recipient = (phone.trim().startsWith('+') ? '+' : '') + digits
  return 'sms:' + recipient + (apple ? '&' : '?') + 'body=' + encodeURIComponent(text)
}
