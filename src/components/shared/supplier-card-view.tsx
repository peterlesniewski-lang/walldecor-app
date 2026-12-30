import Link from 'next/link'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { InvoiceMoneyUnconverted, invoiceDocumentLabel } from './invoice-payment-money-summary'
import { formatLedgerDate, formatLedgerMoney } from '@/lib/finance/ledger-format'
import { SupplierOpenDocuments } from './supplier-open-documents'
import { SupplierSettlementHistory } from './supplier-settlement-history'
import type { PaymentAccountOption } from './ksef-selection-bar'
import type { LedgerDocument, LedgerDocumentState, LedgerPayment, SupplierLedger } from '@/lib/finance/supplier-ledger'

type Dated<T, K extends keyof T> = Omit<T, K> & { [P in K]: string | null }
export type SupplierCardDocument = Dated<LedgerDocument, 'issueDate' | 'dueDate' | 'paidAt'>
export type SupplierCardPayment = Dated<LedgerPayment, 'paidAt' | 'dueDate'>

/** `SupplierLedger` as the card shows it: dates as ISO strings. */
export interface SupplierCardProps {
  name: string
  taxId: string | null
  inboxSearch: string
  documentCount: number
  owed: SupplierLedger['summary']['owed']
  overdue: SupplierLedger['summary']['overdue']
  uncertainCount: number
  paidThisYear: SupplierLedger['paidThisYear']
  year: string
  open: SupplierCardDocument[]
  payments: SupplierCardPayment[]
  documents: SupplierCardDocument[]
  /** Accounts a payment can be taken from, in dashboard order. */
  accounts: PaymentAccountOption[]
}

const STATE: Record<LedgerDocumentState, { label: string; className: string }> = {
  OPEN: { label: 'Do zapłaty', className: 'border-amber-100 bg-amber-50 text-amber-700' },
  OVERDUE: { label: 'Po terminie', className: 'border-red-100 bg-red-50 text-red-700' },
  PAID: { label: 'Zapłacona', className: 'border-green-100 bg-green-50 text-green-700' },
  IGNORED: { label: 'Ignorowana', className: 'border-gray-200 bg-gray-50 text-gray-500' },
  CANCELLED: { label: 'Anulowana', className: 'border-gray-200 bg-gray-50 text-gray-500' },
  IN_REVIEW: { label: 'W trakcie importu', className: 'border-gray-200 bg-gray-50 text-gray-500' },
}

const inboxHref = (search: string, onlyOwed: boolean) =>
  `/finance/ksef?${new URLSearchParams({ ...(onlyOwed ? { paymentStatus: 'OUTSTANDING' } : {}), search }).toString()}`

