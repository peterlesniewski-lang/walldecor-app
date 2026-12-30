'use client'

import { Fragment, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { KsefSelectionBar, type PaymentAccountOption } from './ksef-selection-bar'
import type { SupplierCardDocument } from './supplier-card-view'
import { SupplierSettlePanel } from './supplier-settle-panel'
import { defaultPaymentAccountId } from '@/lib/finance/invoice-payment-account'
import { formatLedgerDate, formatLedgerMoney } from '@/lib/finance/ledger-format'
import { warsawToday, type BulkPaymentBalance, type BulkPaymentResult } from '@/lib/finance/ksef-selection'

interface Props {
  documents: SupplierCardDocument[]
  supplierName: string
  supplierNip: string | null
  /** Accounts a payment can be taken from; the first bank account in PLN is the default. */
  accounts: PaymentAccountOption[]
}

const FROM_FILE_NOTE = 'Dokument dodany z pliku — płatność zmienia się w szkicu importu w skrzynce KSeF.'

/**
 * The supplier's documents still owed, with the same selection bar as the KSeF inbox:
 * tick the invoices one transfer will cover to get its title and amount, then mark them paid.
 */
export function SupplierOpenDocuments({ documents, supplierName, supplierNip, accounts }: Props) {
  const router = useRouter()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [paidDate, setPaidDate] = useState(() => warsawToday())
  const [accountId, setAccountId] = useState<string | null>(() => defaultPaymentAccountId(accounts))
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)
  // The document whose settle panel is open.
  const [settlingId, setSettlingId] = useState<string | null>(null)
  const today = warsawToday()

  const selectable = documents.filter((document) => !document.fromFile)
  const selected = selectable.filter((document) => selectedIds.has(document.id))
  const overdue = selectable.filter((document) => document.state === 'OVERDUE')
  const allSelected = selectable.length > 0 && selected.length === selectable.length

  const toggle = (id: string) => setSelectedIds((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  async function paySelected() {
    if (inFlight.current || selected.length === 0) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    setResult(null)
    const submitted = [...selected]
    try {
      const response = await fetch('/api/finance/ksef/invoices/bulk-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceIds: submitted.map((document) => document.id), paidDate, ...(accountId ? { accountId } : {}) }),
      })
      const data = await response.json().catch(() => ({})) as { results?: BulkPaymentResult[]; balance?: BulkPaymentBalance | null; error?: string }
      if (!response.ok || !data.results) throw new Error(data.error ?? 'Nie udało się zapisać płatności.')
      const paid = data.results.filter((item) => item.outcome === 'paid')
      const failed = data.results.filter((item) => item.outcome === 'failed')
      const failures = failed.map((item) => `${submitted.find((document) => document.id === item.id)?.invoiceNumber ?? item.id}: ${item.error}`).join(' ')
      let balanceNote = ''
      if (data.balance?.newBalance != null && data.balance.currency) {
        balanceNote = ` Z konta ${data.balance.accountName} zeszło ${formatLedgerMoney(data.balance.amount, data.balance.currency)}, saldo: ${formatLedgerMoney(data.balance.newBalance, data.balance.currency)}.`
      }
      const untouched = data.balance ? data.balance.skipped.PARTIAL + data.balance.skipped.CURRENCY : 0
      if (untouched > 0) balanceNote += ` Saldo bez zmian dla ${untouched} (częściowo zapłacone albo inna waluta bez przeliczenia) — popraw je ręcznie.`
      setResult(`Oznaczono jako zapłacone: ${paid.length}. Błędy: ${failed.length}.${failures ? ` ${failures}` : ''}${balanceNote}`)
      setSelectedIds(new Set(failed.map((item) => item.id)))
      // The card is rendered on the server: reload its totals, lists and payment history.
      router.refresh()
    } catch (failure) {
      setError(`${failure instanceof Error ? failure.message : 'Nie udało się zapisać płatności.'} Możesz ponowić zapis — już zapłacone faktury zostaną pominięte.`)
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  /** One settlement from the panel: a partial payment, a refund or a correction applied. */
  async function settle(invoiceId: string, body: Record<string, unknown>, done: string) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const response = await fetch(`/api/finance/ksef/invoices/${invoiceId}/settlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json().catch(() => ({})) as {
        error?: string
        balanceChange?: { accountName: string; amount: number; newBalance: number; currency: string } | null
        balanceSkipped?: string | null
      }
      if (!response.ok) throw new Error(data.error ?? 'Nie udało się zapisać rozliczenia.')
      let note = ''
      if (data.balanceChange) {
        const { accountName, amount, newBalance, currency } = data.balanceChange
        note = amount >= 0
          ? ` Z konta ${accountName} zeszło ${formatLedgerMoney(amount, currency)}, saldo: ${formatLedgerMoney(newBalance, currency)}.`
          : ` Na konto ${accountName} wpłynęło ${formatLedgerMoney(-amount, currency)}, saldo: ${formatLedgerMoney(newBalance, currency)}.`
      } else if (data.balanceSkipped === 'CURRENCY') {
        note = ' Saldo konta bez zmian: dokument jest w innej walucie niż konto i nie ma przeliczenia.'
      }
      setResult(`${done}${note}`)
      setSettlingId(null)
      setSelectedIds(new Set())
      router.refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się zapisać rozliczenia.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  if (documents.length === 0) {
    return (
      <section className="overflow-x-auto rounded-lg border border-[var(--wd-border)] bg-white" aria-label="Dokumenty do zapłaty">
        <p className="px-4 py-6 text-sm" style={{ color: 'var(--wd-text-muted)' }}>Wszystko zapłacone.</p>
        {result && <p role="status" className="border-t border-[var(--wd-border)] px-4 py-3 text-sm">{result}</p>}
      </section>
    )
  }

  return (
    <section className="rounded-lg border border-[var(--wd-border)] bg-white" aria-label="Dokumenty do zapłaty">
      <KsefSelectionBar
        invoices={selected.map((document) => ({
          id: document.id, invoiceNumber: document.invoiceNumber, grossAmount: document.grossAmount, currency: document.currency,
          paymentStatus: 'UNPAID', externalId: document.ksefNumber, supplierNip, supplierName, settledAmount: document.settledAmount,
        }))}
        accounts={accounts}
        accountId={accountId}
        onAccountChange={setAccountId}
        today={today}
        paidDate={paidDate}
        busy={busy}
        disabled={busy}
        onDateChange={setPaidDate}
        onClear={() => setSelectedIds(new Set())}
        onPay={() => void paySelected()}
        scopeLabel="ten dostawca"
      />
      {result && <p role="status" className="border-b border-[var(--wd-border)] px-4 py-3 text-sm">{result}</p>}
      {error && <p role="alert" className="border-b border-[var(--wd-border)] px-4 py-3 text-sm text-red-700">{error}</p>}
      {overdue.length > 0 && (
        <div className="border-b border-[var(--wd-border)] px-4 py-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => setSelectedIds(new Set(overdue.map((document) => document.id)))}
            className="rounded border border-[var(--wd-border)] bg-white px-2 py-1 text-xs font-semibold hover:bg-gray-50 disabled:opacity-40"
          >
            Zaznacz zaległe ({overdue.length})
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase tracking-wide" style={{ color: 'var(--wd-text-muted)' }}>
            <tr>
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  aria-label="Zaznacz wszystkie dokumenty do zapłaty"
                  disabled={busy || selectable.length === 0}
                  checked={allSelected}
                  onChange={() => setSelectedIds(allSelected ? new Set() : new Set(selectable.map((document) => document.id)))}
                />
              </th>
              <th className="px-4 py-3">Dokument</th><th className="px-4 py-3">Wystawiono</th><th className="px-4 py-3">Termin</th><th className="px-4 py-3">Stan</th><th className="px-4 py-3 text-right">Kwota</th><th className="px-4 py-3 text-right">Pozostało</th><th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wd-border)]">
            {documents.map((document) => (
              <Fragment key={document.id}>
              <tr className={selectedIds.has(document.id) ? 'bg-amber-50/40' : undefined}>
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label={`Zaznacz fakturę ${document.invoiceNumber}`}
                    title={document.fromFile ? FROM_FILE_NOTE : undefined}
                    disabled={busy || document.fromFile}
                    checked={!document.fromFile && selectedIds.has(document.id)}
                    onChange={() => toggle(document.id)}
                  />
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium">{document.invoiceNumber}{document.correction && <span className="ml-2 text-[11px] font-semibold text-amber-700">korekta</span>}</p>
                  {document.ksefNumber && <p className="num text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>KSeF: {document.ksefNumber}</p>}
                  {document.fromFile && <p className="text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>{FROM_FILE_NOTE}</p>}
                </td>
                <td className="num px-4 py-3">{formatLedgerDate(document.issueDate)}</td>
                <td className={`num px-4 py-3 ${document.state === 'OVERDUE' ? 'font-semibold text-red-700' : ''}`}>{document.dueDate ? formatLedgerDate(document.dueDate) : 'brak terminu'}</td>
                <td className="px-4 py-3">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${document.state === 'OVERDUE' ? 'border-red-100 bg-red-50 text-red-700' : 'border-amber-100 bg-amber-50 text-amber-700'}`}>
                    {document.openAmount < 0 ? 'Korekta do rozliczenia' : document.state === 'OVERDUE' ? 'Po terminie' : 'Do zapłaty'}{document.uncertainPayment ? ' · do wyjaśnienia' : ''}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <p className="num font-semibold">{formatLedgerMoney(document.grossAmount, document.currency)}</p>
                  {document.currency.trim().toUpperCase() !== 'PLN' && (
                    <p className="num text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>
                      {document.plnAmount === null ? 'bez przeliczenia na PLN' : formatLedgerMoney(document.plnAmount)}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <p className="num font-semibold">{formatLedgerMoney(document.openAmount, document.currency)}</p>
                  {document.settledAmount !== 0 && <p className="num text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>rozliczono {formatLedgerMoney(document.settledAmount, document.currency)}</p>}
                </td>
                <td className="px-4 py-3 text-right">
                  {!document.fromFile && document.openAmount !== 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-expanded={settlingId === document.id}
                      aria-label={`Rozlicz ${document.invoiceNumber}`}
                      onClick={() => setSettlingId((current) => (current === document.id ? null : document.id))}
                      className="rounded border border-[var(--wd-border)] bg-white px-2 py-1 text-xs font-semibold hover:bg-gray-50 disabled:opacity-40"
                    >
                      {settlingId === document.id ? 'Zamknij' : 'Rozlicz'}
                    </button>
                  )}
                </td>
              </tr>
              {settlingId === document.id && (
                <tr>
                  <td colSpan={8} className="p-0">
                    <SupplierSettlePanel
                      document={document}
                      counterparts={documents.filter((other) => other.id !== document.id)}
                      accounts={accounts}
                      defaultAccountId={accountId}
                      today={today}
                      busy={busy}
                      onSettle={settle}
                    />
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
