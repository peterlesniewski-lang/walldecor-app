'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Plus, Sparkles, Trash2 } from 'lucide-react'
import {
  approveQuestionAction,
  bulkApproveImportedAction,
  rejectProposalAction,
  requestProposalAction,
  retireQuestionAction,
} from '@/app/(dashboard)/knowledge/actions'
import { parseNumericAnswer } from '@/lib/knowledge/expr'
import type { QuestionContent } from '@/lib/knowledge/questions'
import { inputClass, labelClass, MONO, Notice, primaryButton, quietButton } from './ui'

const KIND_LABELS: Record<string, string> = { choice: 'Jedna odpowiedź', multi: 'Kilka odpowiedzi', numeric: 'Liczba' }
const REASONS: Record<string, string> = {
  import: 'Z importu: czeka na pierwsze zatwierdzenie',
  rule_changed: 'Zasada się zmieniła',
  step_changed: 'Krok procedury się zmienił',
}
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

export interface QuestionCardData {
  id: string
  topicLabel: string
  status: string
  reviewReason: string | null
  content: QuestionContent
  target: { label: string; href: string } | null
  /** Numeric questions: the answer computed from the rule as it is now. */
  currentAnswer: string | null
  approved: string | null
  proposal: {
    id: string
    status: string
    changeSummary: string
    content: QuestionContent | null
    answer: string | null
    aiError: string | null
  } | null
}

export function QuestionPreview({ content, answer }: { content: QuestionContent; answer?: string | null }) {
  return (
    <div className="space-y-2">
      <p className="whitespace-pre-line text-[15px] font-medium leading-relaxed text-gray-900">{content.prompt}</p>
      {content.kind === 'numeric' ? (
        <p className="text-sm text-gray-700">
          Wzór odpowiedzi: <code className={`${MONO} rounded bg-[var(--wd-surface-2)] px-1.5 py-0.5 text-[13px]`}>{content.answerExpr}</code>
          {answer && (
            <>
              {' '}· dziś poprawnie: <span className={`${MONO} rounded bg-[var(--wd-sand)] px-1.5 py-0.5 text-[13px] font-medium text-gray-900`}>{answer}</span>
            </>
          )}
          {content.tolerance > 0 && <> · tolerancja ±{String(content.tolerance).replace('.', ',')}</>}
        </p>
      ) : (
        <ul className="space-y-1">
          {content.options.map((option) => {
            const correct = content.correct.includes(option.id)
            return (
              <li key={option.id} className={`flex items-start gap-2 rounded-md px-2 py-1 text-sm ${correct ? 'bg-emerald-50 text-emerald-900' : 'text-gray-600'}`}>
                <span className={`${MONO} mt-px w-4 shrink-0 text-xs uppercase`}>{option.id}</span>
                <span className="flex-1">{option.text}</span>
                {correct && <Check className="mt-0.5 h-4 w-4 shrink-0" aria-label="poprawna" />}
              </li>
            )
          })}
        </ul>
      )}
      {content.explanation && <p className="text-[13px] leading-relaxed text-[var(--wd-text-muted)]">Wyjaśnienie po odpowiedzi: {content.explanation}</p>}
    </div>
  )
}

