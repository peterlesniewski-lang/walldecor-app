'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2 } from 'lucide-react'
import {
  addAssessmentAction,
  backfillDaysAction,
  deleteAssessmentAction,
  enrollAction,
  setGoalAction,
  setReadinessAction,
} from '@/app/(dashboard)/training/actions'
import { inputClass, labelClass, MONO, Notice, primaryButton, quietButton } from '@/components/knowledge/ui'
import { ASSESSMENT_TARGETS, scoreSimulation, SIMULATION_CHECKLIST, SIMULATION_PASS_SCORE } from '@/lib/training/plan'

type Result = { ok: true } | { error: string }

function useAction() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  function run<T extends Result>(action: () => Promise<T | { error: string }>, after?: (result: T) => void) {
    setError(null)
    startTransition(async () => {
      const result = await action()
      if ('error' in result) {
        setError(result.error)
        return
      }
      after?.(result as T)
      router.refresh()
    })
  }
  return { pending, error, setError, run }
}

// ─── Enrolling ───────────────────────────────────────────────────────────────

export function EnrollForm({ people, todayIso }: { people: { id: string; name: string }[]; todayIso: string }) {
  const router = useRouter()
  const { pending, error, run } = useAction()
  const [form, setForm] = useState({ userId: '', startDate: todayIso, salon: 'PUL' })
  if (people.length === 0) return <p className="text-sm text-[var(--wd-text-muted)]">Wszystkie aktywne konta pracowników są już zapisane.</p>
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        run(() => enrollAction(form), (result: { ok: true; enrollmentId: string }) => router.push(`/training/${result.enrollmentId}`))
      }}
    >
      <div className="min-w-52 flex-1">
        <label className={labelClass}>Osoba</label>
        <select className={inputClass} value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value })} required>
          <option value="">Wybierz konto</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </div>
      <div>
        <label className={labelClass}>Pierwszy dzień szkolenia</label>
        <input type="date" className={inputClass} value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} required />
      </div>
      <div>
        <label className={labelClass}>Salon</label>
        <select className={inputClass} value={form.salon} onChange={(event) => setForm({ ...form, salon: event.target.value })}>
          <option value="PUL">Puławska</option>
          <option value="JAG">Jagiellońska</option>
        </select>
      </div>
      <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : 'Zapisz na szkolenie'}</button>
      {error && <div className="w-full"><Notice tone="error">{error}</Notice></div>}
    </form>
  )
}

// ─── Backfill ────────────────────────────────────────────────────────────────

export function BackfillForm({ enrollmentId, lastDay, suggestedTo }: { enrollmentId: string; lastDay: number; suggestedTo: number }) {
  const { pending, error, run } = useAction()
  const [form, setForm] = useState({ fromDay: '1', toDay: String(Math.max(1, Math.min(lastDay, suggestedTo))), quizMode: 'waive' as 'waive' | 'manual_pass', note: '' })
  const [marked, setMarked] = useState<{ marked: number; leftForApp: number } | null>(null)
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        setMarked(null)
        run(
          () => backfillDaysAction({ enrollmentId, fromDay: Number(form.fromDay), toDay: Number(form.toDay), quizMode: form.quizMode, note: form.note.trim() || null }),
          (result: { ok: true; marked: number; leftForApp: number }) => setMarked({ marked: result.marked, leftForApp: result.leftForApp }),
        )
      }}
    >
      <p className="text-sm leading-relaxed text-gray-600">
        Dla osoby, która zaczęła szkolenie przed uruchomieniem aplikacji. Kroki z wybranych dni zostaną oznaczone jako zrobione poza aplikacją, z datą wynikającą z planu.
        Kroków już rozliczonych nie ruszam. Symulację rozmowy wpisuje się formularzem (z datą, kiedy się odbyła), a quiz końcowy zdaje się w aplikacji. Pojedynczy krok z inną datą rozliczysz w planie, klikając jego pole.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className={labelClass}>Od dnia</label>
          <input type="number" min={1} max={lastDay} className={`${inputClass} ${MONO} w-24`} value={form.fromDay} onChange={(event) => setForm({ ...form, fromDay: event.target.value })} required />
        </div>
        <div>
          <label className={labelClass}>Do dnia</label>
          <input type="number" min={1} max={lastDay} className={`${inputClass} ${MONO} w-24`} value={form.toDay} onChange={(event) => setForm({ ...form, toDay: event.target.value })} required />
        </div>
        <div className="min-w-56 flex-1">
          <label className={labelClass}>Notatka (opcjonalnie)</label>
          <input className={inputClass} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="Zaliczono poza aplikacją" maxLength={500} />
        </div>
      </div>
      <fieldset className="space-y-1.5 text-sm text-gray-800">
        <legend className={labelClass}>Quizy z tych dni</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="backfill-quiz" className="mt-0.5" checked={form.quizMode === 'waive'} onChange={() => setForm({ ...form, quizMode: 'waive' })} />
          <span>Zostają do zrobienia w aplikacji, ale nie blokują kolejnych dni</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="backfill-quiz" className="mt-0.5" checked={form.quizMode === 'manual_pass'} onChange={() => setForm({ ...form, quizMode: 'manual_pass' })} />
          <span>Zostały zaliczone poza aplikacją (wpisuję zaliczenie bez wyniku)</span>
        </label>
      </fieldset>
      {error && <Notice tone="error">{error}</Notice>}
      {marked !== null && (
        <Notice tone="ok">
          Oznaczono kroków: {marked.marked}.
          {marked.leftForApp > 0 && ' Symulacja i quiz końcowy zostają do rozliczenia w aplikacji.'}
        </Notice>
      )}
      <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : 'Oznacz dni jako zrobione'}</button>
    </form>
  )
}