function StateBadge({ document }: { document: SupplierCardDocument }) {
  const state = STATE[document.state]
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${state.className}`}>
      {state.label}{document.uncertainPayment ? ' · do wyjaśnienia' : ''}
    </span>
  )
}

function Amount({ document }: { document: SupplierCardDocument }) {
  return (
    <>
      <p className="num font-semibold">{formatLedgerMoney(document.grossAmount, document.currency)}</p>
      {document.openAmount !== 0 && document.openAmount !== document.grossAmount && (
        <p className="num text-[11px] text-amber-700">pozostało {formatLedgerMoney(document.openAmount, document.currency)}</p>
      )}
      {document.currency.trim().toUpperCase() !== 'PLN' && (
        <p className="num text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>
          {document.plnAmount === null ? 'bez przeliczenia na PLN' : formatLedgerMoney(document.plnAmount)}
        </p>
      )}
    </>
  )
}

function DocumentNumber({ document }: { document: SupplierCardDocument }) {
  return (
    <>
      <p className="font-medium">{document.invoiceNumber}{document.correction && <span className="ml-2 text-[11px] font-semibold text-amber-700">korekta</span>}</p>
      {document.ksefNumber && <p className="num text-[11px]" style={{ color: 'var(--wd-text-muted)' }}>KSeF: {document.ksefNumber}</p>}
    </>
  )
}

const SECTION = 'overflow-x-auto rounded-lg border border-[var(--wd-border)] bg-white'
const HEAD = 'bg-gray-50 text-xs uppercase tracking-wide'

export function SupplierCardView(props: SupplierCardProps) {
  const muted = { color: 'var(--wd-text-muted)' }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/finance/suppliers" className="inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline" style={muted}>
            <ArrowLeft size={12} /> Dostawcy
          </Link>
          <h1 className="mt-1 text-2xl font-semibold" style={{ color: 'var(--wd-dark)' }}>{props.name}</h1>
          <p className="num text-sm" style={muted}>{props.taxId ? `NIP ${props.taxId}` : 'brak NIP'} · {props.documentCount} {invoiceDocumentLabel(props.documentCount)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {props.owed.count > 0 && (
            <Link href={inboxHref(props.inboxSearch, true)} className="inline-flex items-center gap-1.5 rounded bg-[var(--wd-dark)] px-3 py-2 text-sm font-semibold text-white">
              Zapłać w skrzynce KSeF <ArrowUpRight size={14} />
            </Link>
          )}
          <Link href={inboxHref(props.inboxSearch, false)} className="inline-flex items-center gap-1.5 rounded border border-[var(--wd-border)] bg-white px-3 py-2 text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>
            Dokumenty w skrzynce <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-[var(--wd-border)] bg-white p-4">
          <p className="data-label">Do zapłaty</p>
          <p className="num mt-1 text-xl font-semibold" style={{ color: 'var(--wd-dark)' }}>{formatLedgerMoney(props.owed.plnAmount)}</p>
          <p className="text-[11px]" style={muted}>{props.owed.count} {invoiceDocumentLabel(props.owed.count)}</p>
          <InvoiceMoneyUnconverted summary={props.owed} formatMoney={formatLedgerMoney} />
          {props.uncertainCount > 0 && (
            <p className="mt-1 text-[11px] text-amber-700">
              W tym {props.uncertainCount} {invoiceDocumentLabel(props.uncertainCount)} „częściowo zapłacone” lub „nieustalone”, liczone pełną kwotą.
            </p>
          )}
        </div>
        <div className="rounded-lg border border-[var(--wd-border)] bg-white p-4">
          <p className="data-label">W tym po terminie</p>
          <p className={`num mt-1 text-xl font-semibold ${props.overdue.count > 0 ? 'text-red-700' : ''}`}>{formatLedgerMoney(props.overdue.plnAmount)}</p>
          <p className="text-[11px]" style={muted}>{props.overdue.count} {invoiceDocumentLabel(props.overdue.count)}</p>
          <InvoiceMoneyUnconverted summary={props.overdue} formatMoney={formatLedgerMoney} />
        </div>
        <div className="rounded-lg border border-[var(--wd-border)] bg-white p-4">
          <p className="data-label">Zapłacono w {props.year}</p>
          <p className="num mt-1 text-xl font-semibold" style={{ color: 'var(--wd-dark)' }}>{formatLedgerMoney(props.paidThisYear.plnAmount)}</p>
          <p className="text-[11px]" style={muted}>płatności z datą w tym roku: {props.paidThisYear.count}</p>
          <InvoiceMoneyUnconverted summary={props.paidThisYear} formatMoney={formatLedgerMoney} />
        </div>
      </section>

      <div>
        <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>Do zapłaty</h2>
        <SupplierOpenDocuments documents={props.open} supplierName={props.name} supplierNip={props.taxId} accounts={props.accounts} />
      </div>

      <div>
        <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>Historia rozliczeń</h2>
        <SupplierSettlementHistory payments={props.payments} />
        <p className="mt-1 text-[11px]" style={muted}>
          Płatności i korekty rozliczone w aplikacji można cofać pojedynczo. „Zapłacona bez zapisanego rozliczenia” to dokument oznaczony wcześniej albo automatycznie (KSeF, Subiekt, import z pliku).
        </p>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>Wszystkie dokumenty</h2>
        <section className={SECTION} aria-label="Wszystkie dokumenty">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className={HEAD} style={muted}>
              <tr><th className="px-4 py-3">Dokument</th><th className="px-4 py-3">Wystawiono</th><th className="px-4 py-3">Termin</th><th className="px-4 py-3">Zapłacono</th><th className="px-4 py-3">Stan</th><th className="px-4 py-3 text-right">Kwota</th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--wd-border)]">
              {props.documents.map((document) => {
                const outside = document.state === 'IGNORED' || document.state === 'CANCELLED' || document.state === 'IN_REVIEW'
                return (
                  <tr key={document.id} className={outside ? 'opacity-60' : undefined}>
                    <td className="px-4 py-3"><DocumentNumber document={document} /></td>
                    <td className="num px-4 py-3">{formatLedgerDate(document.issueDate)}</td>
                    <td className="num px-4 py-3">{formatLedgerDate(document.dueDate)}</td>
                    <td className="num px-4 py-3">{document.state === 'PAID' ? (document.paidAt ? formatLedgerDate(document.paidAt) : 'data nieznana') : '—'}</td>
                    <td className="px-4 py-3"><StateBadge document={document} /></td>
                    <td className="px-4 py-3 text-right"><Amount document={document} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
