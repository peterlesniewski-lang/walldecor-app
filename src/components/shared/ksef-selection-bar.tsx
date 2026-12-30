'use client'

import { useState } from 'react'
import { hasPartlySettled, selectedInvoiceTotals, selectedOpenTotals, type SelectableKsefInvoice } from '@/lib/finance/ksef-selection'
import { TRANSFER_TITLE_LIMIT, buildTransferTitle, ksefNumberOf, type TransferTitle } from '@/lib/finance/ksef-transfer-title'

export interface PaymentAccountOption {
  id: string
  name: string
  currency: string
  type?: string
  balance: number
}

interface Props {
  invoices: SelectableKsefInvoice[]
  /** Accounts a payment can be taken from; an empty list hides the choice. */
  accounts?: PaymentAccountOption[]
  /** Chosen account, or null for "do not change any balance". */
  accountId?: string | null
  onAccountChange?: (accountId: string | null) => void
  /** Business date of today (Europe/Warsaw), to flag back-dated payments. */
  today?: string
  paidDate: string
  busy: boolean
  disabled: boolean
  onDateChange: (value: string) => void
  onClear: () => void
  onPay: () => void
  /** What the selection covers; the inbox selects within the current page. */
  scopeLabel?: string
}

type Totals = ReturnType<typeof selectedInvoiceTotals>

function formatTotalList(totals: Totals) {
  return totals.map(({ currency, amount }) =>
    `${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${currency}`
  ).join(' · ') || '—'
}

const formatTotals = (invoices: SelectableKsefInvoice[]) => formatTotalList(selectedInvoiceTotals(invoices))

// Plain "4523,69" for a single currency (ready to paste into a bank form); full text when mixed.
function copyableTotalList(totals: Totals) {
  if (totals.length === 1) return totals[0].amount.toFixed(2).replace('.', ',')
  return formatTotalList(totals)
}

const copyableTotal = (invoices: SelectableKsefInvoice[]) => copyableTotalList(selectedInvoiceTotals(invoices))

export function CopyButton({ text, label, children, className }: { text: string; label: string; children: React.ReactNode; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('error')
    }
    setTimeout(() => setState('idle'), 1500)
  }
  return (
    <button type="button" onClick={() => void copy()} disabled={!text} aria-label={label} title={label} className={className}>
      {state === 'copied' ? 'Skopiowano ✓' : state === 'error' ? 'Nie udało się skopiować' : children}
    </button>
  )
}

// Keyed by the proposed title in the parent, so a changed selection (or a freshly issued
// collective identifier) resets manual edits.
function TransferTitleField({ initial }: { initial: string }) {
  const [text, setText] = useState(initial)
  const over = text.length > TRANSFER_TITLE_LIMIT
  return (
    <>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
        <label htmlFor="ksef-transfer-title" className="font-medium">Tytuł przelewu</label>
        <span className={`num ${over ? 'font-semibold text-red-600' : 'text-[var(--wd-text-muted)]'}`} aria-live="polite">{text.length} / {TRANSFER_TITLE_LIMIT} znaków{over ? ` (za dużo o ${text.length - TRANSFER_TITLE_LIMIT})` : ''}</span>
      </div>
      <div className="flex gap-2">
        <input id="ksef-transfer-title" type="text" value={text} onChange={(event) => setText(event.target.value)} aria-invalid={over} className={`num min-w-0 flex-1 rounded border bg-white px-2 py-2 text-sm ${over ? 'border-red-500 bg-red-50' : 'border-[var(--wd-border)]'}`} />
        <CopyButton text={text} label="Kopiuj tytuł przelewu" className="whitespace-nowrap rounded border border-[var(--wd-border)] px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-40">Kopiuj</CopyButton>
      </div>
    </>
  )
}

/**
 * What the owner has to know before pasting the title into the bank: the KSeF numbers are
 * mandatory from 1.01.2027, three fit into 140 characters, and one transfer pays one supplier.
 */