// ─── Assessments of email replies and offers ─────────────────────────────────

export interface AssessmentView {
  id: string
  kind: string
  title: string
  week: number | null
  performedAt: string
  result: string
  score: number | null
  maxScore: number | null
  comment: string | null
  assessorName: string
  checklist: { label: string; required: boolean; checked: boolean }[]
}

const RESULT_LABELS: Record<string, { label: string; tone: string }> = {
  ok: { label: 'Bez poprawek', tone: 'bg-emerald-50 text-emerald-800' },
  needs_fix: { label: 'Do poprawy', tone: 'bg-amber-100 text-amber-900' },
  pass: { label: 'Zaliczona', tone: 'bg-emerald-50 text-emerald-800' },
  fail: { label: 'Niezaliczona', tone: 'bg-red-50 text-red-800' },
}

export function AssessmentList({ kind, items, enrollmentId, todayIso, canEdit }: { kind: 'email_reply' | 'offer'; items: AssessmentView[]; enrollmentId: string; todayIso: string; canEdit: boolean }) {
  const { pending, error, run } = useAction()
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ title: '', week: '3', performedAt: todayIso, result: 'ok', comment: '' })
  const target = ASSESSMENT_TARGETS[kind]
  const okCount = items.filter((item) => item.result === 'ok').length
  const noun = kind === 'email_reply' ? 'Odpowiedzi na maile' : 'Oferty'

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h4 className="text-sm font-bold text-gray-900">{noun}</h4>
        <p className={`${MONO} text-xs text-[var(--wd-text-muted)]`}>
          ocenione {items.length}/{target} · bez poprawek {okCount}
        </p>
      </div>
      <div className="mb-3 flex gap-1" aria-hidden>
        {Array.from({ length: target }).map((_, index) => {
          const item = items[items.length - 1 - index]
          return <span key={index} className={`h-1.5 flex-1 rounded-full ${!item ? 'bg-[var(--wd-border)]' : item.result === 'ok' ? 'bg-emerald-600' : 'bg-amber-400'}`} />
        })}
      </div>
      {items.length > 0 && (
        <ul className="mb-3 divide-y divide-[var(--wd-border)] rounded-lg border border-[var(--wd-border)]">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-3 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-gray-900">
                  {item.title}
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold ${RESULT_LABELS[item.result]?.tone ?? ''}`}>{RESULT_LABELS[item.result]?.label ?? item.result}</span>
                </p>
                {item.comment && <p className="mt-0.5 whitespace-pre-line text-gray-600">{item.comment}</p>}
                <p className="mt-0.5 text-xs text-[var(--wd-text-muted)]">
                  {item.performedAt}{item.week ? ` · tydzień ${item.week}` : ''} · {item.assessorName}
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-700"
                  aria-label="Usuń ocenę"
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm('Usunąć tę ocenę?')) run(() => deleteAssessmentAction(item.id))
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit &&
        (adding ? (
          <form
            className="space-y-3 rounded-lg border border-[var(--wd-border)] bg-[var(--wd-off-white)] p-3.5"
            onSubmit={(event) => {
              event.preventDefault()
              run(
                () => addAssessmentAction({ enrollmentId, kind, title: form.title, week: Number(form.week), performedAt: form.performedAt, result: form.result, comment: form.comment.trim() || null }),
                () => {
                  setAdding(false)
                  setForm({ ...form, title: '', comment: '' })
                },
              )
            }}
          >
            <div className="grid grid-cols-[6rem_1fr] gap-3">
              <div className="col-span-2">
                <label className={labelClass}>Czego dotyczy (bez danych klienta)</label>
                <input className={inputClass} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={kind === 'email_reply' ? 'np. pytanie o dostępność tapety' : 'np. oferta: sztukateria do salonu'} required minLength={2} maxLength={200} />
              </div>
              <div>
                <label className={labelClass}>Tydzień</label>
                <select className={inputClass} value={form.week} onChange={(event) => setForm({ ...form, week: event.target.value })}>
                  {[3, 4, 5, 6].map((week) => <option key={week} value={week}>{week}</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass}>Data</label>
                <input type="date" className={inputClass} value={form.performedAt} max={todayIso} onChange={(event) => setForm({ ...form, performedAt: event.target.value })} required />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-sm text-gray-800">
              <label className="flex items-center gap-2"><input type="radio" checked={form.result === 'ok'} onChange={() => setForm({ ...form, result: 'ok' })} /> Bez poprawek</label>
              <label className="flex items-center gap-2"><input type="radio" checked={form.result === 'needs_fix'} onChange={() => setForm({ ...form, result: 'needs_fix' })} /> Do poprawy</label>
            </div>
            <div>
              <label className={labelClass}>Uwagi dla pracownika</label>
              <textarea className={`${inputClass} min-h-16`} value={form.comment} onChange={(event) => setForm({ ...form, comment: event.target.value })} maxLength={2000} />
            </div>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex gap-2">
              <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : 'Zapisz ocenę'}</button>
              <button type="button" className={quietButton} onClick={() => setAdding(false)}>Anuluj</button>
            </div>
          </form>
        ) : (
          <button type="button" className={quietButton} onClick={() => setAdding(true)}>
            Dodaj ocenę
          </button>
        ))}
    </div>
  )
}

// ─── Simulation ──────────────────────────────────────────────────────────────

export function SimulationForm({ enrollmentId, todayIso, attempts, canEdit }: { enrollmentId: string; todayIso: string; attempts: AssessmentView[]; canEdit: boolean }) {
  const { pending, error, run } = useAction()
  const [open, setOpen] = useState(false)
  const [checked, setChecked] = useState<string[]>([])
  const [form, setForm] = useState({ title: 'Symulacja rozmowy z klientem', performedAt: todayIso, comment: '' })
  const scored = scoreSimulation(checked)

  return (
    <div className="space-y-3">
      {attempts.length === 0 && !open && <p className="text-sm text-[var(--wd-text-muted)]">Symulacja nie była jeszcze oceniana.</p>}
      {attempts.map((attempt) => (
        <div key={attempt.id} className="rounded-lg border border-[var(--wd-border)] px-3.5 py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-semibold text-gray-900">
              {attempt.title}
              <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold ${RESULT_LABELS[attempt.result]?.tone ?? ''}`}>{RESULT_LABELS[attempt.result]?.label}</span>
            </p>
            <p className={`${MONO} text-sm font-medium text-gray-900`}>{attempt.score}/{attempt.maxScore}</p>
          </div>
          <ul className="mt-2 grid gap-x-4 gap-y-0.5 text-[13px] sm:grid-cols-2">
            {attempt.checklist.map((item) => (
              <li key={item.label} className={item.checked ? 'text-gray-700' : item.required ? 'font-semibold text-red-700' : 'text-gray-400'}>
                {item.checked ? '✓' : '✗'} {item.label}{item.required ? ' (obowiązkowy)' : ''}
              </li>
            ))}
          </ul>
          {attempt.comment && <p className="mt-2 whitespace-pre-line text-sm text-gray-600">{attempt.comment}</p>}
          <p className="mt-1.5 flex items-center justify-between text-xs text-[var(--wd-text-muted)]">
            <span>{attempt.performedAt} · {attempt.assessorName}</span>
            {canEdit && (
              <button type="button" className="font-semibold hover:text-red-700" disabled={pending} onClick={() => { if (window.confirm('Usunąć tę ocenę symulacji?')) run(() => deleteAssessmentAction(attempt.id)) }}>
                Usuń
              </button>
            )}
          </p>
        </div>
      ))}

      {canEdit &&
        (open ? (
          <form
            className="space-y-3 rounded-lg border border-[var(--wd-border)] bg-[var(--wd-off-white)] p-3.5"
            onSubmit={(event) => {
              event.preventDefault()
              run(
                () => addAssessmentAction({ enrollmentId, kind: 'simulation', title: form.title, performedAt: form.performedAt, checkedKeys: checked, comment: form.comment.trim() || null }),
                () => {
                  setOpen(false)
                  setChecked([])
                },
              )
            }}
          >
            <ul className="space-y-1.5">
              {SIMULATION_CHECKLIST.map((item, index) => (
                <li key={item.key}>
                  <label className="flex items-start gap-2.5 text-sm text-gray-800">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-gray-900"
                      checked={checked.includes(item.key)}
                      onChange={(event) => setChecked(event.target.checked ? [...checked, item.key] : checked.filter((key) => key !== item.key))}
                    />
                    <span>
                      <span className={`${MONO} mr-1.5 text-xs text-[var(--wd-text-muted)]`}>{index + 1}</span>
                      {item.label}
                      {item.required && <span className="ml-1.5 rounded bg-gray-900 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">obowiązkowy</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className={`rounded-lg px-3 py-2 text-sm font-semibold ${scored.passed ? 'bg-emerald-50 text-emerald-800' : 'bg-white text-gray-700'}`}>
              <span className={MONO}>{scored.score}/{scored.maxScore}</span> ·{' '}
              {scored.passed
                ? 'zaliczona'
                : scored.missingRequired.length > 0
                  ? 'bez punktu obowiązkowego symulacja nie jest zaliczona'
                  : `do zaliczenia potrzeba ${SIMULATION_PASS_SCORE} punktów`}
            </div>
            <div className="grid gap-3">
              <div>
                <label className={labelClass}>Scenariusz</label>
                <input className={inputClass} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required minLength={2} maxLength={200} />
              </div>
              <div>
                <label className={labelClass}>Data</label>
                <input type="date" className={inputClass} value={form.performedAt} max={todayIso} onChange={(event) => setForm({ ...form, performedAt: event.target.value })} required />
              </div>
            </div>
            <div>
              <label className={labelClass}>Uwagi</label>
              <textarea className={`${inputClass} min-h-16`} value={form.comment} onChange={(event) => setForm({ ...form, comment: event.target.value })} maxLength={2000} />
            </div>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex gap-2">
              <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : 'Zapisz ocenę symulacji'}</button>
              <button type="button" className={quietButton} onClick={() => setOpen(false)}>Anuluj</button>
            </div>
          </form>
        ) : (
          <button type="button" className={quietButton} onClick={() => setOpen(true)}>
            {attempts.length > 0 ? 'Oceń kolejną symulację' : 'Oceń symulację'}
          </button>
        ))}
    </div>
  )
}

// ─── Goals and readiness ─────────────────────────────────────────────────────

export interface GoalView {
  id: string
  milestoneDay: number
  title: string
  status: string
  note: string | null
  decided: string | null
}

export function GoalList({ goals, canEdit }: { goals: GoalView[]; canEdit: boolean }) {
  const { pending, error, run } = useAction()
  const milestones = [...new Set(goals.map((goal) => goal.milestoneDay))]
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {milestones.map((milestone) => (
        <div key={milestone} className="rounded-lg border border-[var(--wd-border)] p-3.5">
          <p className="mb-2 text-sm font-bold text-gray-900">
            Po <span className={MONO}>{milestone}</span> dniach
          </p>
          <ul className="space-y-2.5">
            {goals.filter((goal) => goal.milestoneDay === milestone).map((goal) => (
              <li key={goal.id} className="text-sm">
                <p className={goal.status === 'met' ? 'text-gray-500' : 'text-gray-800'}>
                  {goal.status === 'met' && <span className="mr-1 font-bold text-emerald-700">✓</span>}
                  {goal.status === 'not_met' && <span className="mr-1 font-bold text-red-700">✗</span>}
                  {goal.title}
                </p>
                {goal.decided && <p className="text-xs text-[var(--wd-text-muted)]">{goal.decided}</p>}
                {canEdit && (
                  <div className="mt-1 flex gap-1">
                    {([['met', 'Osiągnięty'], ['not_met', 'Nieosiągnięty'], ['open', 'Otwarty']] as const).map(([status, label]) => (
                      <button
                        key={status}
                        type="button"
                        disabled={pending || goal.status === status}
                        onClick={() => run(() => setGoalAction({ goalId: goal.id, status }))}
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          goal.status === status ? 'bg-gray-900 text-white' : 'bg-[var(--wd-surface-2)] text-gray-600 hover:bg-[var(--wd-sand)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
    </div>
  )
}

export function ReadinessButton({ enrollmentId, ready }: { enrollmentId: string; ready: boolean }) {
  const { pending, error, run } = useAction()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={ready ? quietButton : primaryButton}
        disabled={pending}
        onClick={() => {
          const question = ready ? 'Cofnąć status gotowości?' : 'Nadać status „gotowość do samodzielnej obsługi klienta”?'
          if (window.confirm(question)) run(() => setReadinessAction({ enrollmentId, ready: !ready }))
        }}
      >
        {ready ? 'Cofnij status gotowości' : 'Nadaj status gotowości'}
      </button>
      {error && <span className="text-sm text-red-700">{error}</span>}
    </div>
  )
}
