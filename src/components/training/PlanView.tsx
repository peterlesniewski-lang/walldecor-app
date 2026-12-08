'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Check, ChevronDown, Lock } from 'lucide-react'
import { setStepAction } from '@/app/(dashboard)/training/actions'
import { inputClass, labelClass, MONO, Notice, primaryButton, quietButton } from '@/components/knowledge/ui'
import { MENTOR_ONLY_KINDS, STEP_KIND_LABELS } from '@/lib/training/plan'

export interface PlanStepView {
  id: string
  kind: string
  title: string
  description: string | null
  links: { label: string; href: string }[]
  quizKey: string | null
  /** Final quiz and simulation: settled only in the app, never by hand. */
  appOnly: boolean
  done: boolean
  waived: boolean
  progress: { completedAt: string; outsideApp: boolean; note: string | null; recordedByName: string } | null
}

export interface PlanDayView {
  day: number
  week: number
  dateLabel: string
  /** yyyy-mm-dd of the planned date, used as the default when a mentor settles a step. */
  plannedIso: string
  locked: boolean
  missing: string[]
  done: number
  total: number
  steps: PlanStepView[]
}

export interface QuizInfo {
  key: string
  title: string
  passed: boolean
  passedOutsideApp: boolean
  bestScore: number | null
  questionCount: number
  passPercent: number
}

interface Props {
  enrollmentId: string
  days: PlanDayView[]
  quizzes: Record<string, QuizInfo>
  currentDay: number | null
  todayIso: string
  /** ADMIN or MANAGER: may settle any step, with a date and a note. */
  isMentor: boolean
  /** The person in training is looking at their own plan. */
  isOwner: boolean
}

const KIND_TONES: Record<string, string> = {
  learn: 'bg-[var(--wd-surface-2)] text-gray-700',
  practice: 'bg-sky-50 text-sky-800',
  task: 'bg-violet-50 text-violet-800',
  quiz: 'bg-gray-900 text-white',
  assessment: 'bg-amber-100 text-amber-900',
  meeting: 'bg-emerald-50 text-emerald-800',
}

