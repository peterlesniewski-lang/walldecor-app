import Link from 'next/link'
import type { ReactNode } from 'react'
import { formatRuleValue } from '@/lib/knowledge/expr'

export const MONO = 'font-[family-name:var(--font-mono)]'

export const dateTime = (date: Date) =>
  new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Warsaw' }).format(date)
export const dateOnly = (date: Date) => new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeZone: 'Europe/Warsaw' }).format(date)

export function PageHeader({ icon, title, subtitle, children }: { icon: ReactNode; title: string; subtitle: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-900 text-white [&_svg]:h-5 [&_svg]:w-5">{icon}</div>
      <div className="min-w-0 flex-1">
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        <p className="text-sm text-gray-500">{subtitle}</p>
      </div>
      {children}
    </div>
  )
}

const TABS = [
  { key: 'articles', href: '/knowledge', label: 'Encyklopedia' },
  { key: 'rules', href: '/knowledge/rules', label: 'Zasady' },
  { key: 'suppliers', href: '/knowledge/suppliers', label: 'Dostawcy' },
  { key: 'questions', href: '/knowledge/questions', label: 'Pytania', managerOnly: true },
] as const

export function KnowledgeTabs({ active, isManager, reviewCount = 0 }: { active: (typeof TABS)[number]['key']; isManager: boolean; reviewCount?: number }) {
  return (
    <nav aria-label="Baza wiedzy" className="mb-6 flex flex-wrap gap-1 border-b border-[var(--wd-border)]">
      {TABS.filter((tab) => isManager || !('managerOnly' in tab)).map((tab) => {
        const current = tab.key === active
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={current ? 'page' : undefined}
            className={`-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors ${
              current ? 'border-gray-900 text-gray-900' : 'border-transparent text-[var(--wd-text-muted)] hover:text-gray-900'
            }`}
          >
            {tab.label}
            {tab.key === 'questions' && reviewCount > 0 && (
              <span className={`${MONO} rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-900`}>{reviewCount}</span>
            )}
          </Link>
        )
      })}
    </nav>
  )
}

/** The concrete number of a rule, set in the mono face so it reads as data, not prose. */
export function ValueChip({ rule, size = 'sm' }: { rule: { value: number | null; valueTo: number | null; unit: string | null }; size?: 'sm' | 'lg' }) {
  const text = formatRuleValue(rule)
  if (!text) return null
  return (
    <span
      className={`${MONO} inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--wd-sand)] font-medium text-gray-900 ${
        size === 'lg' ? 'px-3 py-1.5 text-xl' : 'px-2 py-0.5 text-[13px]'
      }`}
    >
      {text}
    </span>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'ok' | 'error'; children: ReactNode }) {
  const tones = {
    info: 'border-[var(--wd-border)] bg-[var(--wd-surface-2)] text-gray-700',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    ok: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    error: 'border-red-200 bg-red-50 text-red-800',
  }
  return <div className={`rounded-lg border px-3.5 py-2.5 text-sm leading-relaxed ${tones[tone]}`}>{children}</div>
}

export const cardClass = 'rounded-xl border border-[var(--wd-border)] bg-white'
export const inputClass =
  'w-full rounded-lg border border-[var(--wd-border)] bg-white px-3 py-2 text-sm text-gray-900 outline-none transition-colors placeholder:text-gray-400 focus:border-gray-900'
export const labelClass = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--wd-text-muted)]'
export const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50'
export const quietButton =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--wd-border)] bg-white px-3.5 py-2 text-sm font-semibold text-gray-800 transition-colors hover:bg-[var(--wd-surface-2)] disabled:cursor-not-allowed disabled:opacity-50'
