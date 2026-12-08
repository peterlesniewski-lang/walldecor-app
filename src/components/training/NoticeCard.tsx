'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { answerNoticeAction } from '@/app/(dashboard)/training/actions'
import { inputClass, MONO, primaryButton } from '@/components/knowledge/ui'
import type { PublicQuestion } from '@/lib/training/quiz'

export interface NoticeView {
  id: string
  ruleId: string
  ruleTitle: string
  ruleBody: string
  was: string
  now: string
  changeNote: string | null
  changedAt: string
  question: PublicQuestion | null
  /** A control question exists but has not been approved yet. */
  awaitingQuestion: boolean
}

/** "A rule you have already passed has changed": the change, and one control question. */
export function NoticeCard({ notice }: { notice: NoticeView }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [answer, setAnswer] = useState<string | string[]>(notice.question?.kind === 'multi' ? [] : '')
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const question = notice.question

  function send() {
    setFeedback(null)
    startTransition(async () => {
      const result = await answerNoticeAction({ noticeId: notice.id, answer: question ? answer : null })
      if ('error' in result) {
        setFeedback({ tone: 'error', text: result.error })
        return
      }
      if (result.done) {
        setFeedback({ tone: 'ok', text: result.correct ? `Dobrze.${result.explanation ? ` ${result.explanation}` : ''}` : 'Potwierdzone.' })
        setTimeout(() => router.refresh(), result.correct ? 2500 : 600)
      } else setFeedback({ tone: 'error', text: 'To nie ta odpowiedź. Przeczytaj zasadę jeszcze raz i spróbuj ponownie.' })
    })
  }

  return (
    <article className="rounded-xl border-2 border-gray-900 bg-white">
      <div className="border-b border-[var(--wd-border)] bg-[var(--wd-sand)] px-5 py-2.5">
        <p className="text-xs font-bold uppercase tracking-[0.08em] text-gray-900">Zmieniła się zasada, którą już zaliczyłeś(-aś) · {notice.changedAt}</p>
      </div>
      <div className="space-y-3 px-5 py-4">
        <h3 className="text-lg font-bold text-gray-900">
          <Link href={`/knowledge/rules/${notice.ruleId}`} className="underline-offset-2 hover:underline">{notice.ruleTitle}</Link>
        </h3>
        {(notice.was || notice.now) && notice.was !== notice.now && (
          <p className="text-sm text-gray-700">
            Było: <span className={`${MONO} text-gray-400 line-through`}>{notice.was || 'brak'}</span> → jest:{' '}
            <span className={`${MONO} rounded bg-[var(--wd-sand)] px-1.5 py-0.5 font-medium text-gray-900`}>{notice.now || 'brak'}</span>
          </p>
        )}
        {notice.changeNote && <p className="text-sm italic text-gray-600">{notice.changeNote}</p>}
        {notice.ruleBody && <p className="whitespace-pre-line text-sm leading-relaxed text-gray-800">{notice.ruleBody}</p>}

        <div className="rounded-lg bg-[var(--wd-off-white)] p-4">
          {question ? (
            <>
              <p className="mb-1 text-xs font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">Pytanie kontrolne</p>
              <p className="mb-3 whitespace-pre-line text-sm font-medium text-gray-900">{question.prompt}</p>
              {question.kind === 'numeric' ? (
                <div className="flex items-center gap-2">
                  <input inputMode="decimal" className={`${inputClass} ${MONO} max-w-40`} value={answer as string} onChange={(event) => setAnswer(event.target.value)} placeholder="liczba" aria-label="Odpowiedź" />
                  {question.unit && <span className="text-sm text-gray-600">{question.unit}</span>}
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {question.options.map((option) => {
                    const selected = Array.isArray(answer) ? answer.includes(option.id) : answer === option.id
                    return (
                      <li key={option.id}>
                        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-gray-800">
                          <input
                            type={question.kind === 'multi' ? 'checkbox' : 'radio'}
                            name={`notice-${notice.id}`}
                            className="mt-0.5 accent-gray-900"
                            checked={selected}
                            onChange={() =>
                              setAnswer(
                                question.kind === 'multi'
                                  ? selected
                                    ? (answer as string[]).filter((id) => id !== option.id)
                                    : [...(answer as string[]), option.id]
                                  : option.id,
                              )
                            }
                          />
                          <span>{option.text}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-700">
              {notice.awaitingQuestion
                ? 'Pytanie kontrolne do tej zmiany czeka na zatwierdzenie przez właściciela. Pojawi się tutaj, gdy będzie gotowe.'
                : 'Do tej zasady nie ma pytania kontrolnego. Przeczytaj nową treść i potwierdź.'}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {!(notice.awaitingQuestion && !question) && <button type="button" className={primaryButton} onClick={send} disabled={pending || (!!question && (Array.isArray(answer) ? answer.length === 0 : !answer.trim()))}>
              {pending ? 'Sprawdzam…' : question ? 'Sprawdź odpowiedź' : 'Przeczytałem(-am)'}
            </button>}
            {feedback && <span className={`text-sm font-semibold ${feedback.tone === 'ok' ? 'text-emerald-700' : 'text-red-700'}`}>{feedback.text}</span>}
          </div>
        </div>
      </div>
    </article>
  )
}
