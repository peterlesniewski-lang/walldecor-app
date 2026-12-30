'use client'

import { useState, useRef } from 'react'
import Link from 'next/link'
import styles from './dashboard-theme.module.css'
import { InvoiceMoneyUnconverted, invoiceDocumentLabel } from './invoice-payment-money-summary'
import { BankReferenceNote, CardReferenceNote } from './bank-reference-note'
import { freshBankBalanceReference, type BankBalanceReference } from '@/lib/cash/bank-balance-reference'
import { SUPPLIER_LIABILITIES_INBOX_HREF, UNCERTAIN_PAYMENTS_INBOX_HREF, cashAfterSupplierLiabilities, type SupplierLiabilities } from '@/lib/finance/supplier-liabilities'
import {
  Landmark,
  Banknote,
  Euro,
  TrendingUp,
  Settings,
  AlertTriangle,
  ChevronDown,
  Plus,
  X,
  FileText,
  ArrowUpRight,
} from 'lucide-react'

interface CashAccount {
  id: string
  name: string
  currency: string
  type: string
  balance: number
  order: number
  managedByCashier?: boolean
  /** When the balance was typed in from the bank and what the app took off it since; bank accounts only. */
  bankReference?: BankBalanceReference | null
}

interface ReceivableEntry {
  id: string
  clientName?: string | null
  amount: number
  dueDate: Date | string
  status: string
}

interface Thresholds {
  cashThresholdVeryGood: number
  cashThresholdGood: number
  cashThresholdBad: number
}

export interface CashFlowRowProps {
  initialAccounts: CashAccount[]
  receivables: ReceivableEntry[]
  /** Unpaid supplier invoices from the KSeF inbox; replaces the hand-entered liability snapshot. */
  supplierLiabilities: SupplierLiabilities
  thresholds: Thresholds
  eurRate: number | null
  eurRateDate: string | null
  isAdmin: boolean
}

const formatPln = (value: number) => value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatInvoiceMoney = (value: number, currency = 'PLN') => `${formatPln(value)} ${currency}`

function CardLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="data-label mb-2">
      {children}
    </p>
  )
}

interface InlineBalanceInputProps {
  account: CashAccount
  onSave: (accountId: string, newBalance: number) => Promise<void>
  editable: boolean
  /** Lets an admin give the account its own name (e.g. the bank's); absent = name is read-only. */
  onRename?: (accountId: string, name: string) => Promise<void>
}

/** Account name the admin can change in place: click, type, Enter (Escape cancels). */
function AccountName({ account, onRename }: Pick<InlineBalanceInputProps, 'account' | 'onRename'>) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  if (!onRename) {
    return <span className="text-xs truncate max-w-[60%]" style={{ color: 'var(--wd-text-muted)' }}>{account.name}</span>
  }
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(account.name)}
        title="Kliknij, aby zmienić nazwę konta"
        aria-label={`Zmień nazwę konta ${account.name}`}
        className="max-w-[60%] truncate rounded-md px-1 py-0.5 text-left text-xs transition-opacity hover:opacity-70"
        style={{ color: 'var(--wd-text-muted)' }}
      >
        {account.name}
      </button>
    )
  }
  const finish = async () => {
    const name = draft.trim()
    setDraft(null)
    if (cancelled.current) { cancelled.current = false; return }
    if (name && name !== account.name) await onRename(account.id, name)
  }
  return (
    <input
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => void finish()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') { cancelled.current = true; event.currentTarget.blur() }
      }}
      maxLength={100}
      aria-label={`Nazwa konta ${account.name}`}
      className="w-[55%] rounded-lg px-2 py-1 text-xs outline-none"
      style={{ border: '2px solid var(--wd-sand)', color: 'var(--wd-dark)', background: 'var(--wd-off-white)' }}
      autoFocus
    />
  )
}