function TransferTitleNotes({ title, collective }: { title: TransferTitle; collective: boolean }) {
  if (title.ksefNumbers.length === 0) return null
  const tooLong = !collective && title.text.length > TRANSFER_TITLE_LIMIT
  return (
    <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-[var(--wd-text-muted)]">
      <p>
        {collective
          ? `Identyfikator zbiorczy KSeF — zastępuje numery KSeF ${title.ksefNumbers.length} faktur.`
          : 'Numery KSeF faktur — od 1.01.2027 obowiązkowe w tytule przelewu.'}
        {title.withoutKsefNumber > 0 && ` Dokumenty spoza KSeF (${title.withoutKsefNumber}) mają zwykły numer faktury.`}
      </p>
      {title.supplierCount > 1 && (
        <p className="font-semibold text-amber-700">Zaznaczono faktury {title.supplierCount} dostawców. Jeden przelew to jeden dostawca — zaznacz faktury jednego, żeby dostać gotowy tytuł.</p>
      )}
      {tooLong && title.supplierCount === 1 && (
        <p className="font-semibold text-red-600">W tytule mieszczą się najwyżej trzy numery KSeF. Użyj identyfikatora zbiorczego albo podziel płatność na kilka przelewów.</p>
      )}
      {(collective || title.ksefNumbers.length > 1) && title.supplierCount === 1 && (
        <p>Split payment: w polu „numer faktury” mieści się jeden numer{collective ? ' — wklej ten identyfikator.' : ', więc przy kilku fakturach potrzebny jest identyfikator zbiorczy.'}</p>
      )}
    </div>
  )
}