export function PlanView({ enrollmentId, days, quizzes, currentDay, todayIso, isMentor, isOwner }: Props) {
  const [open, setOpen] = useState<Set<number>>(() => new Set(currentDay ? [currentDay] : []))
  const weeks = [...new Set(days.map((day) => day.week))]

  const toggle = (day: number) =>
    setOpen((current) => {
      const next = new Set(current)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      return next
    })

  return (
    <div className="space-y-8">
      {weeks.map((week) => {
        const weekDays = days.filter((day) => day.week === week)
        const done = weekDays.reduce((sum, day) => sum + day.done, 0)
        const total = weekDays.reduce((sum, day) => sum + day.total, 0)
        return (
          <section key={week}>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h3 className="text-sm font-extrabold uppercase tracking-[0.08em] text-gray-900">Tydzień {week}</h3>
              <span className={`${MONO} text-xs text-[var(--wd-text-muted)]`}>{done}/{total}</span>
            </div>
            <ol className="overflow-hidden rounded-xl border border-[var(--wd-border)] bg-white">
              {weekDays.map((day) => {
                const expanded = open.has(day.day)
                const complete = day.done === day.total
                return (
                  <li key={day.day} className="border-b border-[var(--wd-border)] last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggle(day.day)}
                      aria-expanded={expanded}
                      className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--wd-off-white)] ${day.day === currentDay ? 'bg-[var(--wd-off-white)]' : ''}`}
                    >
                      <span
                        className={`${MONO} flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                          complete ? 'bg-gray-900 text-white' : day.day === currentDay ? 'bg-[var(--wd-sand)] text-gray-900' : 'bg-[var(--wd-surface-2)] text-gray-600'
                        }`}
                      >
                        {complete ? <Check className="h-4 w-4" /> : day.day}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold text-gray-900">
                          Dzień {day.day}
                          <span className="ml-2 font-normal text-[var(--wd-text-muted)]">{day.dateLabel}</span>
                          {day.day === currentDay && <span className="ml-2 rounded bg-gray-900 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">tu jesteś</span>}
                        </span>
                        <span className="block truncate text-xs text-[var(--wd-text-muted)]">{day.steps.map((step) => step.title).join(' · ')}</span>
                      </span>
                      {day.locked && (
                        <span className="hidden items-center gap-1 text-xs text-amber-800 sm:inline-flex">
                          <Lock className="h-3.5 w-3.5" /> po {day.missing.join(', ')}
                        </span>
                      )}
                      <span className={`${MONO} text-xs text-[var(--wd-text-muted)]`}>{day.done}/{day.total}</span>
                      <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                    {expanded && (
                      <div className="border-t border-[var(--wd-border)] px-4 py-3">
                        {day.locked && (
                          <div className="mb-3">
                            <Notice tone="warn">
                              Ten dzień otworzy się po zaliczeniu: {day.missing.map((key) => quizzes[key]?.title ?? key).join(', ')}.
                              {isMentor && ' Jako opiekun możesz mimo to rozliczyć kroki, także z datą wsteczną.'}
                            </Notice>
                          </div>
                        )}
                        <ul className="divide-y divide-[var(--wd-border)]">
                          {day.steps.map((step) => (
                            <StepRow key={step.id} enrollmentId={enrollmentId} step={step} day={day} quiz={step.quizKey ? quizzes[step.quizKey] : undefined} todayIso={todayIso} isMentor={isMentor} isOwner={isOwner} />
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          </section>
        )
      })}
    </div>
  )
}

function StepRow({
  enrollmentId,
  step,
  day,
  quiz,
  todayIso,
  isMentor,
  isOwner,
}: {
  enrollmentId: string
  step: PlanStepView
  day: PlanDayView
  quiz: QuizInfo | undefined
  todayIso: string
  isMentor: boolean
  isOwner: boolean
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [settling, setSettling] = useState(false)
  const defaultDate = day.plannedIso < todayIso ? day.plannedIso : todayIso
  const [form, setForm] = useState({ date: defaultDate, outsideApp: day.plannedIso < todayIso, note: '', quizMode: 'manual_pass' as 'manual_pass' | 'waive', score: '' })

  const mentorOnly = MENTOR_ONLY_KINDS.has(step.kind)
  const settled = step.done || step.waived
  const traineeCanTick = isOwner && !isMentor && !mentorOnly && !day.locked
  const quizPassedInApp = !!quiz?.passed && !quiz.passedOutsideApp

  function send(payload: Record<string, unknown>, after?: () => void) {
    setError(null)
    startTransition(async () => {
      const result = await setStepAction({ enrollmentId, stepId: step.id, ...payload })
      if ('error' in result) {
        setError(result.error)
        return
      }
      after?.()
      router.refresh()
    })
  }

  function onCheckbox() {
    if (isMentor) {
      if (settled) {
        if (window.confirm('Cofnąć rozliczenie tego kroku?')) send({ done: false })
      } else setSettling(true)
      return
    }
    send({ done: !step.done })
  }

  function submitSettle(event: React.FormEvent) {
    event.preventDefault()
    const score = form.score.trim() ? Number(form.score) : null
    if (score !== null && (!Number.isInteger(score) || score < 0 || score > 100)) {
      setError('Wynik podaj w procentach, liczbą od 0 do 100.')
      return
    }
    send(
      {
        done: true,
        completedAt: form.date,
        outsideApp: form.outsideApp,
        note: form.note.trim() || null,
        ...(step.quizKey ? { quizMode: form.quizMode, quizScorePercent: form.quizMode === 'manual_pass' ? score : null } : {}),
      },
      () => setSettling(false),
    )
  }

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 shrink-0 accent-gray-900 disabled:opacity-40"
          checked={step.done}
          ref={(element) => {
            if (element) element.indeterminate = step.waived
          }}
          disabled={pending || (isMentor ? quizPassedInApp || (step.appOnly && !settled) : !traineeCanTick)}
          onChange={onCheckbox}
          aria-label={`${step.title}: ${step.done ? 'zrobione' : 'do zrobienia'}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${KIND_TONES[step.kind] ?? KIND_TONES.learn}`}>{STEP_KIND_LABELS[step.kind] ?? step.kind}</span>
            <p className={`text-sm font-semibold ${step.done ? 'text-gray-500 line-through decoration-gray-300' : 'text-gray-900'}`}>{step.title}</p>
          </div>
          {step.description && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-gray-600">{step.description}</p>}

          {step.links.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {step.links.map((link) => (
                <Link key={link.href + link.label} href={link.href} className="inline-flex items-center gap-1 rounded-md border border-[var(--wd-border)] px-2 py-1 text-xs font-semibold text-gray-800 hover:border-gray-900">
                  {link.label} <ArrowUpRight className="h-3 w-3" />
                </Link>
              ))}
            </div>
          )}

          {quiz && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
              {quiz.passed ? (
                <span className="font-semibold text-emerald-700">
                  Zaliczony{quiz.bestScore !== null ? ` · ${quiz.bestScore}%` : ''}{quiz.passedOutsideApp ? ' · poza aplikacją' : ''}
                </span>
              ) : step.waived ? (
                <span className="text-amber-800">Do zaliczenia w aplikacji. Nie blokuje kolejnych dni.</span>
              ) : (
                <span className="text-[var(--wd-text-muted)]">
                  {quiz.questionCount} pytań · próg {quiz.passPercent}%{quiz.bestScore !== null ? ` · najlepszy wynik ${quiz.bestScore}%` : ''}
                </span>
              )}
              {isOwner && !quiz.passed && !day.locked && (
                <Link href={`/training/quiz/${quiz.key}`} className={primaryButton}>
                  Rozwiąż quiz
                </Link>
              )}
              {(!isOwner || quiz.passed) && (
                <Link href={`/training/quiz/${quiz.key}`} className="text-xs font-semibold text-[var(--wd-text-muted)] underline-offset-2 hover:text-gray-900 hover:underline">
                  {isOwner ? 'Historia podejść' : 'Otwórz quiz'}
                </Link>
              )}
            </div>
          )}

          {step.progress && (
            <p className="mt-1.5 text-xs text-[var(--wd-text-muted)]">
              {step.waived ? 'Odnotowano' : 'Zrobione'} {step.progress.completedAt}
              {step.progress.outsideApp && <span className="ml-1.5 rounded bg-[var(--wd-sand)] px-1.5 py-0.5 font-semibold text-gray-900">poza aplikacją</span>}
              {' '}· zapisał(a) {step.progress.recordedByName}
              {step.progress.note && !(step.progress.outsideApp && step.progress.note === 'Zaliczono poza aplikacją') && <> · {step.progress.note}</>}
            </p>
          )}
          {!isMentor && isOwner && mentorOnly && !settled && !quiz && <p className="mt-1.5 text-xs text-[var(--wd-text-muted)]">Ten krok potwierdza opiekun.</p>}
          {isMentor && step.appOnly && !settled && (
            <p className="mt-1.5 text-xs text-[var(--wd-text-muted)]">
              {step.quizKey ? 'Quiz końcowy zdaje się tylko w aplikacji, bez wpisu ręcznego.' : 'Ten krok zalicza formularz symulacji niżej na stronie (7 z 8, oba punkty obowiązkowe).'}
            </p>
          )}

          {settling && (
            <form onSubmit={submitSettle} className="mt-3 space-y-3 rounded-lg border border-[var(--wd-border)] bg-[var(--wd-off-white)] p-3.5">
              {step.quizKey && (
                <fieldset className="space-y-1.5 text-sm text-gray-800">
                  <label className="flex items-start gap-2">
                    <input type="radio" name={`mode-${step.id}`} className="mt-0.5" checked={form.quizMode === 'manual_pass'} onChange={() => setForm({ ...form, quizMode: 'manual_pass' })} />
                    <span>Quiz zaliczony poza aplikacją (wpisuję zaliczenie)</span>
                  </label>
                  <label className="flex items-start gap-2">
                    <input type="radio" name={`mode-${step.id}`} className="mt-0.5" checked={form.quizMode === 'waive'} onChange={() => setForm({ ...form, quizMode: 'waive' })} />
                    <span>Quiz zostaje do zrobienia w aplikacji, ale nie blokuje kolejnych dni</span>
                  </label>
                </fieldset>
              )}
              <div className="grid gap-3 sm:grid-cols-[10rem_7rem_1fr]">
                <div>
                  <label className={labelClass}>Kiedy faktycznie</label>
                  <input type="date" className={inputClass} value={form.date} max={todayIso} onChange={(event) => setForm({ ...form, date: event.target.value })} required />
                </div>
                {step.quizKey && form.quizMode === 'manual_pass' ? (
                  <div>
                    <label className={labelClass}>Wynik %</label>
                    <input inputMode="numeric" className={`${inputClass} ${MONO}`} value={form.score} onChange={(event) => setForm({ ...form, score: event.target.value })} placeholder="np. 87" />
                  </div>
                ) : (
                  <span className="hidden sm:block" />
                )}
                <div>
                  <label className={labelClass}>Notatka</label>
                  <input className={inputClass} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder={form.outsideApp ? 'Zaliczono poza aplikacją' : 'opcjonalnie'} maxLength={500} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-800">
                <input type="checkbox" checked={form.outsideApp} onChange={(event) => setForm({ ...form, outsideApp: event.target.checked })} />
                Wykonane poza aplikacją (zanim zaczęliśmy z niej korzystać)
              </label>
              <div className="flex gap-2">
                <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : 'Zapisz'}</button>
                <button type="button" className={quietButton} onClick={() => setSettling(false)} disabled={pending}>Anuluj</button>
              </div>
            </form>
          )}
          {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </li>
  )
}