function InlineBalanceInput({ account, onSave, editable, onRename }: InlineBalanceInputProps) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(String(account.balance))
  const [editBaseBalance, setEditBaseBalance] = useState(account.balance)
  const inputRef = useRef<HTMLInputElement>(null)
  // Enter confirms the figure from the bank even when it equals the balance shown.
  const confirmRequested = useRef(false)
  const balanceChanged = editing && account.balance !== editBaseBalance

  const handleClick = () => {
    setEditing(true)
    setValue(String(account.balance))
    setEditBaseBalance(account.balance)
    setTimeout(() => inputRef.current?.select(), 0)
  }

  const handleBlur = async () => {
    if (balanceChanged || !editable) return
    setEditing(false)
    const confirmed = confirmRequested.current
    confirmRequested.current = false
    const parsed = parseFloat(value.replace(',', '.'))
    if (!isNaN(parsed) && (confirmed || parsed !== account.balance)) {
      await onSave(account.id, parsed)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      confirmRequested.current = true
      inputRef.current?.blur()
    }
    if (e.key === 'Escape') {
      setValue(String(account.balance))
      setEditing(false)
    }
  }

  return (
    <div className="flex items-center justify-between py-1.5 group">
      <AccountName account={account} onRename={onRename} />
      {!editable ? <div className="text-right"><span className="num text-xs font-semibold">{account.balance.toLocaleString('pl-PL')}</span>{account.managedByCashier && <Link href="/cashier" className="mt-1 block text-[10px] underline">Rozlicz w kasie salonu</Link>}</div> : editing ? (
        <div className="max-w-[60%] text-right">
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            className="w-28 text-right text-xs font-semibold tabular-nums rounded-lg px-2 py-1 outline-none transition-all"
            style={{
              border: '2px solid var(--wd-sand)',
              color: 'var(--wd-dark)',
              background: 'var(--wd-off-white)',
              boxShadow: '0 0 0 3px rgba(228,220,209,0.25)',
            }}
            autoFocus
          />
          {balanceChanged && <div role="alert" className={`mt-2 text-xs ${styles.warning}`}>
            Saldo zmieniło się na {account.balance.toLocaleString('pl-PL')} {account.currency}. Twój wpis nie został zapisany.
            <button type="button" className="mt-1 block w-full font-semibold underline" onClick={() => {
              setValue(String(account.balance))
              setEditBaseBalance(account.balance)
              inputRef.current?.focus()
            }}>Wczytaj aktualne saldo</button>
          </div>}
        </div>
      ) : (
        <button
          onClick={handleClick}
          className="text-xs font-semibold tabular-nums rounded-md px-2 py-0.5 transition-all duration-150 hover:opacity-70"
          style={{ color: 'var(--wd-dark)' }}
          title="Kliknij, aby edytować saldo"
        >
          {account.balance.toLocaleString('pl-PL')}
        </button>
      )}
    </div>
  )
}

/* ─── Status helpers ──────────────────────────────────────────────────────── */

type StatusKey = 'veryGood' | 'good' | 'medium' | 'bad'

const STATUS_CONFIG: Record<StatusKey, {
  label: string
  badgeClass: string
  barColor: string
}> = {
  veryGood: {
    label: 'Bardzo dobry',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    barColor: '#10b981',
  },
  good: {
    label: 'Dobry',
    badgeClass: 'bg-lime-50 text-lime-700 border-lime-200',
    barColor: '#84cc16',
  },
  medium: {
    label: 'Średni',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    barColor: '#f59e0b',
  },
  bad: {
    label: 'Wymaga uwagi',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
    barColor: '#ef4444',
  },
}

function getStatusKey(netCash: number, thresholds: Thresholds): StatusKey {
  if (netCash >= thresholds.cashThresholdVeryGood) return 'veryGood'
  if (netCash >= thresholds.cashThresholdGood) return 'good'
  if (netCash >= thresholds.cashThresholdBad) return 'medium'
  return 'bad'
}

/* ─── Shared subcomponents ───────────────────────────────────────────────── */

function AccountList({
  accounts,
  onSave,
  onRename,
  isAdmin,
  onAddAccount,
}: {
  accounts: CashAccount[]
  onSave: (id: string, balance: number) => Promise<void>
  onRename: (id: string, name: string) => Promise<void>
  isAdmin: boolean
  onAddAccount?: () => void
}) {
  return (
    <div
      className="mt-3 pt-3"
      style={{ borderTop: '1px solid var(--wd-border)' }}
      onClick={(e) => e.stopPropagation()}
    >
      {accounts.map((a) => (
        <div key={a.id}>
          <InlineBalanceInput account={a} onSave={onSave} editable={isAdmin && !a.managedByCashier} onRename={isAdmin ? onRename : undefined} />
          <BankReferenceNote account={a} />
        </div>
      ))}
      {isAdmin && onAddAccount && (
        <button
          onClick={onAddAccount}
          className="mt-2 w-full flex items-center justify-center gap-1 text-xs py-1.5 rounded-lg border border-dashed transition-all duration-150 hover:opacity-70"
          style={{
            borderColor: 'var(--wd-border)',
            color: 'var(--wd-text-muted)',
          }}
        >
          <Plus size={11} />
          Dodaj konto
        </button>
      )}
    </div>
  )
}