export function KsefSelectionBar({ invoices, accounts = [], accountId = null, onAccountChange, today, paidDate, busy, disabled, onDateChange, onClear, onPay, scopeLabel = 'bieżąca strona' }: Props) {
  const account = accounts.find((option) => option.id === accountId) ?? null
  const backDated = Boolean(account && today && paidDate && paidDate < today)
  const unpaid = invoices.filter((invoice) => invoice.paymentStatus !== 'PAID')
  // After a partial payment the transfer covers what is left, not the invoice total.
  const openTotals = selectedOpenTotals(invoices)
  const partlySettled = hasPartlySettled(invoices)
  // An identifier issued by KSeF belongs to the exact selection it was requested for.
  const selectionKey = invoices.map((invoice) => invoice.id).join('|')
  const [collective, setCollective] = useState<{ selectionKey: string; number: string } | null>(null)
  const [collectiveState, setCollectiveState] = useState<{ selectionKey: string; busy: boolean; error: string | null } | null>(null)
  const collectiveNumber = collective?.selectionKey === selectionKey ? collective.number : null
  const requesting = collectiveState?.selectionKey === selectionKey && collectiveState.busy
  const collectiveError = collectiveState?.selectionKey === selectionKey ? collectiveState.error : null
  const title = buildTransferTitle(invoices, collectiveNumber)
  const ksefInvoices = invoices.filter((invoice) => ksefNumberOf(invoice) !== null)

  async function requestCollectiveIdentifier() {
    if (requesting) return
    setCollectiveState({ selectionKey, busy: true, error: null })
    try {
      const response = await fetch('/api/finance/ksef/collective-identifier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceIds: ksefInvoices.map((invoice) => invoice.id) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || typeof data.collectiveIdentifierNumber !== 'string') {
        throw new Error(typeof data.error === 'string' ? data.error : 'Nie udało się uzyskać identyfikatora zbiorczego.')
      }
      setCollective({ selectionKey, number: data.collectiveIdentifierNumber })
      setCollectiveState(null)
    } catch (failure) {
      setCollectiveState({ selectionKey, busy: false, error: failure instanceof Error ? failure.message : 'Nie udało się uzyskać identyfikatora zbiorczego.' })
    }
  }

  return (
    <section aria-label="Zaznaczone faktury" className="sticky top-0 z-20 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-[var(--wd-border)] bg-[var(--wd-surface,#faf9f6)] px-4 py-3 shadow-sm">
      <div aria-live="polite" className="text-sm">
        <p className="font-semibold">Zaznaczono: {invoices.length} <span className="font-normal text-[var(--wd-text-muted)]">· {scopeLabel}</span></p>
        <p>Suma brutto:{' '}
          <CopyButton text={invoices.length ? copyableTotal(invoices) : ''} label="Kopiuj sumę brutto" className="num cursor-pointer rounded font-bold underline decoration-dotted underline-offset-2 hover:bg-black/5 disabled:cursor-default disabled:no-underline">
            {formatTotals(invoices)}
          </CopyButton>
        </p>
        {partlySettled && (
          <p>Pozostało do przelewu:{' '}
            <CopyButton text={copyableTotalList(openTotals)} label="Kopiuj kwotę pozostałą do przelewu" className="num cursor-pointer rounded font-bold underline decoration-dotted underline-offset-2 hover:bg-black/5">
              {formatTotalList(openTotals)}
            </CopyButton>
          </p>
        )}
        {invoices.length > 0 && (
          <p className="text-xs text-[var(--wd-text-muted)]">Do oznaczenia: {unpaid.length} · {formatTotalList(openTotals)}{unpaid.length < invoices.length ? ` · już zapłacone: ${invoices.length - unpaid.length}` : ''}</p>
        )}
      </div>
      {invoices.length > 0 && (
        <div className="min-w-[16rem] flex-1">
          <TransferTitleField key={title.text} initial={title.text} />
          <TransferTitleNotes title={title} collective={Boolean(collectiveNumber)} />
          {title.canUseCollectiveIdentifier && title.supplierCount === 1 && !collectiveNumber && (
            <button
              type="button"
              onClick={() => void requestCollectiveIdentifier()}
              disabled={disabled || requesting}
              title="KSeF nadaje jeden 35-znakowy identyfikator dla zaznaczonych faktur tego dostawcy. Zostaje w KSeF na stałe — nie da się go zmienić ani usunąć."
              className="mt-1.5 rounded border border-[var(--wd-border)] bg-white px-2 py-1 text-xs font-semibold hover:bg-gray-50 disabled:opacity-40"
            >
              {requesting ? 'Pobieram z KSeF…' : `Identyfikator zbiorczy dla ${title.ksefNumbers.length} faktur`}
            </button>
          )}
          {collectiveError && <p role="alert" className="mt-1 text-[11px] font-semibold text-red-600">{collectiveError}</p>}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {accounts.length > 0 && (
          <label className="text-xs font-medium">
            Płatność z konta
            <select
              aria-label="Konto, z którego idą płatności"
              value={accountId ?? ''}
              onChange={(event) => onAccountChange?.(event.target.value || null)}
              disabled={disabled}
              title="Oznaczenie faktury jako zapłaconej pomniejsza saldo tego konta. Dotyczy też przycisku „Zapłacona” w wierszu."
              className="mt-1 block max-w-[15rem] rounded border border-[var(--wd-border)] bg-white px-2 py-2 text-sm"
            >
              {accounts.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name} · {new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(option.balance)} {option.currency}
                </option>
              ))}
              <option value="">Nie pomniejszaj salda</option>
            </select>
          </label>
        )}
        <label className="text-xs font-medium">
          Data płatności
          <input type="date" aria-label="Data płatności grupowej" value={paidDate} onChange={(event) => onDateChange(event.target.value)} disabled={disabled} className="mt-1 block rounded border border-[var(--wd-border)] bg-white px-2 py-2 text-sm" />
        </label>
        <button type="button" onClick={onPay} disabled={disabled || unpaid.length === 0 || !paidDate} className="rounded bg-[var(--wd-dark)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
          {busy ? 'Zapisywanie płatności…' : `Oznacz jako zapłacone (${unpaid.length})`}
        </button>
        <button type="button" onClick={onClear} disabled={disabled || invoices.length === 0} className="rounded border border-[var(--wd-border)] px-3 py-2 text-sm disabled:opacity-40">Odznacz</button>
        {account && (
          <p className={`basis-full text-[11px] leading-snug ${backDated ? 'font-semibold text-amber-700' : 'text-[var(--wd-text-muted)]'}`}>
            {backDated
              ? `Płatność z datą wsteczną: jeśli saldo konta ${account.name} wpisano już po tym przelewie, wybierz „Nie pomniejszaj salda”.`
              : `Oznaczenie płatności pomniejszy saldo konta ${account.name}.`}
          </p>
        )}
      </div>
    </section>
  )
}
