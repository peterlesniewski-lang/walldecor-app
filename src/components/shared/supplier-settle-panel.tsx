'use client'

import { useState } from 'react'
import type { PaymentAccountOption } from './ksef-selection-bar'
import type { SupplierCardDocument } from './supplier-card-view'
import { formatLedgerMoney } from '@/lib/finance/ledger-format'

interface Props {
  document: SupplierCardDocument
  /** The supplier's other open documents: corrections for an invoice, invoices for a correction. */
  counterparts: SupplierCardDocument[]
  accounts: PaymentAccountOption[]
  defaultAccountId: string | null
  today: string
  busy: boolean
  /** Records one settlement; `invoiceId` is the document whose open amount it reduces. */
  onSettle: (invoiceId: string, body: Record<string, unknown>, done: string) => Promise<void>
}

const INPUT = 'rounded border border-[var(--wd-border)] bg-white px-2 py-1.5 text-sm'
const BUTTON = 'rounded bg-[var(--wd-dark)] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40'

const toCents = (value: number) => Math.round(value * 100)
const amountText = (value: number) => (toCents(value) / 100).toFixed(2).replace('.', ',')
/** "1 250,50" → 1250.5; anything that is not an amount → null. */
export function parseAmount(text: string): number | null {
  const normalized = text.replace(/[\s  ]/g, '').replace(',', '.')
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) return null
  return Number(normalized)
}

/**
 * Settling one document on the supplier card. An invoice can be paid in part or in full and
 * reduced by a correction; a correction can be applied against an invoice or closed by a refund.
 */