/* ─── Modal shared wrapper ───────────────────────────────────────────────── */

function Modal({
  onClose,
  title,
  children,
}: {
  onClose: () => void
  title: string
  children: React.ReactNode
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.50)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="rounded-2xl p-6 w-full max-w-sm relative"
        style={{
          background: 'var(--wd-white)',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>
            {title}
          </h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1 transition-opacity hover:opacity-60"
            style={{ color: 'var(--wd-text-muted)' }}
          >
            <X size={15} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function ModalLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--wd-text-muted)' }}>
      {children}
    </label>
  )
}

function ModalInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-xl px-3 py-2.5 text-sm outline-none transition-all ${props.className ?? ''}`}
      style={{
        border: '1.5px solid var(--wd-border)',
        color: 'var(--wd-dark)',
        background: 'var(--wd-off-white)',
        ...props.style,
      }}
      onFocus={(e) => {
        e.currentTarget.style.border = '1.5px solid var(--wd-sand)'
        e.currentTarget.style.boxShadow = '0 0 0 3px rgba(228,220,209,0.35)'
        props.onFocus?.(e)
      }}
      onBlur={(e) => {
        e.currentTarget.style.border = '1.5px solid var(--wd-border)'
        e.currentTarget.style.boxShadow = 'none'
        props.onBlur?.(e)
      }}
    />
  )
}

function ModalSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`w-full rounded-xl px-3 py-2.5 text-sm outline-none transition-all ${props.className ?? ''}`}
      style={{
        border: '1.5px solid var(--wd-border)',
        color: 'var(--wd-dark)',
        background: 'var(--wd-off-white)',
        ...props.style,
      }}
    />
  )
}

function ModalActions({
  onCancel,
  onConfirm,
  disabled,
  confirmLabel,
  loadingLabel,
  loading,
}: {
  onCancel: () => void
  onConfirm: () => void
  disabled: boolean
  confirmLabel: string
  loadingLabel: string
  loading: boolean
}) {
  return (
    <div className="flex gap-2 justify-end mt-5">
      <button
        onClick={onCancel}
        className="px-4 py-2 rounded-xl text-sm font-medium transition-all hover:opacity-70"
        style={{ background: 'var(--wd-surface-2)', color: 'var(--wd-dark)' }}
      >
        Anuluj
      </button>
      <button
        onClick={onConfirm}
        disabled={disabled}
        className="px-4 py-2 rounded-xl text-sm font-semibold text-white transition-all hover:opacity-90 disabled:opacity-40"
        style={{ background: 'var(--wd-dark)' }}
      >
        {loading ? loadingLabel : confirmLabel}
      </button>
    </div>
  )
}

/* ─── Main component ─────────────────────────────────────────────────────── */

export function CashFlowRow({
  initialAccounts,
  receivables,
  supplierLiabilities,
  thresholds,
  eurRate,
  eurRateDate,
  isAdmin,
}: CashFlowRowProps) {
  const [accounts, setAccounts] = useState<CashAccount[]>(initialAccounts)
  const accountsSnapshot = JSON.stringify(initialAccounts)
  const [lastAccountsSnapshot, setLastAccountsSnapshot] = useState(accountsSnapshot)
  const [openBank, setOpenBank] = useState(false)
  const [openCash, setOpenCash] = useState(false)
  const [openEur, setOpenEur] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Add account modal
  const [showAddAccountModal, setShowAddAccountModal] = useState(false)
  const [newAccountName, setNewAccountName] = useState('')
  const [newAccountType, setNewAccountType] = useState<'bank' | 'cash'>('bank')
  const [newAccountCurrency, setNewAccountCurrency] = useState<'PLN' | 'EUR'>('PLN')
  const [savingAccount, setSavingAccount] = useState(false)

  // Refresh server values independently of editors. Equal snapshots must retain
  // confirmed local saves; changed snapshots must not remount an active draft.
  if (lastAccountsSnapshot !== accountsSnapshot) {
    setLastAccountsSnapshot(accountsSnapshot)
    setAccounts(initialAccounts)
  }

  const plnAccounts = accounts.filter((a) => a.currency === 'PLN')
  const eurAccounts = accounts.filter((a) => a.currency === 'EUR')
  const bankAccounts = plnAccounts.filter((a) => a.type === 'bank')
  const cashAccounts = plnAccounts.filter((a) => a.type === 'cash')

  const bankTotal = bankAccounts.reduce((s, a) => s + a.balance, 0)
  const cashTotal = cashAccounts.reduce((s, a) => s + a.balance, 0)
  const eurTotal = eurAccounts.reduce((s, a) => s + a.balance, 0)

  const hasEurRate = eurRate !== null && Number.isFinite(eurRate) && eurRate > 0
  const missingEurRate = eurAccounts.some((account) => account.balance !== 0) && !hasEurRate
  const unsupportedCurrency = accounts.some((account) => account.currency !== 'PLN' && account.currency !== 'EUR')
  const totalPLN = accounts.length === 0 || missingEurRate || unsupportedCurrency ? null
    : Math.round((plnAccounts.reduce((s, a) => s + a.balance, 0) + eurTotal * (hasEurRate ? eurRate! : 0)) * 100) / 100
  const totalReceivables = receivables.reduce((s, r) => s + r.amount, 0)
  const netCash = cashAfterSupplierLiabilities(totalPLN, supplierLiabilities)

  const status = netCash === null ? null : STATUS_CONFIG[getStatusKey(netCash, thresholds)]
  const pct = netCash === null ? 0 : Math.min(100, Math.max(0, Math.round((netCash / thresholds.cashThresholdVeryGood) * 100)))

  const updateBalance = async (accountId: string, newBalance: number) => {
    setError(null)
    try {
      const res = await fetch(`/api/cash/accounts/${accountId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ balance: newBalance }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? 'Nie udało się zapisać salda rachunku.')
      }
      // The typed figure is the new reference point: nothing has been taken off it yet.
      setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, balance: newBalance, bankReference: freshBankBalanceReference() } : a)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać salda rachunku.')
    }
  }

  const renameAccount = async (accountId: string, name: string) => {
    setError(null)
    try {
      const res = await fetch(`/api/cash/accounts/${accountId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error ?? 'Nie udało się zmienić nazwy konta.')
      }
      setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, name } : a)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić nazwy konta.')
    }
  }

  const handleAddAccount = async () => {
    if (!newAccountName.trim()) return
    setSavingAccount(true)
    try {
      const res = await fetch('/api/cash/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newAccountName.trim(), type: newAccountType, currency: newAccountCurrency }),
      })
      if (res.ok) {
        const account = (await res.json()) as CashAccount
        setAccounts((prev) => [...prev, account])
        setShowAddAccountModal(false)
        setNewAccountName('')
        setNewAccountType('bank')
        setNewAccountCurrency('PLN')
      }
    } finally {
      setSavingAccount(false)
    }
  }

  /* ── shared card base style ── */
  const cardBase: React.CSSProperties = {
    background: 'var(--wd-white)',
    border: '1px solid var(--wd-border)',
    boxShadow: 'var(--card-shadow)',
  }

  return (
    <div className={styles.cashSnapshot}>
      {error && <p role="alert" className={`mt-3 rounded-lg border p-3 text-xs ${styles.error}`}>{error} <Link href="/cashier" className="font-semibold underline">Kasa salonu</Link></p>}
      <div
        className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_1fr]"
      >

        {/* ── Karta 1 — Stan Kasy (hero card) ─────────────────────────────── */}
        <div
          className={`rounded-2xl p-5 flex flex-col justify-between ${styles.cashHero}`}
        >
          <div>
            <p className={`data-label mb-3 ${styles.cashHeroLabel}`}>
              Saldo rachunków
            </p>
            <p
              className={`text-3xl font-black tabular-nums tracking-tight leading-none ${styles.cashHeroAmount}`}
            >
              {totalPLN === null ? '—' : totalPLN.toLocaleString('pl-PL')}
              <span className={`text-lg font-semibold ml-1.5 ${styles.cashHeroUnit}`}>
                PLN
              </span>
            </p>
            {accounts.length === 0 && <p className={`mt-3 text-xs ${styles.warning}`}>Brak aktywnych rachunków</p>}
            {missingEurRate && <p className={`mt-3 text-xs ${styles.warning}`}>Brak kursu EUR — suma PLN niedostępna</p>}
            {unsupportedCurrency && <p className={`mt-3 text-xs ${styles.warning}`}>Suma niedostępna: rachunek w walucie bez przeliczenia.</p>}

            {netCash !== null && (
              <p className={`text-xs mt-2 tabular-nums ${styles.cashHeroLabel}`} title="Saldo rachunków minus faktury do zapłaty z KSeF">
                Netto:{' '}
                <span className={styles.cashHeroAmount}>
                  {netCash.toLocaleString('pl-PL')} PLN
                </span>
              </p>
            )}

            {totalReceivables > 0 && (
              <div
                className="flex items-center gap-1.5 mt-2.5 px-2.5 py-1.5 rounded-lg w-fit"
                style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.25)' }}
              >
                <AlertTriangle size={11} className="text-red-400 shrink-0" />
                <p className="text-xs font-medium text-red-400 tabular-nums">
                  {totalReceivables.toLocaleString('pl-PL')} PLN zaległości
                </p>
              </div>
            )}
          </div>

          <Link
            href={SUPPLIER_LIABILITIES_INBOX_HREF}
            className={`mt-4 self-start flex flex-wrap items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-medium transition-all duration-200 hover:opacity-80 ${styles.cashHeroAction}`}
          >
            <FileText size={12} className="shrink-0" />
            {supplierLiabilities.count === 0
              ? 'Brak faktur do zapłaty'
              : <span>Faktury do zapłaty: <span className="tabular-nums">{supplierLiabilities.count} · {formatInvoiceMoney(supplierLiabilities.plnAmount)}</span></span>}
            <ArrowUpRight size={12} className="shrink-0" />
          </Link>
        </div>

        {/* ── Karta 2 — Konta bankowe PLN ──────────────────────────────────── */}
        <div
          className="rounded-2xl p-5 cursor-pointer select-none transition-all duration-200 hover:shadow-md"
          style={cardBase}
          onClick={() => setOpenBank((v) => !v)}
        >
          <div className="flex items-start justify-between">
            <CardLabel>Konta bankowe</CardLabel>
            <div className="flex items-center gap-1.5">
              <div
                className="rounded-lg p-1.5"
                style={{ background: 'var(--wd-surface-2)' }}
              >
                <Landmark size={13} style={{ color: 'var(--wd-text-muted)' }} />
              </div>
              <ChevronDown
                size={14}
                className="transition-transform duration-200"
                style={{
                  color: 'var(--wd-text-muted)',
                  transform: openBank ? 'rotate(180deg)' : 'rotate(0deg)',
                }}
              />
            </div>
          </div>
          <p
            className="text-2xl font-bold tabular-nums tracking-tight"
            style={{ color: 'var(--wd-dark)', fontFamily: 'var(--font-mono, monospace)' }}
          >
            {bankTotal.toLocaleString('pl-PL')}
            <span className="text-sm font-medium ml-1" style={{ color: 'var(--wd-text-muted)' }}>
              PLN
            </span>
          </p>
          {!openBank && <CardReferenceNote accounts={bankAccounts} currency="PLN" />}
          {openBank && (
            <AccountList
              accounts={bankAccounts}
              onSave={updateBalance}
              onRename={renameAccount}
              isAdmin={isAdmin}
              onAddAccount={() => {
                setNewAccountType('bank')
                setNewAccountCurrency('PLN')
                setShowAddAccountModal(true)
              }}
            />
          )}
        </div>

        {/* ── Karta 3 — Gotówka ────────────────────────────────────────────── */}
        <div
          className="rounded-2xl p-5 cursor-pointer select-none transition-all duration-200 hover:shadow-md"
          style={cardBase}
          onClick={() => setOpenCash((v) => !v)}
        >
          <div className="flex items-start justify-between">
            <CardLabel>Gotówka</CardLabel>
            <div className="flex items-center gap-1.5">
              <div
                className="rounded-lg p-1.5"
                style={{ background: 'var(--wd-surface-2)' }}
              >
                <Banknote size={13} style={{ color: 'var(--wd-text-muted)' }} />
              </div>
              <ChevronDown
                size={14}
                className="transition-transform duration-200"
                style={{
                  color: 'var(--wd-text-muted)',
                  transform: openCash ? 'rotate(180deg)' : 'rotate(0deg)',
                }}
              />
            </div>
          </div>
          <p
            className="text-2xl font-bold tabular-nums tracking-tight"
            style={{ color: 'var(--wd-dark)', fontFamily: 'var(--font-mono, monospace)' }}
          >
            {cashTotal.toLocaleString('pl-PL')}
            <span className="text-sm font-medium ml-1" style={{ color: 'var(--wd-text-muted)' }}>
              PLN
            </span>
          </p>
          {!openCash && <CardReferenceNote accounts={cashAccounts} currency="PLN" />}
          {openCash && (
            <AccountList
              accounts={cashAccounts}
              onSave={updateBalance}
              onRename={renameAccount}
              isAdmin={isAdmin}
              onAddAccount={() => {
                setNewAccountType('cash')
                setNewAccountCurrency('PLN')
                setShowAddAccountModal(true)
              }}
            />
          )}
        </div>

        {/* ── Karta 4 — EUR ────────────────────────────────────────────────── */}
        <div
          className="rounded-2xl p-5 cursor-pointer select-none transition-all duration-200 hover:shadow-md"
          style={cardBase}
          onClick={() => setOpenEur((v) => !v)}
        >
          <div className="flex items-start justify-between">
            <CardLabel>Konto EUR</CardLabel>
            <div className="flex items-center gap-1.5">
              <div
                className="rounded-lg p-1.5"
                style={{ background: 'var(--wd-surface-2)' }}
              >
                <Euro size={13} style={{ color: 'var(--wd-text-muted)' }} />
              </div>
              <ChevronDown
                size={14}
                className="transition-transform duration-200"
                style={{
                  color: 'var(--wd-text-muted)',
                  transform: openEur ? 'rotate(180deg)' : 'rotate(0deg)',
                }}
              />
            </div>
          </div>
          <p
            className="text-2xl font-bold tabular-nums tracking-tight"
            style={{ color: 'var(--wd-dark)', fontFamily: 'var(--font-mono, monospace)' }}
          >
            {eurTotal.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            <span className="text-sm font-medium ml-1" style={{ color: 'var(--wd-text-muted)' }}>
              EUR
            </span>
          </p>
          {hasEurRate && (
            <p className="text-xs mt-1.5 tabular-nums" style={{ color: 'var(--wd-text-muted)' }}>
              ≈ {(eurTotal * eurRate!).toLocaleString('pl-PL')} PLN
            </p>
          )}
          {hasEurRate && eurRateDate && (
            <p className="text-xs mt-0.5" style={{ color: 'var(--wd-text-muted)', opacity: 0.6 }}>
              kurs: {eurRate!.toFixed(4)} · {eurRateDate}
            </p>
          )}
          {!openEur && <CardReferenceNote accounts={eurAccounts} currency="EUR" />}
          {openEur && (
            <AccountList
              accounts={eurAccounts}
              onSave={updateBalance}
              onRename={renameAccount}
              isAdmin={isAdmin}
            />
          )}
        </div>

        {/* ── Karta 5 — Stan finansów ───────────────────────────────────────── */}
        <div className="rounded-2xl p-5" style={cardBase}>
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-1.5">
              <div
                className="rounded-lg p-1.5"
                style={{ background: 'var(--wd-surface-2)' }}
              >
                <TrendingUp size={13} style={{ color: 'var(--wd-text-muted)' }} />
              </div>
              <CardLabel>Środki po zobowiązaniach</CardLabel>
            </div>
            <Link
              href="/settings"
              className="rounded-lg p-1.5 transition-opacity hover:opacity-60"
              style={{ color: 'var(--wd-text-muted)', background: 'var(--wd-surface-2)' }}
              title="Ustawienia progów"
            >
              <Settings size={13} />
            </Link>
          </div>

          {/* Status badge */}
          <div className="mt-1 mb-3">
            <span
              className={`inline-flex items-center text-xs font-semibold px-2.5 py-1 rounded-full border ${status?.badgeClass ?? 'border-[var(--wd-border)] bg-[var(--wd-surface-2)] text-[var(--wd-text-muted)]'}`}
            >
              {status?.label ?? 'Niepełna wycena środków'}
            </span>
          </div>

          <p className="text-xs tabular-nums mb-3" style={{ color: 'var(--wd-text-muted)' }}>
            {netCash === null ? '—' : `${netCash.toLocaleString('pl-PL')} PLN po fakturach do zapłaty`}
          </p>

          {/* Progress bar */}
          <div
            className="h-2 rounded-full overflow-hidden"
            style={{ background: 'var(--wd-surface-2)' }}
          >
            <div
              className="h-2 rounded-full transition-all duration-500"
              style={{ width: `${pct}%`, background: status?.barColor ?? 'var(--wd-border)' }}
            />
          </div>
          <p className="text-xs mt-1.5" style={{ color: 'var(--wd-text-muted)', opacity: 0.7 }}>
            {status ? `${pct}% progu „Bardzo dobry”` : 'Uzupełnij dane, aby ocenić stan środków.'}
          </p>

          <div className="mt-3 pt-3 space-y-1" style={{ borderTop: '1px solid var(--wd-border)' }}>
            <p className="text-xs" style={{ color: 'var(--wd-text-muted)' }}>
              Zobowiązania = niezapłacone faktury dostawców ze skrzynki KSeF.
            </p>
            {supplierLiabilities.overdue.count > 0 && (
              <p className={`text-xs font-semibold tabular-nums ${styles.warning}`}>
                W tym po terminie: {supplierLiabilities.overdue.count} {invoiceDocumentLabel(supplierLiabilities.overdue.count)} · {formatInvoiceMoney(supplierLiabilities.overdue.plnAmount)}
                {supplierLiabilities.overdue.unconvertedCount > 0 && ' + kwoty w walutach bez przeliczenia'}
              </p>
            )}
            {supplierLiabilities.unconvertedCount > 0 && (
              <div>
                <InvoiceMoneyUnconverted summary={supplierLiabilities} formatMoney={formatInvoiceMoney} />
                <p className={`text-[11px] ${styles.warning}`}>Nie odjęte od środków — brak przeliczenia na PLN.</p>
              </div>
            )}
            {supplierLiabilities.uncertainCount > 0 && (
              <p className={`text-[11px] ${styles.warning}`}>
                Do wyjaśnienia: {supplierLiabilities.uncertainCount} {invoiceDocumentLabel(supplierLiabilities.uncertainCount)} z płatnością „częściowo zapłacona” albo „nieustalona”.
                Nie znamy kwoty już zapłaconej, więc odjęliśmy pełne kwoty — zobowiązania mogą być zawyżone.{' '}
                <Link href={UNCERTAIN_PAYMENTS_INBOX_HREF} className="font-semibold underline underline-offset-2">Pokaż i rozstrzygnij</Link>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ── Modal — Dodaj konto ───────────────────────────────────────────── */}
      {showAddAccountModal && (
        <Modal
          title="Dodaj konto"
          onClose={() => setShowAddAccountModal(false)}
        >
          <div className="space-y-3">
            <div>
              <ModalLabel>Nazwa konta</ModalLabel>
              <ModalInput
                type="text"
                value={newAccountName}
                onChange={(e) => setNewAccountName(e.target.value)}
                placeholder="np. Konto firmowe PKO"
                autoFocus
              />
            </div>
            <div>
              <ModalLabel>Typ</ModalLabel>
              <ModalSelect
                value={newAccountType}
                onChange={(e) => setNewAccountType(e.target.value as 'bank' | 'cash')}
              >
                <option value="bank">Bank</option>
                <option value="cash">Gotówka</option>
              </ModalSelect>
            </div>
            <div>
              <ModalLabel>Waluta</ModalLabel>
              <ModalSelect
                value={newAccountCurrency}
                onChange={(e) => setNewAccountCurrency(e.target.value as 'PLN' | 'EUR')}
              >
                <option value="PLN">PLN</option>
                <option value="EUR">EUR</option>
              </ModalSelect>
            </div>
          </div>
          <ModalActions
            onCancel={() => setShowAddAccountModal(false)}
            onConfirm={handleAddAccount}
            disabled={savingAccount || !newAccountName.trim()}
            confirmLabel="Dodaj"
            loadingLabel="Tworzę..."
            loading={savingAccount}
          />
        </Modal>
      )}
    </div>
  )
}
