import type { BankBalanceReference } from '@/lib/cash/bank-balance-reference'
import { pluralPl } from '@/lib/plural-pl'
import styles from './dashboard-theme.module.css'

/** Account fields the notes need; only bank accounts carry a `bankReference`. */
export interface ReferencedAccount {
  currency: string
  bankReference?: BankBalanceReference | null
}

const WHEN = new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const formatAmount = (value: number) => value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatWhen = (iso: string) => WHEN.format(new Date(iso))
const daysAgo = (days: number) => (days === 0 ? 'dzisiaj' : `${days} ${pluralPl(days, 'dzień', 'dni', 'dni')} temu`)
const LABEL = 'Saldo z banku'
const NEVER = 'Saldo nie było jeszcze wpisane z banku.'

/** What the app took off (or put back on) the balance since it was last typed in. */
function paidSinceText({ count, amount }: BankBalanceReference['paidSince'], currency: string): string | null {
  if (count === 0 && amount === 0) return null
  // Positive amount = money left the account, so it shows with a minus.
  const signed = `${amount > 0 ? '−' : '+'}${formatAmount(Math.abs(amount))} ${currency}`
  if (count === 0) return `Od tego czasu cofnięte płatności: ${signed}`
  return `Od tego czasu zapłacono ${count} ${pluralPl(count, 'fakturę', 'faktury', 'faktur')}: ${signed}`
}

/** Under one account: when its balance was typed in and what the app has changed since. */
export function BankReferenceNote({ account }: { account: ReferencedAccount }) {
  const reference = account.bankReference
  if (!reference) return null
  const paid = paidSinceText(reference.paidSince, account.currency)
  return (
    <div className="pb-1.5 text-right text-[10px] leading-snug" style={{ color: 'var(--wd-text-muted)' }}>
      {reference.confirmedAt === null ? (
        <p className={styles.warning}>{NEVER}</p>
      ) : reference.stale ? (
        <p className={styles.warning}>{LABEL}: {formatWhen(reference.confirmedAt)} ({daysAgo(reference.ageDays ?? 0)}). Wpisz aktualne.</p>
      ) : (
        <p>{LABEL}: {formatWhen(reference.confirmedAt)}</p>
      )}
      {paid && <p className="num">{paid}</p>}
    </div>
  )
}

/** One line for a whole card, visible while its account list is folded. */
export function CardReferenceNote({ accounts, currency }: { accounts: readonly ReferencedAccount[]; currency: string }) {
  const references = accounts.flatMap((account) => (account.bankReference ? [account.bankReference] : []))
  if (references.length === 0) return null
  const paid = paidSinceText({
    count: references.reduce((sum, reference) => sum + reference.paidSince.count, 0),
    amount: Math.round(references.reduce((sum, reference) => sum + reference.paidSince.amount, 0) * 100) / 100,
  }, currency)
  const never = references.some((reference) => reference.confirmedAt === null)
  // The oldest figure decides how far the card total can be trusted.
  const oldest = references.reduce<BankBalanceReference | null>((current, reference) => (
    reference.confirmedAt !== null && (current === null || reference.confirmedAt < current.confirmedAt!) ? reference : current
  ), null)
  return (
    <div className="mt-1.5 text-[10px] leading-snug" style={{ color: 'var(--wd-text-muted)' }}>
      {never ? (
        <p className={styles.warning}>{NEVER}</p>
      ) : oldest && oldest.stale ? (
        <p className={styles.warning}>{LABEL} sprzed {oldest.ageDays} {pluralPl(oldest.ageDays ?? 0, 'dnia', 'dni', 'dni')}. Wpisz aktualne.</p>
      ) : oldest ? (
        <p>{LABEL}: {formatWhen(oldest.confirmedAt!)}</p>
      ) : null}
      {paid && <p className="num">{paid}</p>}
    </div>
  )
}
