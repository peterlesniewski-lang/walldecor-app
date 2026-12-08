'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveRuleAction, type RuleSaveResult } from '@/app/(dashboard)/knowledge/actions'
import { parseNumericAnswer } from '@/lib/knowledge/expr'
import { TOPICS } from '@/lib/knowledge/topics'
import { inputClass, labelClass, Notice, primaryButton, quietButton } from './ui'

export interface RuleFormValues {
  id: string | null
  topic: string
  title: string
  body: string
  value: number | null
  valueTo: number | null
  unit: string | null
  source: string | null
  visibility: string
  status: string
  articleIds: string[]
}

interface Props {
  rule: RuleFormValues
  procedures: { id: string; title: string }[]
  /** Active questions tied to this rule: how many follow the value on their own, how many need a person. */
  impact?: { follows: number; needsReview: number }
  /** Supplier data keeps its topic and its place under the supplier. */
  lockTopic?: boolean
}

const text = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))

function toNumber(raw: string): number | null | 'invalid' {
  if (!raw.trim()) return null
  const parsed = parseNumericAnswer(raw)
  return parsed === null ? 'invalid' : parsed
}

export function RuleForm({ rule, procedures, impact, lockTopic = false }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [form, setForm] = useState({
    topic: rule.topic,
    title: rule.title,
    body: rule.body,
    value: text(rule.value),
    valueTo: text(rule.valueTo),
    unit: rule.unit ?? '',
    source: rule.source ?? '',
    visibility: rule.visibility,
    status: rule.status,
    articleIds: rule.articleIds,
    minor: false,
    changeNote: '',
  })
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<Extract<RuleSaveResult, { ok: true }> | null>(null)
  const [procedureFilter, setProcedureFilter] = useState('')
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }))

  const isNew = rule.id === null
  const contentChanged =
    !isNew &&
    (form.title.trim() !== rule.title ||
      form.body.trim() !== rule.body ||
      form.value !== text(rule.value) ||
      form.valueTo !== text(rule.valueTo) ||
      form.unit.trim() !== (rule.unit ?? ''))

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setSaved(null)
    const value = toNumber(form.value)
    const valueTo = toNumber(form.valueTo)
    if (value === 'invalid' || valueTo === 'invalid') {
      setError('Wartość musi być liczbą, na przykład 500 albo 7,5.')
      return
    }
    startTransition(async () => {
      const result = await saveRuleAction({
        id: rule.id,
        topic: form.topic,
        title: form.title,
        body: form.body,
        value,
        valueTo,
        unit: form.unit.trim() || null,
        source: form.source.trim() || null,
        visibility: form.visibility,
        status: form.status,
        articleIds: form.articleIds,
        minor: form.minor,
        changeNote: form.changeNote.trim() || null,
      })
      if ('error' in result) {
        setError(result.error)
        return
      }
      if (isNew) {
        router.push(`/knowledge/rules/${result.ruleId}`)
        return
      }
      setSaved(result)
      setForm((current) => ({ ...current, minor: false, changeNote: '' }))
      router.refresh()
    })
  }

  const shownProcedures = procedures.filter(
    (procedure) => form.articleIds.includes(procedure.id) || procedure.title.toLowerCase().includes(procedureFilter.trim().toLowerCase()),
  )

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_15rem]">
        <div>
          <label className={labelClass} htmlFor="rule-title">Temat</label>
          <input id="rule-title" className={inputClass} value={form.title} onChange={(event) => set('title', event.target.value)} required minLength={3} maxLength={200} />
        </div>
        <div>
          <label className={labelClass} htmlFor="rule-topic">Dział</label>
          <select id="rule-topic" className={inputClass} value={form.topic} onChange={(event) => set('topic', event.target.value)} disabled={lockTopic}>
            <optgroup label="Obsługa klienta">
              {TOPICS.filter((topic) => topic.group === 'service').map((topic) => <option key={topic.key} value={topic.key}>{topic.label}</option>)}
            </optgroup>
            <optgroup label="Produkty">
              {TOPICS.filter((topic) => topic.group === 'product').map((topic) => <option key={topic.key} value={topic.key}>{topic.label}</option>)}
            </optgroup>
          </select>
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="rule-body">Treść zasady</label>
        <textarea id="rule-body" className={`${inputClass} min-h-32 leading-relaxed`} value={form.body} onChange={(event) => set('body', event.target.value)} maxLength={8000} />
      </div>

      <fieldset className="rounded-lg border border-dashed border-[var(--wd-border)] p-3.5">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-[var(--wd-text-muted)]">Wartość liczbowa (jeśli zasada ją ma)</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={labelClass} htmlFor="rule-value">Wartość</label>
            <input id="rule-value" inputMode="decimal" className={`${inputClass} font-[family-name:var(--font-mono)]`} value={form.value} onChange={(event) => set('value', event.target.value)} placeholder="np. 500" />
          </div>
          <div>
            <label className={labelClass} htmlFor="rule-value-to">Do (zakres)</label>
            <input id="rule-value-to" inputMode="decimal" className={`${inputClass} font-[family-name:var(--font-mono)]`} value={form.valueTo} onChange={(event) => set('valueTo', event.target.value)} placeholder="puste, gdy jedna liczba" />
          </div>
          <div>
            <label className={labelClass} htmlFor="rule-unit">Jednostka</label>
            <input id="rule-unit" className={inputClass} value={form.unit} onChange={(event) => set('unit', event.target.value)} placeholder="zł netto, dni, %" maxLength={40} />
          </div>
        </div>
        <p className="mt-2 text-xs text-[var(--wd-text-muted)]">Z tej liczby pytania liczbowe w quizach wyliczają poprawną odpowiedź.</p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={labelClass} htmlFor="rule-source">Źródło</label>
          <input id="rule-source" className={inputClass} value={form.source} onChange={(event) => set('source', event.target.value)} placeholder="skąd to wiemy" maxLength={300} />
        </div>
        <div>
          <label className={labelClass} htmlFor="rule-visibility">Kto widzi</label>
          <select id="rule-visibility" className={inputClass} value={form.visibility} onChange={(event) => set('visibility', event.target.value)}>
            <option value="public">Wszyscy pracownicy</option>
            <option value="manager">Tylko kierownik i właściciel</option>
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="rule-status">Stan</label>
          <select id="rule-status" className={inputClass} value={form.status} onChange={(event) => set('status', event.target.value)}>
            <option value="active">Obowiązuje</option>
            <option value="archived">Wycofana</option>
          </select>
        </div>
      </div>

      <details className="rounded-lg border border-[var(--wd-border)] px-3.5 py-2.5" open={isNew ? undefined : form.articleIds.length > 0 && form.articleIds.length <= 6}>
        <summary className="cursor-pointer text-sm font-semibold text-gray-800">
          Powiązane procedury <span className="font-normal text-[var(--wd-text-muted)]">({form.articleIds.length})</span>
        </summary>
        <input className={`${inputClass} mt-3`} placeholder="Szukaj procedury" value={procedureFilter} onChange={(event) => setProcedureFilter(event.target.value)} />
        <div className="mt-2 grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
          {shownProcedures.map((procedure) => (
            <label key={procedure.id} className="flex items-start gap-2 rounded px-1.5 py-1 text-sm text-gray-700 hover:bg-[var(--wd-surface-2)]">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={form.articleIds.includes(procedure.id)}
                onChange={(event) =>
                  set('articleIds', event.target.checked ? [...form.articleIds, procedure.id] : form.articleIds.filter((id) => id !== procedure.id))
                }
              />
              <span>{procedure.title}</span>
            </label>
          ))}
        </div>
      </details>

      {!isNew && contentChanged && (
        <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3.5">
          <p className="text-sm leading-relaxed text-amber-900">
            {form.minor ? (
              'Drobna poprawka: zmiana trafi do historii, pytania zostają w quizach i nikt nie dostanie powiadomienia.'
            ) : (
              <>
                Po zapisaniu:{' '}
                {impact && impact.follows + impact.needsReview > 0 ? (
                  <>
                    {impact.follows > 0 && <>pytania liczbowe ({impact.follows}) same przeliczą poprawną odpowiedź; </>}
                    {impact.needsReview > 0 && <>pytania opisowe ({impact.needsReview}) wypadną z quizów i trafią do sprawdzenia; </>}
                  </>
                ) : (
                  'żadne pytanie nie jest powiązane z tą zasadą; '
                )}
                osoby, które zaliczyły ten dział, zobaczą informację o zmianie.
              </>
            )}
          </p>
          <label className="flex items-start gap-2 text-sm text-amber-900">
            <input type="checkbox" className="mt-0.5" checked={form.minor} onChange={(event) => set('minor', event.target.checked)} />
            <span>To tylko drobna poprawka (literówka, styl). Sens zasady się nie zmienia.</span>
          </label>
          <div>
            <label className={labelClass} htmlFor="rule-note">Co się zmieniło (do historii)</label>
            <input id="rule-note" className={inputClass} value={form.changeNote} onChange={(event) => set('changeNote', event.target.value)} maxLength={300} placeholder="np. nowy cennik montażu od stycznia" />
          </div>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}
      {saved && (
        <Notice tone="ok">
          {saved.change?.contentChanged ? (
            <>
              Zapisano wersję {saved.change.version}.{' '}
              {saved.change.autoUpdatedQuestions > 0 && <>Pytania liczbowe z nową odpowiedzią: {saved.change.autoUpdatedQuestions}. </>}
              {saved.change.questionsSentToReview > 0 && (
                <>
                  Pytania do sprawdzenia: {saved.change.questionsSentToReview}
                  {saved.proposalsPlanned ? ' (propozycje nowych wersji są przygotowywane)' : ''}.{' '}
                </>
              )}
              {saved.change.noticedUsers > 0 && <>Osoby powiadomione o zmianie: {saved.change.noticedUsers}.</>}
            </>
          ) : (
            'Zapisano.'
          )}
        </Notice>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButton} disabled={pending}>
          {pending ? 'Zapisuję…' : isNew ? 'Dodaj zasadę' : 'Zapisz zmiany'}
        </button>
        {isNew && (
          <button type="button" className={quietButton} onClick={() => router.back()}>
            Anuluj
          </button>
        )}
      </div>
    </form>
  )
}
