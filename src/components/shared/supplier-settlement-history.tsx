'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SupplierCardPayment } from './supplier-card-view'
import { formatLedgerDate, formatLedgerMoney } from '@/lib/finance/ledger-format'

const KIND_LABEL = { PAYMENT: 'Płatność', OFFSET: 'Korekta', LEGACY: 'Zapłacona' } as const

/**
 * How the supplier's documents were settled, newest first. A recorded settlement can be taken
 * back on its own; a document marked as paid without one can be reopened in full.
 */
export function SupplierSettlementHistory({ payments }: { payments: SupplierCardPayment[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(key: string, request: () => Promise<Response>, done: string) {
    if (busy) return
    setBusy(key)
    setError(null)
    setMessage(null)
    try {
      const response = await request()
      const data = await response.json().catch(() => ({})) as { error?: string; balanceChange?: { accountName: string; amount: number; currency: string } | null }
      if (!response.ok) throw new Error(data.error ?? 'Nie udało się cofnąć rozliczenia.')
      const returned = data.balanceChange ? ` Na konto ${data.balanceChange.accountName} wróciło ${formatLedgerMoney(Math.abs(data.balanceChange.amount), data.balanceChange.currency)}.` : ''
      setMessage(`${done}${returned}`)
      router.refresh()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Nie udało się cofnąć rozliczenia.')
    } finally {
      setBusy(null)
    }
  }

  const undo = (payment: SupplierCardPayment) => run(
    payment.settlementId!,
    () => fetch(`/api/finance/ksef/settlements/${payment.settlementId}`, { method: 'DELETE' }),
    `Cofnięto rozliczenie ${formatLedgerMoney(payment.amount, payment.currency)} za ${payment.invoiceNumber}.`,
  )
  const reopen = (payment: SupplierCardPayment) => run(
    `legacy-${payment.invoiceId}`,
    () => fetch(`/api/finance/ksef/invoices/${payment.invoiceId}/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentStatus: 'UNPAID', dueDate: payment.dueDate }),
    }),
    `Dokument ${payment.invoiceNumber} jest znowu do rozliczenia.`,
  )

  return (
    <section className="overflow-x-auto rounded-lg border border-[var(--wd-border)] bg-white" aria-label="Historia rozliczeń">
      {message && <p role="status" className="border-b border-[var(--wd-border)] px-4 py-3 text-sm">{message}</p>}
      {error && <p role="alert" className="border-b border-[var(--wd-border)] px-4 py-3 text-sm text-red-700">{error}</p>}
      {payments.length === 0 ? <p className="px-4 py-6 text-sm" style={{ color: 'var(--wd-text-muted)' }}>Brak rozliczeń.</p> : (
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase tracking-wide" style={{ color: 'var(--wd-text-muted)' }}>
            <tr><th className="px-4 py-3">Data</th><th className="px-4 py-3">Rodzaj</th><th className="px-4 py-3">Dokument</th><th className="px-4 py-3">Konto</th><th className="px-4 py-3 text-right">Kwota</th><th className="px-4 py-3" /></tr>
          </thead>
          <tbody className="divide-y divide-[var(--wd-border)]">
            {payments.map((payment) => {
              const key = payment.settlementId ?? `legacy-${payment.invoiceId}`
              return (
                <tr key={key}>
                  <td className="num px-4 py-3">{payment.paidAt ? formatLedgerDate(payment.paidAt) : 'data nieznana'}</td>
                  <td className="px-4 py-3">
                    {KIND_LABEL[payment.kind]}
                    {payment.kind === 'OFFSET' && payment.creditInvoiceNumber && <span className="block text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>{payment.creditInvoiceNumber}</span>}
                    {payment.kind === 'LEGACY' && <span className="block text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>bez zapisanego rozliczenia</span>}
                  </td>
                  <td className="px-4 py-3 font-medium">{payment.invoiceNumber}</td>
                  <td className="px-4 py-3" style={payment.accountName ? undefined : { color: 'var(--wd-text-muted)' }}>
                    {payment.kind === 'OFFSET' ? '—' : payment.accountName ?? 'nie zapisano'}
                    {payment.accountAmount && <span className="num block text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>{formatLedgerMoney(payment.accountAmount.amount, payment.accountAmount.currency)}</span>}
                  </td>
                  <td className="num px-4 py-3 text-right font-semibold">{formatLedgerMoney(payment.amount, payment.currency)}</td>
                  <td className="px-4 py-3 text-right">
                    {payment.canChange && <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void (payment.settlementId ? undo(payment) : reopen(payment))}
                      aria-label={payment.settlementId ? `Cofnij rozliczenie ${payment.invoiceNumber} z ${payment.paidAt ? formatLedgerDate(payment.paidAt) : 'nieznanej daty'}` : `Otwórz ponownie ${payment.invoiceNumber}`}
                      title={payment.settlementId ? 'Cofa to jedno rozliczenie; płatność wraca na swoje konto.' : 'Dokument wraca do rozliczenia w pełnej kwocie.'}
                      className="rounded border border-[var(--wd-border)] bg-white px-2 py-1 text-xs font-semibold hover:bg-gray-50 disabled:opacity-40"
                    >
                      {busy === key ? '…' : payment.settlementId ? 'Cofnij' : 'Otwórz ponownie'}
                    </button>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
