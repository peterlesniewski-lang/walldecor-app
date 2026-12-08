'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createQuestionAction } from '@/app/(dashboard)/knowledge/actions'
import type { QuestionContent } from '@/lib/knowledge/questions'
import { TOPICS } from '@/lib/knowledge/topics'
import { QuestionEditor } from './QuestionCard'
import { inputClass, labelClass, Notice } from './ui'

const EMPTY: QuestionContent = {
  kind: 'choice',
  scenario: false,
  prompt: '',
  options: ['a', 'b', 'c', 'd'].map((id) => ({ id, text: '' })),
  correct: [],
  answerExpr: null,
  answerUnit: null,
  tolerance: 0,
  explanation: null,
}

export function NewQuestionForm({
  rule,
  article,
  rules,
  backHref,
}: {
  rule: { id: string; topic: string } | null
  article: { id: string; steps: { no: number; text: string }[] } | null
  rules: { id: string; title: string; topic: string }[]
  backHref: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [topic, setTopic] = useState(rule?.topic ?? 'zasady-ogolne')
  const [ruleId, setRuleId] = useState(rule?.id ?? '')
  const [articleId] = useState(article?.id ?? '')
  const [stepNo, setStepNo] = useState('')
  const topicRules = rules.filter((candidate) => candidate.topic === topic)

  function submit(content: QuestionContent) {
    setError(null)
    if (!ruleId && !articleId) {
      setError('Wybierz zasadę, do której odnosi się pytanie.')
      return
    }
    startTransition(async () => {
      const result = await createQuestionAction({
        topic,
        ruleId: ruleId || null,
        articleId: articleId || null,
        stepNo: articleId && stepNo ? Number(stepNo) : null,
        content,
      })
      if ('error' in result) setError(result.error)
      else router.push(backHref)
    })
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Dział</label>
          <select
            className={inputClass}
            value={topic}
            disabled={!!rule}
            onChange={(event) => {
              setTopic(event.target.value)
              if (!rule) setRuleId('')
            }}
          >
            {TOPICS.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.label}</option>)}
          </select>
        </div>
        {article ? (
          <div>
            <label className={labelClass}>Krok procedury</label>
            <select className={inputClass} value={stepNo} onChange={(event) => setStepNo(event.target.value)}>
              <option value="">Cała procedura</option>
              {article.steps.map((step) => <option key={step.no} value={step.no}>{step.no}. {step.text.slice(0, 80)}</option>)}
            </select>
          </div>
        ) : (
          <div>
            <label className={labelClass}>Zasada</label>
            <select className={inputClass} value={ruleId} disabled={!!rule} onChange={(event) => setRuleId(event.target.value)}>
              <option value="">Wybierz zasadę</option>
              {topicRules.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}
            </select>
          </div>
        )}
      </div>
      {!article && !rule && (
        <p className="text-xs text-[var(--wd-text-muted)]">Pytanie do kroku procedury dodasz ze strony tej procedury.</p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <QuestionEditor initial={EMPTY} kindLocked={false} submitLabel="Dodaj pytanie do quizów" pending={pending} onSubmit={submit} onCancel={() => router.push(backHref)} />
    </div>
  )
}
