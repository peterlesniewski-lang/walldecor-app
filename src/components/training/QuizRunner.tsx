'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, Check, X } from 'lucide-react'
import { startQuizAction, submitQuizAction, type QuizSubmitResult } from '@/app/(dashboard)/training/actions'
import { inputClass, MONO, Notice, primaryButton, quietButton } from '@/components/knowledge/ui'
import { formatNumber } from '@/lib/knowledge/expr'
import type { PublicQuestion } from '@/lib/training/quiz'

type Answers = Record<string, string | string[]>
type Outcome = Extract<QuizSubmitResult, { ok: true }>

interface Props {
  quizKey: string
  title: string
  questionCount: number
  passPercent: number
  attemptsLeft: number
  maxAttemptsPerDay: number
  lockedReason: string | null
  hasOpenAttempt: boolean
  backHref: string
}

const isAnswered = (answer: string | string[] | undefined) => (Array.isArray(answer) ? answer.length > 0 : !!answer?.trim())

export function QuizRunner({ quizKey, title, questionCount, passPercent, attemptsLeft, maxAttemptsPerDay, lockedReason, hasOpenAttempt, backHref }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState<{ id: string; questions: PublicQuestion[] } | null>(null)
  const [answers, setAnswers] = useState<Answers>({})
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  function start() {
    setError(null)
    startTransition(async () => {
      const result = await startQuizAction(quizKey)
      if ('error' in result) {
        setError(result.error)
        return
      }
      setAnswers({})
      setOutcome(null)
      setAttempt({ id: result.attemptId, questions: result.questions })
    })
  }

  function submit() {
    if (!attempt) return
    const missing = attempt.questions.filter((question) => !isAnswered(answers[question.id])).length
    if (missing > 0 && !window.confirm(`Bez odpowiedzi: ${missing}. Pytania bez odpowiedzi liczą się jako błędne. Zakończyć mimo to?`)) return
    setError(null)
    startTransition(async () => {
      const result = await submitQuizAction({ attemptId: attempt.id, answers })
      if ('error' in result) {
        setError(result.error)
        return
      }
      setOutcome(result)
      setAttempt(null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      router.refresh()
    })
  }

  if (outcome) return <QuizOutcome outcome={outcome} backHref={backHref} canRetry={!outcome.passed && attemptsLeft > 0} onRetry={start} pending={pending} />

  if (!attempt) {
    return (
      <div className="rounded-xl border border-[var(--wd-border)] bg-white p-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          {[
            ['Pytań', String(questionCount)],
            ['Próg zaliczenia', `${passPercent}%`],
            ['Podejścia na dziś', `${attemptsLeft} z ${maxAttemptsPerDay}`],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--wd-text-muted)]">{label}</dt>
              <dd className={`${MONO} mt-0.5 text-2xl font-medium text-gray-900`}>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm leading-relaxed text-gray-600">
          Pytania są losowane z zatwierdzonej puli, więc każde podejście jest inne. Po zakończeniu zobaczysz poprawne odpowiedzi z odnośnikiem do zasady.
          Rozpoczęcie zużywa jedno podejście; przerwane dziś podejście można dokończyć.
        </p>
        <div className="mt-5 space-y-3">
          {lockedReason ? (
            <Notice tone="warn">{lockedReason}</Notice>
          ) : attemptsLeft <= 0 && !hasOpenAttempt ? (
            <Notice tone="warn">Na dziś podejścia są wykorzystane. Kolejne będzie możliwe jutro.</Notice>
          ) : (
            <button type="button" className={primaryButton} onClick={start} disabled={pending}>
              {pending ? 'Losuję pytania…' : hasOpenAttempt ? 'Dokończ rozpoczęte podejście' : 'Rozpocznij podejście'}
            </button>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
      </div>
    )
  }

  const answered = attempt.questions.filter((question) => isAnswered(answers[question.id])).length
  return (
    <div>
      <div className="sticky top-0 z-10 -mx-2 mb-4 flex items-center justify-between gap-4 rounded-b-xl border-b border-[var(--wd-border)] bg-[var(--wd-off-white)]/95 px-2 py-3 backdrop-blur">
        <p className="truncate text-sm font-bold text-gray-900">{title}</p>
        <div className="flex items-center gap-3">
          <div className="hidden h-1.5 w-40 overflow-hidden rounded-full bg-[var(--wd-border)] sm:block">
            <div className="h-full rounded-full bg-gray-900 transition-all" style={{ width: `${(answered * 100) / attempt.questions.length}%` }} />
          </div>
          <span className={`${MONO} text-sm text-gray-700`}>{answered}/{attempt.questions.length}</span>
        </div>
      </div>

      <ol className="space-y-4">
        {attempt.questions.map((question, index) => (
          <li key={question.id} className="rounded-xl border border-[var(--wd-border)] bg-white p-5">
            <div className="mb-3 flex items-start gap-3">
              <span className={`${MONO} mt-0.5 text-sm text-[var(--wd-text-muted)]`}>{String(index + 1).padStart(2, '0')}</span>
              <div>
                {question.scenario && <span className="mb-1 inline-block rounded bg-[var(--wd-sand)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gray-900">Scenka</span>}
                <p className="whitespace-pre-line text-[15px] font-medium leading-relaxed text-gray-900">{question.prompt}</p>
                {question.kind === 'multi' && <p className="mt-1 text-xs text-[var(--wd-text-muted)]">Zaznacz wszystkie poprawne odpowiedzi.</p>}
              </div>
            </div>
            {question.kind === 'numeric' ? (
              <div className="ml-8 flex items-center gap-2">
                <input
                  inputMode="decimal"
                  className={`${inputClass} ${MONO} max-w-40`}
                  value={(answers[question.id] as string | undefined) ?? ''}
                  onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })}
                  placeholder="liczba"
                  aria-label={`Odpowiedź na pytanie ${index + 1}`}
                />
                {question.unit && <span className="text-sm text-gray-600">{question.unit}</span>}
              </div>
            ) : (
              <ul className="ml-8 space-y-1.5">
                {question.options.map((option) => {
                  const current = answers[question.id]
                  const selected = Array.isArray(current) ? current.includes(option.id) : current === option.id
                  return (
                    <li key={option.id}>
                      <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors ${selected ? 'border-gray-900 bg-[var(--wd-off-white)] text-gray-900' : 'border-[var(--wd-border)] text-gray-700 hover:border-gray-400'}`}>
                        <input
                          type={question.kind === 'multi' ? 'checkbox' : 'radio'}
                          name={`question-${question.id}`}
                          className="mt-0.5 accent-gray-900"
                          checked={selected}
                          onChange={() => {
                            if (question.kind === 'multi') {
                              const list = Array.isArray(current) ? current : []
                              setAnswers({ ...answers, [question.id]: selected ? list.filter((id) => id !== option.id) : [...list, option.id] })
                            } else setAnswers({ ...answers, [question.id]: option.id })
                          }}
                        />
                        <span>{option.text}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        ))}
      </ol>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className={primaryButton} onClick={submit} disabled={pending}>
          {pending ? 'Sprawdzam…' : 'Zakończ i sprawdź'}
        </button>
        {error && <span className="text-sm text-red-700">{error}</span>}
      </div>
    </div>
  )
}

function QuizOutcome({ outcome, backHref, canRetry, onRetry, pending }: { outcome: Outcome; backHref: string; canRetry: boolean; onRetry: () => void; pending: boolean }) {
  const givenText = (item: Outcome['review'][number]) => {
    if (item.kind === 'numeric') return typeof item.given === 'string' && item.given.trim() ? item.given : 'brak odpowiedzi'
    const ids = Array.isArray(item.given) ? item.given : typeof item.given === 'string' ? [item.given] : []
    return ids.length ? item.options.filter((option) => ids.includes(option.id)).map((option) => option.text).join('; ') : 'brak odpowiedzi'
  }
  const wrong = outcome.review.filter((item) => !item.isCorrect)
  return (
    <div className="space-y-6">
      <div className={`rounded-xl border p-6 ${outcome.passed ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
        <p className={`text-sm font-bold uppercase tracking-wide ${outcome.passed ? 'text-emerald-800' : 'text-amber-900'}`}>{outcome.passed ? 'Zaliczone' : 'Jeszcze nie tym razem'}</p>
        <p className={`${MONO} mt-1 text-5xl font-medium text-gray-900`}>{outcome.scorePercent}%</p>
        <p className="mt-1 text-sm text-gray-700">
          Poprawnych odpowiedzi: <span className={MONO}>{outcome.correctCount}/{outcome.total}</span> · próg <span className={MONO}>{outcome.passPercent}%</span>
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={backHref} className={outcome.passed ? primaryButton : quietButton}>Wróć do planu</Link>
          {canRetry && (
            <button type="button" className={primaryButton} onClick={onRetry} disabled={pending}>
              {pending ? 'Losuję pytania…' : 'Drugie podejście'}
            </button>
          )}
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">
          {wrong.length === 0 ? 'Wszystkie odpowiedzi poprawne' : `Do powtórki: ${wrong.length}`}
        </h2>
        <ol className="space-y-3">
          {/* Wrong answers first, each keeping its number from the attempt. */}
          {outcome.review
            .map((item, index) => ({ item, index }))
            .sort((a, b) => Number(a.item.isCorrect) - Number(b.item.isCorrect) || a.index - b.index)
            .map(({ item, index }) => (
            <li key={item.id} className={`rounded-xl border bg-white p-4 ${item.isCorrect ? 'border-[var(--wd-border)]' : 'border-red-200'}`}>
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${item.isCorrect ? 'bg-emerald-600' : 'bg-red-600'} text-white`}>
                  {item.isCorrect ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                </span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="whitespace-pre-line text-sm font-medium text-gray-900">
                    <span className={`${MONO} mr-2 text-xs text-[var(--wd-text-muted)]`}>{String(index + 1).padStart(2, '0')}</span>
                    {item.prompt}
                  </p>
                  {!item.isCorrect && <p className="text-sm text-red-700">Twoja odpowiedź: {givenText(item)}</p>}
                  <p className="text-sm text-gray-700">
                    Poprawnie:{' '}
                    <span className="font-semibold text-gray-900">
                      {item.kind === 'numeric'
                        ? `${item.expected === null ? '' : formatNumber(item.expected)}${item.unit ? ` ${item.unit}` : ''}`
                        : item.options.filter((option) => item.correct.includes(option.id)).map((option) => option.text).join('; ')}
                    </span>
                  </p>
                  {item.explanation && <p className="text-[13px] leading-relaxed text-gray-600">{item.explanation}</p>}
                  {item.source && (
                    <Link href={item.source.href} className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--wd-text-muted)] underline-offset-2 hover:text-gray-900 hover:underline">
                      {item.source.label} <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
