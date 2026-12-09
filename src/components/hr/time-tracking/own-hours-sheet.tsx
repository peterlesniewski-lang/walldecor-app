'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Lock, Save, Trash2 } from 'lucide-react'
import { isLockedForOwner, type OwnHoursWindow } from '@/lib/hr/own-hours'
import { warsawWallClockToIso } from '@/lib/hr/time-tracking/batch-policy'
import { dateKeyToLocalNoon, getAdjacentMonth } from '@/lib/hr/time-tracking/month'
import type { TimeTrackingDayEntry, TimeTrackingEmployeeRow } from '@/lib/hr/time-tracking/types'
import { formatDuration } from '@/lib/hr/utils'

// "Moje godziny": a person on a contract of mandate types the hours they worked (from, to, break).
// The owner approves them; an approved day is locked here and only approved hours reach payroll.

interface OwnHoursResponse {
  month: string
  today: string
  window: OwnHoursWindow
  days: string[]
  employee: TimeTrackingEmployeeRow
  holidays: Array<{ date: string; name: string; divisionId: string | null }>
  totals: { approvedMinutes: number; pendingMinutes: number; rejectedMinutes: number }
}

interface DraftRow {
  clockIn: string
  clockOut: string
  breakMinutes: number
  error: string | null
}

interface BatchResponse {
  saved: Array<{ date: string; entryId: string }>
  failed: Array<{ date: string; error: string }>
}

const DAY_FORMATTER = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit' })
const MONTH_FORMATTER = new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' })
const WARSAW_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Warsaw',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function toWarsawTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isFinite(date.getTime()) ? WARSAW_TIME_FORMATTER.format(date) : ''
}

function initialRow(entry: TimeTrackingDayEntry | undefined): DraftRow {
  return {
    clockIn: toWarsawTime(entry?.clockIn),
    clockOut: toWarsawTime(entry?.clockOut),
    breakMinutes: entry?.breakMinutes ?? 0,
    error: null,
  }
}

function sameRow(left: DraftRow, right: DraftRow): boolean {
  return left.clockIn === right.clockIn && left.clockOut === right.clockOut && left.breakMinutes === right.breakMinutes
}

function netMinutes(row: DraftRow): number | null {
  if (!row.clockIn || !row.clockOut) return null
  const [inHour, inMinute] = row.clockIn.split(':').map(Number)
  const [outHour, outMinute] = row.clockOut.split(':').map(Number)
  const gross = outHour * 60 + outMinute - inHour * 60 - inMinute
  if (gross <= 0 || row.breakMinutes > gross) return null
  return gross - row.breakMinutes
}

type DayState =
  | { kind: 'leave'; label: string }
  | { kind: 'future' }
  | { kind: 'closed' }
  | { kind: 'approved' }
  | { kind: 'rejected' }
  | { kind: 'pending' }
  | { kind: 'empty' }

function dayState(day: string, entry: TimeTrackingDayEntry | undefined, today: string, window: OwnHoursWindow): DayState {
  if (entry?.id && isLockedForOwner(entry.status)) return { kind: 'approved' }
  if (!entry?.id && (entry?.leaveCode || entry?.leaveType)) {
    return { kind: 'leave', label: entry.leaveType ?? `Urlop ${entry.leaveCode}` }
  }
  if (day > today) return { kind: 'future' }
  if (day < window.from) return { kind: 'closed' }
  if (!entry?.id) return { kind: 'empty' }
  return entry.status === 'rejected' ? { kind: 'rejected' } : { kind: 'pending' }
}