export function SupplierSettlePanel({ document, counterparts, accounts, defaultAccountId, today, busy, onSettle }: Props) {
  const credit = document.openAmount < 0
  const open = Math.abs(document.openAmount)
  const sameCurrency = counterparts.filter((other) => !other.fromFile && other.currency.trim().toUpperCase() === document.currency.trim().toUpperCase()
    && (credit ? other.openAmount > 0 : other.openAmount < 0))
  const [amount, setAmount] = useState(() => amountText(open))
  const [date, setDate] = useState(today)
  const [accountId, setAccountId] = useState<string | null>(defaultAccountId)
  const [counterpartId, setCounterpartId] = useState(sameCurrency[0]?.id ?? '')
  const counterpart = sameCurrency.find((other) => other.id === counterpartId) ?? null
  const offsetLimit = counterpart ? Math.min(open, Math.abs(counterpart.openAmount)) : 0
  const [offsetAmount, setOffsetAmount] = useState(() => (sameCurrency[0] ? amountText(Math.min(open, Math.abs(sameCurrency[0].openAmount))) : ''))

  const parsedAmount = parseAmount(amount)
  const amountValid = parsedAmount !== null && toCents(parsedAmount) > 0 && toCents(parsedAmount) <= toCents(open)
  const parsedOffset = parseAmount(offsetAmount)
  const offsetValid = counterpart !== null && parsedOffset !== null && toCents(parsedOffset) > 0 && toCents(parsedOffset) <= toCents(offsetLimit)
  const label = `${document.invoiceNumber}`

  return (
    <div className="space-y-3 bg-gray-50 px-4 py-3 text-sm" role="group" aria-label={`Rozliczenie dokumentu ${label}`}>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!amountValid) return
          // A correction is closed by money coming back, so its payment is negative.
          void onSettle(document.id, { kind: 'PAYMENT', amount: credit ? -parsedAmount : parsedAmount, date, ...(accountId ? { accountId } : {}) },
            credit ? `Zapisano zwrot ${formatLedgerMoney(parsedAmount, document.currency)} za ${label}.` : `Zapisano płatność ${formatLedgerMoney(parsedAmount, document.currency)} za ${label}.`)
        }}
      >
        <p className="w-full text-xs font-semibold">{credit ? 'Zwrot od dostawcy' : 'Płatność'} <span className="font-normal text-[var(--wd-text-muted)]">· {credit ? 'do rozliczenia' : 'pozostało'} {formatLedgerMoney(open, document.currency)}</span></p>
        <label className="text-xs font-medium">Kwota
          <input className={`${INPUT} num mt-1 block w-32`} inputMode="decimal" aria-label={`Kwota ${credit ? 'zwrotu' : 'płatności'} za ${label}`} aria-invalid={!amountValid} value={amount} onChange={(event) => setAmount(event.target.value)} disabled={busy} />
        </label>
        <label className="text-xs font-medium">Data
          <input type="date" className={`${INPUT} mt-1 block`} aria-label={`Data ${credit ? 'zwrotu' : 'płatności'} za ${label}`} value={date} onChange={(event) => setDate(event.target.value)} disabled={busy} />
        </label>
        {accounts.length > 0 && (
          <label className="text-xs font-medium">{credit ? 'Na konto' : 'Z konta'}
            <select className={`${INPUT} mt-1 block max-w-[15rem]`} aria-label={`Konto dla ${label}`} value={accountId ?? ''} onChange={(event) => setAccountId(event.target.value || null)} disabled={busy}>
              {accounts.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              <option value="">Nie zmieniaj salda</option>
            </select>
          </label>
        )}
        <button type="submit" className={BUTTON} disabled={busy || !amountValid || !date}>{credit ? 'Zapisz zwrot' : 'Zapisz płatność'}</button>
        {!amountValid && <p className="w-full text-xs text-red-700">Podaj kwotę większą od zera i nie większą niż {formatLedgerMoney(open, document.currency)}.</p>}
      </form>

      {sameCurrency.length > 0 && (
        <form
          className="flex flex-wrap items-end gap-2 border-t border-[var(--wd-border)] pt-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!offsetValid || !counterpart) return
            const invoice = credit ? counterpart : document
            const correction = credit ? document : counterpart
            void onSettle(invoice.id, { kind: 'OFFSET', creditInvoiceId: correction.id, amount: parsedOffset, date },
              `Rozliczono ${formatLedgerMoney(parsedOffset, document.currency)} z korekty ${correction.invoiceNumber} na poczet ${invoice.invoiceNumber}.`)
          }}
        >
          <p className="w-full text-xs font-semibold">{credit ? 'Na poczet faktury' : 'Rozliczenie korektą'}</p>
          <label className="text-xs font-medium">{credit ? 'Faktura' : 'Korekta'}
            <select
              className={`${INPUT} mt-1 block max-w-[22rem]`}
              aria-label={credit ? `Faktura, na poczet której idzie ${label}` : `Korekta do rozliczenia z ${label}`}
              value={counterpartId}
              disabled={busy}
              onChange={(event) => {
                const next = sameCurrency.find((other) => other.id === event.target.value)
                setCounterpartId(event.target.value)
                if (next) setOffsetAmount(amountText(Math.min(open, Math.abs(next.openAmount))))
              }}
            >
              {sameCurrency.map((other) => (
                <option key={other.id} value={other.id}>{other.invoiceNumber} · {credit ? 'pozostało' : 'dostępne'} {formatLedgerMoney(Math.abs(other.openAmount), other.currency)}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">Kwota
            <input className={`${INPUT} num mt-1 block w-32`} inputMode="decimal" aria-label={`Kwota rozliczenia korektą dla ${label}`} aria-invalid={!offsetValid} value={offsetAmount} onChange={(event) => setOffsetAmount(event.target.value)} disabled={busy} />
          </label>
          <button type="submit" className={BUTTON} disabled={busy || !offsetValid}>{credit ? 'Rozlicz na poczet faktury' : 'Rozlicz korektą'}</button>
          {!offsetValid && <p className="w-full text-xs text-red-700">Podaj kwotę większą od zera i nie większą niż {formatLedgerMoney(offsetLimit, document.currency)}.</p>}
        </form>
      )}
    </div>
  )
}
