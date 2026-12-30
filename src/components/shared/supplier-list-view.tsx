'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { InvoiceMoneyUnconverted, invoiceDocumentLabel } from './invoice-payment-money-summary'
import { supplierCardHref, type SupplierSummary } from '@/lib/finance/supplier-ledger'
import { summarizeInvoiceMoney } from '@/lib/finance/invoice-money'
import { formatLedgerDate, formatLedgerMoney } from '@/lib/finance/ledger-format'

/** `SupplierSummary` as it crosses to the browser: dates as ISO strings. */
export type SupplierRow = Omit<SupplierSummary, 'lastIssueDate' | 'lastPaidAt'> & { lastIssueDate: string; lastPaidAt: string | null }

const digits = (value: string) => value.replace(/\D/g, '')

export function SupplierListView({ suppliers }: { suppliers: SupplierRow[] }) {
  const [search, setSearch] = useState('')
  const [onlyOwed, setOnlyOwed] = useState(false)

  const visible = useMemo(() => {
    const text = search.trim().toLowerCase()
    const textDigits = digits(text)
    return suppliers.filter((supplier) => {
      if (onlyOwed && supplier.owed.count === 0) return false
      if (!text) return true
      return supplier.name.toLowerCase().includes(text) || (textDigits !== '' && digits(supplier.taxId ?? '').includes(textDigits))
    })
  }, [suppliers, search, onlyOwed])

  // Totals follow the visible rows, so a search answers "how much do I owe these suppliers".
  const owed = summarizeInvoiceMoney(visible.flatMap((supplier) => [
    { currency: 'PLN', grossAmount: supplier.owed.plnAmount },
    ...supplier.owed.unconvertedByCurrency.map((row) => ({ currency: row.currency, grossAmount: row.amount })),
  ]))
  const overduePln = visible.reduce((sum, supplier) => sum + Math.round(supplier.overdue.plnAmount * 100), 0) / 100
  const owedSuppliers = visible.filter((supplier) => supplier.owed.count > 0).length

  return (
    <div className="space-y-4">
      <div>
        <p className="data-label">Rozrachunki</p>
        <h1 className="text-2xl font-semibold" style={{ color: 'var(--wd-dark)' }}>Dostawcy</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--wd-text-muted)' }}>
          Dokumenty ze skrzynki KSeF pogrupowane według NIP dostawcy. Kwoty to pełne kwoty dokumentów, tak jak w skrzynce.
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-[var(--wd-border)] bg-white p-4">
          <p className="data-label">Do zapłaty</p>
          <p className="num mt-1 text-xl font-semibold" style={{ color: 'var(--wd-dark)' }}>{formatLedgerMoney(owed.plnAmount)}</p>
          {owed.unconvertedByCurrency.filter((row) => row.currency !== 'PLN').map((row) => (
            <p key={row.currency} className="num mt-1 text-[11px] text-amber-700">+ {formatLedgerMoney(row.amount, row.currency)} bez przeliczenia</p>
          ))}
        </div>
        <div className="rounded-lg border border-[var(--wd-border)] bg-white p-4">
          <p className="data-label">W tym po terminie</p>
          <p className={`num mt-1 text-xl font-semibold ${overduePln > 0 ? 'text-red-700' : ''}`}>{formatLedgerMoney(overduePln)}</p>
        </div>
        <div className="rounded-lg border border-[var(--wd-border)] bg-white p-4">
          <p className="data-label">Dostawcy z saldem</p>
          <p className="num mt-1 text-xl font-semibold" style={{ color: 'var(--wd-dark)' }}>{owedSuppliers} <span className="text-sm font-normal" style={{ color: 'var(--wd-text-muted)' }}>z {visible.length}</span></p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--wd-border)] bg-white p-4">
        <label className="relative min-w-[240px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--wd-text-muted)' }} />
          <input
            className="w-full rounded border border-[var(--wd-border)] py-2 pl-9 pr-3 text-sm"
            placeholder="Nazwa lub NIP dostawcy"
            aria-label="Szukaj dostawcy"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyOwed} onChange={(event) => setOnlyOwed(event.target.checked)} />
          Tylko z saldem do zapłaty
        </label>
      </div>

      <section className="overflow-x-auto rounded-lg border border-[var(--wd-border)] bg-white">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="bg-gray-50 text-xs uppercase tracking-wide" style={{ color: 'var(--wd-text-muted)' }}>
            <tr>
              <th className="px-4 py-3">Dostawca</th>
              <th className="px-4 py-3 text-right">Dokumenty</th>
              <th className="px-4 py-3 text-right">Do zapłaty</th>
              <th className="px-4 py-3 text-right">Po terminie</th>
              <th className="px-4 py-3">Ostatnia płatność</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wd-border)]">
            {visible.map((supplier) => (
              <tr key={supplier.key} className="hover:bg-gray-50">
                <td className="px-4 py-3">
                  <Link href={supplierCardHref(supplier.key)} className="font-medium underline-offset-2 hover:underline" style={{ color: 'var(--wd-dark)' }}>
                    {supplier.name}
                  </Link>
                  <p className="num text-xs" style={{ color: 'var(--wd-text-muted)' }}>{supplier.taxId ?? 'brak NIP'}</p>
                </td>
                <td className="num px-4 py-3 text-right">{supplier.documentCount}</td>
                <td className="px-4 py-3 text-right">
                  {supplier.owed.count === 0 ? <span style={{ color: 'var(--wd-text-muted)' }}>—</span> : (
                    <>
                      <p className="num font-semibold">{formatLedgerMoney(supplier.owed.plnAmount)}</p>
                      <p className="text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>{supplier.owed.count} {invoiceDocumentLabel(supplier.owed.count)}</p>
                      <InvoiceMoneyUnconverted summary={supplier.owed} formatMoney={formatLedgerMoney} />
                    </>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {supplier.overdue.count === 0 ? <span style={{ color: 'var(--wd-text-muted)' }}>—</span> : (
                    <>
                      <p className="num font-semibold text-red-700">{formatLedgerMoney(supplier.overdue.plnAmount)}</p>
                      <p className="text-[11px] text-red-700">{supplier.overdue.count} {invoiceDocumentLabel(supplier.overdue.count)}</p>
                    </>
                  )}
                </td>
                <td className="num px-4 py-3">{formatLedgerDate(supplier.lastPaidAt)}</td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-sm" style={{ color: 'var(--wd-text-muted)' }}>
                {suppliers.length === 0 ? 'W skrzynce KSeF nie ma jeszcze dokumentów.' : 'Żaden dostawca nie pasuje do wyszukiwania.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  )
}