const STATE_BADGE: Record<DayState['kind'], { label: string; className: string } | null> = {
  leave: null,
  future: null,
  closed: { label: 'Miesiąc zamknięty', className: 'bg-[var(--wd-surface-2)] text-[var(--muted-foreground)]' },
  approved: { label: 'Zatwierdzone', className: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Odrzucone — popraw', className: 'bg-red-50 text-red-700' },
  pending: { label: 'Czeka na zatwierdzenie', className: 'bg-amber-50 text-amber-800' },
  empty: null,
}

const INPUT_CLASS =
  'h-10 w-full rounded-md border border-[var(--wd-border)] bg-white px-2 text-sm text-[var(--wd-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wd-dark)] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-[var(--wd-surface-2)] disabled:text-[var(--muted-foreground)]'

export function OwnHoursSheet() {
  const [month, setMonth] = useState<string | null>(null)
  const [data, setData] = useState<OwnHoursResponse | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<Map<string, DraftRow>>(new Map())
  const [saving, setSaving] = useState(false)
  const [removingDay, setRemovingDay] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async (target: string | null) => {
    setLoading(true)
    setLoadError(null)
    try {
      const response = await fetch(`/api/hr/time-tracking/my-hours${target ? `?month=${target}` : ''}`, { cache: 'no-store' })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(payload.error ?? 'Nie udało się wczytać godzin')
      }
      const payload = await response.json() as OwnHoursResponse
      setData(payload)
      setMonth(payload.month)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Nie udało się wczytać godzin')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(null)
  }, [load])

  const busy = saving || removingDay !== null || loading
  const initialRows = useMemo(
    () => new Map((data?.days ?? []).map((day) => [day, initialRow(data?.employee.entries[day])])),
    [data]
  )

  const changeMonth = (delta: number) => {
    if (!month || busy) return
    if (drafts.size > 0 && !window.confirm('Masz niezapisane godziny. Przejść do innego miesiąca bez zapisywania?')) return
    setDrafts(new Map())
    setMessage(null)
    void load(getAdjacentMonth(month, delta))
  }

  const updateRow = (day: string, patch: Partial<Pick<DraftRow, 'clockIn' | 'clockOut' | 'breakMinutes'>>) => {
    setMessage(null)
    const initial = initialRows.get(day) ?? initialRow(undefined)
    const updated: DraftRow = { ...(drafts.get(day) ?? initial), ...patch, error: null }
    const next = new Map(drafts)
    if (sameRow(updated, initial)) next.delete(day)
    else next.set(day, updated)
    setDrafts(next)
  }

  const save = async () => {
    if (!data || busy || drafts.size === 0) return

    const withErrors = new Map(drafts)
    let invalid = false
    for (const [day, draft] of drafts) {
      if (!draft.clockIn || !draft.clockOut) {
        withErrors.set(day, { ...draft, error: 'Wpisz godzinę rozpoczęcia i zakończenia' })
        invalid = true
      } else if (netMinutes(draft) === null) {
        withErrors.set(day, { ...draft, error: 'Zakończenie musi być po rozpoczęciu, a przerwa krótsza niż czas pracy' })
        invalid = true
      }
    }
    if (invalid) {
      setDrafts(withErrors)
      return
    }

    setSaving(true)
    setMessage(null)
    try {
      const response = await fetch('/api/hr/time-tracking/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: data.employee.id,
          rows: Array.from(drafts, ([date, draft]) => ({
            entryId: data.employee.entries[date]?.id,
            date,
            clockIn: warsawWallClockToIso(date, draft.clockIn),
            clockOut: warsawWallClockToIso(date, draft.clockOut),
            breakMinutes: draft.breakMinutes,
          })),
        }),
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(payload.error ?? 'Nie udało się zapisać godzin')
      }

      const result = await response.json() as BatchResponse
      const next = new Map(drafts)
      result.saved.forEach((row) => next.delete(row.date))
      result.failed.forEach((row) => {
        const draft = next.get(row.date)
        if (draft) next.set(row.date, { ...draft, error: row.error })
      })
      setDrafts(next)
      setMessage(
        result.failed.length > 0
          ? { kind: 'error', text: `Zapisano dni: ${result.saved.length}. Nie zapisano: ${result.failed.length} — popraw zaznaczone wiersze.` }
          : { kind: 'ok', text: 'Godziny zapisane. Czekają na zatwierdzenie.' }
      )
      if (result.saved.length > 0) await load(data.month)
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Nie udało się zapisać godzin' })
    } finally {
      setSaving(false)
    }
  }

  const remove = async (day: string, entryId: string) => {
    if (!data || busy) return
    if (!window.confirm('Usunąć wpis z tego dnia?')) return
    setRemovingDay(day)
    setMessage(null)
    try {
      const response = await fetch(`/api/hr/time-tracking/${entryId}`, { method: 'DELETE' })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(payload.error ?? 'Nie udało się usunąć wpisu')
      }
      const next = new Map(drafts)
      next.delete(day)
      setDrafts(next)
      await load(data.month)
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Nie udało się usunąć wpisu' })
    } finally {
      setRemovingDay(null)
    }
  }

  if (!data) {
    return (
      <div
        className="rounded-xl px-6 py-10 text-center text-sm"
        style={{ background: '#fff', border: '1px solid var(--wd-border)', color: 'var(--wd-text-muted)' }}
      >
        {loadError ? <p role="alert" className="text-red-700">{loadError}</p> : 'Wczytuję godziny…'}
      </div>
    )
  }

  const canGoNext = data.month < data.today.slice(0, 7)

  return (
    <section data-testid="own-hours-sheet" aria-label="Moje godziny" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Poprzedni miesiąc"
            disabled={busy}
            onClick={() => changeMonth(-1)}
            className="inline-grid h-10 w-10 place-items-center rounded-md border border-[var(--wd-border)] bg-white text-[var(--wd-text-primary)] hover:bg-[var(--wd-surface-2)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <p data-testid="own-hours-month" className="min-w-[150px] px-2 text-center text-sm font-semibold capitalize text-[var(--wd-text-primary)]">
            {MONTH_FORMATTER.format(dateKeyToLocalNoon(`${data.month}-01`))}
          </p>
          <button
            type="button"
            aria-label="Następny miesiąc"
            disabled={busy || !canGoNext}
            onClick={() => changeMonth(1)}
            className="inline-grid h-10 w-10 place-items-center rounded-md border border-[var(--wd-border)] bg-white text-[var(--wd-text-primary)] hover:bg-[var(--wd-surface-2)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          disabled={busy || drafts.size === 0}
          onClick={() => void save()}
          className="flex h-11 items-center gap-1.5 rounded-md bg-[var(--wd-dark)] px-4 text-sm font-medium text-white transition-colors hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wd-dark)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
          Zapisz godziny ({drafts.size})
        </button>
      </div>

      <div
        className="grid grid-cols-2 gap-4 rounded-xl p-5 sm:grid-cols-3"
        style={{ background: '#fff', border: '1px solid var(--wd-border)', boxShadow: 'var(--card-shadow)' }}
      >
        <div>
          <p className="data-label mb-1">Zatwierdzone</p>
          <p data-testid="own-hours-approved" className="num text-xl font-light" style={{ color: '#1E1E1E' }}>
            {formatDuration(data.totals.approvedMinutes)}
          </p>
        </div>
        <div>
          <p className="data-label mb-1">Czekają na zatwierdzenie</p>
          <p data-testid="own-hours-pending" className="num text-xl font-light" style={{ color: data.totals.pendingMinutes > 0 ? '#B45309' : '#1E1E1E' }}>
            {formatDuration(data.totals.pendingMinutes)}
          </p>
        </div>
        {data.totals.rejectedMinutes > 0 && (
          <div>
            <p className="data-label mb-1">Odrzucone</p>
            <p data-testid="own-hours-rejected" className="num text-xl font-light text-red-700">
              {formatDuration(data.totals.rejectedMinutes)}
            </p>
          </div>
        )}
      </div>

      <p className="text-xs" style={{ color: 'var(--wd-text-muted)' }}>
        Wpisz godziny pracy od–do i przerwę. Do wypłaty liczą się tylko godziny zatwierdzone; zatwierdzonego dnia nie
        da się już zmienić — poprawkę zgłoś przełożonemu.
      </p>

      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-emerald-700'}`}>
          {message.text}
        </p>
      )}
      {loadError && <p role="alert" className="text-sm text-red-700">{loadError}</p>}

      <ul className="overflow-hidden rounded-xl border border-[var(--wd-border)] bg-white" style={{ boxShadow: 'var(--card-shadow)' }}>
        {data.days.map((day) => {
          const entry = data.employee.entries[day]
          const state = dayState(day, entry, data.today, data.window)
          const editable = state.kind === 'empty' || state.kind === 'pending' || state.kind === 'rejected'
          const initial = initialRows.get(day) ?? initialRow(entry)
          const draft = drafts.get(day) ?? initial
          const net = netMinutes(draft)
          const badge = drafts.has(day)
            ? { label: 'Niezapisane', className: 'bg-sky-50 text-sky-800' }
            : STATE_BADGE[state.kind]
          const weekday = dateKeyToLocalNoon(day).getDay()
          const holiday = data.holidays.find((item) => item.date === day)?.name ?? null

          return (
            <li
              key={day}
              data-testid={`own-hours-row-${day}`}
              data-state={state.kind}
              className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-[var(--wd-border)] px-4 py-3 last:border-b-0 md:grid-cols-[130px_110px_110px_100px_80px_minmax(0,1fr)_40px] ${
                day === data.today ? 'bg-[var(--wd-off-white)]' : ''
              } ${state.kind === 'future' ? 'opacity-50' : ''}`}
            >
              <div className="col-span-2 md:col-span-1">
                <span className={`block text-sm font-medium ${weekday === 0 || holiday ? 'text-red-700' : 'text-[var(--wd-text-primary)]'}`}>
                  {DAY_FORMATTER.format(dateKeyToLocalNoon(day))}
                </span>
                {holiday && <span className="block text-[10px] text-red-700">{holiday}</span>}
              </div>

              {state.kind === 'leave' ? (
                <p className="col-span-2 text-sm md:col-span-6" style={{ color: 'var(--wd-text-muted)' }}>{state.label}</p>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] uppercase text-[var(--muted-foreground)] md:sr-only">Od</span>
                    <input
                      type="time"
                      aria-label={`Od ${day}`}
                      aria-invalid={Boolean(draft.error)}
                      value={draft.clockIn}
                      disabled={!editable || busy}
                      onChange={(event) => updateRow(day, { clockIn: event.target.value })}
                      className={INPUT_CLASS}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] uppercase text-[var(--muted-foreground)] md:sr-only">Do</span>
                    <input
                      type="time"
                      aria-label={`Do ${day}`}
                      aria-invalid={Boolean(draft.error)}
                      value={draft.clockOut}
                      disabled={!editable || busy}
                      onChange={(event) => updateRow(day, { clockOut: event.target.value })}
                      className={INPUT_CLASS}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] uppercase text-[var(--muted-foreground)] md:sr-only">Przerwa (min)</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={600}
                      step={5}
                      aria-label={`Przerwa w minutach ${day}`}
                      value={draft.breakMinutes}
                      disabled={!editable || busy}
                      onChange={(event) => {
                        const value = Number(event.target.value)
                        updateRow(day, { breakMinutes: Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0 })
                      }}
                      className={`${INPUT_CLASS} num text-right`}
                    />
                  </label>
                  <p data-testid={`own-hours-net-${day}`} className="num text-right text-sm font-medium text-[var(--wd-text-primary)] md:text-right">
                    {net === null ? '—' : formatDuration(net)}
                  </p>
                  <div className="col-span-2 min-w-0 md:col-span-1">
                    {draft.error ? (
                      <p role="alert" className="text-xs leading-4 text-red-700">{draft.error}</p>
                    ) : badge ? (
                      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium ${badge.className}`}>
                        {state.kind === 'approved' && !drafts.has(day) && <Lock className="h-3 w-3" aria-hidden="true" />}
                        {badge.label}
                      </span>
                    ) : null}
                  </div>
                  <div className="col-span-2 flex justify-end md:col-span-1">
                    {entry?.id && (state.kind === 'pending' || state.kind === 'rejected') && (
                      <button
                        type="button"
                        aria-label={`Usuń wpis ${day}`}
                        title="Usuń wpis"
                        disabled={busy}
                        onClick={() => void remove(day, entry.id!)}
                        className="inline-grid h-9 w-9 place-items-center rounded text-[var(--muted-foreground)] transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wd-dark)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {removingDay === day ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