export function QuestionEditor({
  initial,
  kindLocked,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  initial: QuestionContent
  kindLocked: boolean
  submitLabel: string
  pending: boolean
  onSubmit: (content: QuestionContent) => void
  onCancel?: () => void
}) {
  const [content, setContent] = useState<QuestionContent>(initial)
  const [tolerance, setTolerance] = useState(String(initial.tolerance ?? 0).replace('.', ','))
  const [error, setError] = useState<string | null>(null)
  const numeric = content.kind === 'numeric'

  function changeKind(kind: QuestionContent['kind']) {
    setContent((current) => ({
      ...current,
      kind,
      options: kind === 'numeric' ? [] : current.options.length >= 2 ? current.options : LETTERS.slice(0, 4).map((id) => ({ id, text: '' })),
      correct: kind === 'choice' ? current.correct.slice(0, 1) : kind === 'numeric' ? [] : current.correct,
    }))
  }

  function toggleCorrect(id: string) {
    setContent((current) => ({
      ...current,
      correct: current.kind === 'choice' ? [id] : current.correct.includes(id) ? current.correct.filter((item) => item !== id) : [...current.correct, id],
    }))
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const parsedTolerance = tolerance.trim() ? parseNumericAnswer(tolerance) : 0
    if (parsedTolerance === null || parsedTolerance < 0) {
      setError('Tolerancja musi być liczbą nieujemną.')
      return
    }
    if (!numeric && content.options.some((option) => !option.text.trim())) {
      setError('Uzupełnij treść każdej odpowiedzi albo usuń pustą.')
      return
    }
    onSubmit({ ...content, tolerance: numeric ? parsedTolerance : 0 })
  }

  return (
    <form onSubmit={submit} className="space-y-3.5">
      {!kindLocked && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Rodzaj pytania</label>
            <select className={inputClass} value={content.kind} onChange={(event) => changeKind(event.target.value as QuestionContent['kind'])}>
              <option value="choice">Jedna poprawna odpowiedź</option>
              <option value="multi">Kilka poprawnych odpowiedzi</option>
              <option value="numeric">Odpowiedź liczbowa (liczona z zasady)</option>
            </select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm text-gray-700">
            <input type="checkbox" checked={content.scenario} onChange={(event) => setContent({ ...content, scenario: event.target.checked })} />
            Scenka z klientem
          </label>
        </div>
      )}
      <div>
        <label className={labelClass}>Treść pytania</label>
        <textarea className={`${inputClass} min-h-24 leading-relaxed`} value={content.prompt} onChange={(event) => setContent({ ...content, prompt: event.target.value })} required minLength={8} maxLength={2000} />
      </div>

      {numeric ? (
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem_8rem]">
          <div>
            <label className={labelClass}>Wzór odpowiedzi</label>
            <input className={`${inputClass} ${MONO}`} value={content.answerExpr ?? ''} onChange={(event) => setContent({ ...content, answerExpr: event.target.value })} placeholder="np. value * 2" required />
          </div>
          <div>
            <label className={labelClass}>Jednostka</label>
            <input className={inputClass} value={content.answerUnit ?? ''} onChange={(event) => setContent({ ...content, answerUnit: event.target.value })} placeholder="zł, dni" />
          </div>
          <div>
            <label className={labelClass}>Tolerancja ±</label>
            <input inputMode="decimal" className={`${inputClass} ${MONO}`} value={tolerance} onChange={(event) => setTolerance(event.target.value)} />
          </div>
          <p className="text-xs leading-relaxed text-[var(--wd-text-muted)] sm:col-span-3">
            <code className={MONO}>value</code> to wartość powiązanej zasady, <code className={MONO}>valueTo</code> to górna granica zakresu. Dozwolone: + − * / nawiasy oraz ceil, floor, round, min, max.
            Dzięki temu poprawna odpowiedź zmienia się razem z zasadą.
          </p>
        </div>
      ) : (
        <div>
          <label className={labelClass}>Odpowiedzi ({content.kind === 'choice' ? 'zaznacz jedną poprawną' : 'zaznacz wszystkie poprawne'})</label>
          <ul className="space-y-1.5">
            {content.options.map((option, index) => (
              <li key={option.id} className="flex items-center gap-2">
                <input
                  type={content.kind === 'choice' ? 'radio' : 'checkbox'}
                  name="correct-option"
                  checked={content.correct.includes(option.id)}
                  onChange={() => toggleCorrect(option.id)}
                  aria-label={`Odpowiedź ${option.id} jest poprawna`}
                />
                <span className={`${MONO} w-4 text-xs uppercase text-[var(--wd-text-muted)]`}>{option.id}</span>
                <input
                  className={inputClass}
                  value={option.text}
                  onChange={(event) => setContent({ ...content, options: content.options.map((item, at) => (at === index ? { ...item, text: event.target.value } : item)) })}
                  maxLength={600}
                />
                {content.options.length > 2 && (
                  <button
                    type="button"
                    className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-700"
                    aria-label={`Usuń odpowiedź ${option.id}`}
                    onClick={() =>
                      setContent({ ...content, options: content.options.filter((item) => item.id !== option.id), correct: content.correct.filter((id) => id !== option.id) })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {content.options.length < LETTERS.length && (
            <button
              type="button"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--wd-text-muted)] hover:text-gray-900"
              onClick={() => {
                const id = LETTERS.find((letter) => !content.options.some((option) => option.id === letter)) ?? `o${content.options.length + 1}`
                setContent({ ...content, options: [...content.options, { id, text: '' }] })
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Dodaj odpowiedź
            </button>
          )}
        </div>
      )}

      <div>
        <label className={labelClass}>Wyjaśnienie pokazywane po odpowiedzi</label>
        <textarea className={`${inputClass} min-h-16 leading-relaxed`} value={content.explanation ?? ''} onChange={(event) => setContent({ ...content, explanation: event.target.value })} maxLength={2000} />
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : submitLabel}</button>
        {onCancel && <button type="button" className={quietButton} onClick={onCancel} disabled={pending}>Anuluj</button>}
      </div>
    </form>
  )
}

export function QuestionCard({ data, canDecide, proposalsOn }: { data: QuestionCardData; canDecide: boolean; proposalsOn: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<QuestionContent | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const inReview = data.status === 'review'
  const proposal = data.proposal

  function run(name: string, action: () => Promise<{ ok: true } | { error: string }>, after?: () => void) {
    setError(null)
    setBusy(name)
    startTransition(async () => {
      const result = await action()
      setBusy(null)
      if ('error' in result) {
        setError(result.error)
        return
      }
      after?.()
      router.refresh()
    })
  }

  return (
    <li className="rounded-xl border border-[var(--wd-border)] bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--wd-border)] px-4 py-2.5 text-xs text-[var(--wd-text-muted)]">
        <span className="font-semibold text-gray-900">{data.topicLabel}</span>
        <span>{KIND_LABELS[data.content.kind]}{data.content.scenario ? ' · scenka' : ''}</span>
        {data.target && (
          <Link href={data.target.href} className="underline-offset-2 hover:text-gray-900 hover:underline">
            {data.target.label}
          </Link>
        )}
        <span className="ml-auto">
          {inReview ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">{REASONS[data.reviewReason ?? ''] ?? 'Do sprawdzenia'}</span>
          ) : data.status === 'retired' ? (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-600">Wycofane</span>
          ) : (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">W quizach{data.approved ? ` · zatwierdził(a) ${data.approved}` : ''}</span>
          )}
        </span>
      </div>

      <div className="space-y-4 px-4 py-4">
        {editing ? (
          <QuestionEditor
            initial={editing}
            kindLocked
            submitLabel="Zatwierdź tę wersję"
            pending={pending}
            onCancel={() => setEditing(null)}
            onSubmit={(content) => run('edit', () => approveQuestionAction({ questionId: data.id, content }), () => setEditing(null))}
          />
        ) : (
          <>
            {inReview && data.reviewReason !== 'import' && (
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">Obecna wersja (wyłączona z quizów)</p>
            )}
            <QuestionPreview content={data.content} answer={data.currentAnswer} />

            {inReview && proposal?.status === 'ready' && proposal.content && (
              <div className="rounded-lg border border-dashed border-gray-900/30 bg-[var(--wd-off-white)] p-3.5">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-900">
                  <Sparkles className="h-3.5 w-3.5" /> Propozycja nowej wersji (Claude)
                </p>
                {proposal.changeSummary && <p className="mb-3 text-sm italic text-gray-600">{proposal.changeSummary}</p>}
                <QuestionPreview content={proposal.content} answer={proposal.answer} />
              </div>
            )}
            {inReview && proposal?.status === 'pending' && (
              <p className="text-sm text-[var(--wd-text-muted)]">
                {proposalsOn ? 'Propozycja nowej wersji jest przygotowywana. Odśwież stronę za chwilę.' : 'Bez propozycji: na serwerze nie ma klucza ANTHROPIC_API_KEY. Popraw pytanie ręcznie.'}
              </p>
            )}
            {inReview && proposal?.status === 'failed' && <p className="text-sm text-red-700">{proposal.aiError ?? 'Nie udało się przygotować propozycji.'}</p>}
          </>
        )}

        {error && <Notice tone="error">{error}</Notice>}

        {canDecide && !editing && data.status !== 'retired' && (
          <div className="flex flex-wrap gap-2 border-t border-[var(--wd-border)] pt-3">
            {inReview && proposal?.status === 'ready' && proposal.content && (
              <button
                type="button"
                className={primaryButton}
                disabled={pending}
                onClick={() => run('proposal', () => approveQuestionAction({ questionId: data.id, proposalId: proposal.id, content: proposal.content! }))}
              >
                {busy === 'proposal' ? 'Zatwierdzam…' : 'Zatwierdź propozycję'}
              </button>
            )}
            {inReview && (
              <button type="button" className={proposal?.status === 'ready' ? quietButton : primaryButton} disabled={pending} onClick={() => run('asis', () => approveQuestionAction({ questionId: data.id }))}>
                {busy === 'asis' ? 'Zatwierdzam…' : data.reviewReason === 'import' ? 'Zatwierdź' : 'Zatwierdź obecną wersję'}
              </button>
            )}
            <button
              type="button"
              className={quietButton}
              disabled={pending}
              onClick={() => setEditing(inReview && proposal?.status === 'ready' && proposal.content ? proposal.content : data.content)}
            >
              {inReview ? 'Popraw i zatwierdź' : 'Edytuj'}
            </button>
            {inReview && proposal?.status === 'ready' && (
              <button type="button" className={quietButton} disabled={pending} onClick={() => run('reject', () => rejectProposalAction(proposal.id))}>
                Odrzuć propozycję
              </button>
            )}
            {inReview && proposalsOn && proposal?.status !== 'ready' && (
              <button type="button" className={quietButton} disabled={pending} onClick={() => run('ask', () => requestProposalAction(data.id))}>
                <Sparkles className="h-4 w-4" /> {busy === 'ask' ? 'Przygotowuję…' : 'Przygotuj propozycję'}
              </button>
            )}
            <button
              type="button"
              className="ml-auto text-sm font-semibold text-[var(--wd-text-muted)] hover:text-red-700 disabled:opacity-50"
              disabled={pending}
              onClick={() => {
                if (window.confirm('Wycofać to pytanie? Nie będzie już losowane w quizach.')) run('retire', () => retireQuestionAction(data.id))
              }}
            >
              Wycofaj pytanie
            </button>
          </div>
        )}
      </div>
    </li>
  )
}

export function BulkApproveButton({ questionIds, scope }: { questionIds: string[]; scope: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  if (questionIds.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={quietButton}
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Zatwierdzić ${questionIds.length} pytań z importu (${scope}) w obecnym brzmieniu? Od razu wejdą do quizów.`)) return
          setMessage(null)
          startTransition(async () => {
            const result = await bulkApproveImportedAction({ questionIds })
            if ('error' in result) setMessage({ tone: 'error', text: result.error })
            else {
              setMessage({ tone: 'ok', text: `Zatwierdzono: ${result.approved}.${result.skipped ? ` Pominięto: ${result.skipped}.` : ''}` })
              router.refresh()
            }
          })
        }}
      >
        {pending ? 'Zatwierdzam…' : `Zatwierdź wszystkie z importu: ${questionIds.length}`}
      </button>
      {message && <span className={`text-sm ${message.tone === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</span>}
    </div>
  )
}
