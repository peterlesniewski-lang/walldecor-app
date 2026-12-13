'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { evaluateVisibleFormQuestions, filterVisibleAnswerValues, type FormAnswerValue, type FormQuestion } from '@/lib/installations/form-visibility'
import { WallpaperForm } from './wallpaper-form'
import { issue } from './wallpaper-questions'
import Image from 'next/image'
import { photoError, photoHint, photoLimit, photoMime } from './wallpaper-images'
import { Camera, Images } from 'lucide-react'
import { ClientQuestionRenderer } from './question-renderer'
import { getPreparationContext } from '@/lib/installations/preparation-context'
import { useGuide } from './preparation-links'
import styles from './client-installation-form.module.css'

type AnswerValue = FormAnswerValue
type PendingAnswerValue = AnswerValue | null
type Question = FormQuestion
type Submission = {
  status: 'DRAFT' | 'SUBMITTED'; revisionNumber: number; draftVersion: number; submittedAt: string | null
  answers: Array<{ questionKey: string; value: AnswerValue; isUnknown: boolean }>
}
export type ClientFormProjection = {
  brand: 'WallDecor'; number: string; contact: { label: 'WallDecor'; email: string }
  contactRequested?: boolean
  rooms: Array<{ name: string; measurements?: string[]; scopes: Array<{ name: string; products: Array<{ name: string; code: string | null; manufacturer: string | null; collection: string | null }> }> }>
  form: { templateVersion: number; questions: Question[] }
  submission: Submission
  canStartCorrection: boolean
  visitFee: null | {
    grossAmount: string
    clauseText: string
    clauseVersion: number
    snapshotDigest: string
    clientAcceptedAt: string | null
  }
  /** Client-supplied READY files by question: names only, no ids or download paths. */
  files: Array<{ questionKey: string; originalFilename: string; createdAt: string }>
}
type VisitFee = NonNullable<ClientFormProjection['visitFee']>

function mapAnswers(submission: Submission): Record<string, AnswerValue> {
  return Object.fromEntries(submission.answers.map((answer) => [answer.questionKey, answer.value]))
}

function questionGroups(questions: Question[]) {
  if (questions.length <= 4) return [questions]
  const groupCount = Math.ceil(questions.length / 4)
  const baseSize = Math.floor(questions.length / groupCount)
  const extra = questions.length % groupCount
  let cursor = 0
  return Array.from({ length: groupCount }, (_, index) => {
    const group = questions.slice(cursor, cursor + baseSize + (index < extra ? 1 : 0))
    cursor += group.length
    return group
  })
}

function mutationId() {
  return globalThis.crypto?.randomUUID?.() ?? `client-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

type AutosaveAttempt = {
  revisionNumber: number
  draftVersion: number
  clientMutationId: string
  answers: Record<string, PendingAnswerValue>
}

type SubmitAttempt = Omit<AutosaveAttempt, 'answers'> & { visitFeeAccepted?: true; visitFeeSnapshotDigest?: string }

function isEmptyAnswer(value: PendingAnswerValue) {
  return value === null || (Array.isArray(value) && value.length === 0)
}

function sameAnswerValue(left: PendingAnswerValue | undefined, right: PendingAnswerValue) {
  if (left === right) return true
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => value === right[index])
}

function hasValidAnswer(question: Question, value: AnswerValue | undefined) {
  if (question.type === 'FILE' || value === undefined) return false
  if (question.type === 'MULTI') return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every((item) => question.options?.includes(item))
  if (typeof value !== 'string') return false
  if (question.type === 'YES_NO_UNKNOWN') return ['YES', 'NO', 'UNKNOWN'].includes(value)
  if (question.type === 'SINGLE') return Boolean(question.options?.includes(value))
  if (question.type === 'NUMBER' || question.type === 'DIMENSION') return /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value.trim().replace(',', '.'))
  return value.trim().length > 0
}

function feeAmountLabel(fee: VisitFee) {
  return `${fee.grossAmount.replace('.', ',')} zł brutto`
}

/**
 * The single visit-fee block. Before submission it sits directly above the
 * submit button; after submission it collapses to one confirmation line once
 * the client has accepted, and only an outstanding acceptance keeps the
 * clause and its explicit confirmation visible.
 */
function VisitFeeSection({ fee, submitted, accepted, submitting, onToggle, onConfirm }: {
  fee: VisitFee; submitted: boolean; accepted: boolean; submitting: boolean
  onToggle: (checked: boolean) => void; onConfirm: () => void
}) {
  if (submitted && fee.clientAcceptedAt) {
    return <p className={styles.feeAccepted}>Informację o opłacie potwierdzono ({feeAmountLabel(fee)}).</p>
  }
  return <section className={styles.fee} aria-labelledby="visit-fee-heading" data-testid="visit-fee-section">
    <p className={styles.feeKicker}>{submitted ? 'Do potwierdzenia przed montażem' : 'Przed wysłaniem'}</p>
    <h2 id="visit-fee-heading">Informacja o ewentualnej opłacie za podjazd</h2>
    <p className={styles.feeAmount}><strong>{feeAmountLabel(fee)}</strong></p>
    <p className={styles.feeClause}>{fee.clauseText}</p>
    {fee.clientAcceptedAt ? <p className={styles.feeAccepted}>Informację potwierdzono wraz z formularzem.</p> : <>
      <label className={styles.feeCheck}>
        <input type="checkbox" checked={accepted} onChange={(event) => onToggle(event.target.checked)} />
        <span>Akceptuję informację o opłacie w dokładnej kwocie {feeAmountLabel(fee)}.</span>
      </label>
      {submitted && <button type="button" className={styles.submit} disabled={submitting || !accepted} onClick={onConfirm}>{submitting ? 'Potwierdzanie…' : 'Potwierdź informację o opłacie'}</button>}
    </>}
  </section>
}

function JobMap({ rooms }: Pick<ClientFormProjection, 'rooms'>) {
  return <aside className={styles.map} aria-label="Mapa zlecenia">
    <h2>Mapa zlecenia</h2>
    <p className={styles.mapIntro}>Przejrzyj miejsca i zakresy, których dotyczy rozmowa przed montażem.</p>
    {rooms.length === 0 ? <p className={styles.mapIntro}>Zakres zostanie potwierdzony z opiekunem.</p> : <ul className={styles.roomList}>
      {rooms.map((room) => <li className={styles.room} key={room.name}>
        <span className={styles.roomDot} aria-hidden />
        <span><strong>{room.name}</strong>{room.scopes.map((scope) => <span className={styles.scope} key={scope.name}>{scope.name}{scope.products.length ? ` · ${scope.products.map((product) => product.name).join(', ')}` : ''}</span>)}</span>
      </li>)}
    </ul>}
  </aside>
}

export function ClientInstallationForm({ token, initialProjection }: { token: string; initialProjection: ClientFormProjection }) {
  const [projection, setProjection] = useState(initialProjection)
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(() => mapAnswers(initialProjection.submission))
  const wallpaper = projection.form.questions.some(q => q.key === 'wd_confirm')
  const [uploadingFile, setUploadingFile] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [validationAttempt, setValidationAttempt] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)
  const focusErrorRef = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [visitFeeAccepted, setVisitFeeAccepted] = useState(Boolean(initialProjection.visitFee?.clientAcceptedAt))
  const answersRef = useRef(answers)
  const pendingRef = useRef<Record<string, PendingAnswerValue>>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const submissionRef = useRef(projection.submission)
  const saveLoopRef = useRef<Promise<boolean> | null>(null)
  const autosaveAttemptRef = useRef<AutosaveAttempt | null>(null)
  const submitAttemptRef = useRef<SubmitAttempt | null>(null)
  const correctionMutationIdRef = useRef<string | null>(null)
  const visible = useMemo(() => evaluateVisibleFormQuestions(projection.form.questions, answers), [projection.form.questions, answers])
  const groups = useMemo(() => questionGroups(visible), [visible])
  const unknownSelected = Object.entries(answers).some(([key, value]) => projection.form.questions.find((question) => question.key === key)?.type === 'YES_NO_UNKNOWN' && value === 'UNKNOWN')

  useEffect(() => { answersRef.current = answers }, [answers])
  useEffect(() => { submissionRef.current = projection.submission }, [projection.submission])
  useEffect(() => {
    if (!focusErrorRef.current) return
    focusErrorRef.current = false
    const first = formRef.current?.querySelector<HTMLElement>('[data-question-error="true"]')
    first?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    first?.querySelector<HTMLElement>('input, textarea, select, button')?.focus({ preventScroll: true })
  }, [fieldErrors])
  // A 409 may refresh this screen with any different legal snapshot field.
  // In that case the customer must explicitly tick the confirmation again;
  // only a persisted acceptance can carry state between fee snapshots.
  useEffect(() => { setVisitFeeAccepted(Boolean(projection.visitFee?.clientAcceptedAt)) }, [
    projection.visitFee?.grossAmount,
    projection.visitFee?.clauseVersion,
    projection.visitFee?.snapshotDigest,
    projection.visitFee?.clientAcceptedAt,
  ])
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current) }, [])

  function mergePending(submission: Submission, questions = projection.form.questions) {
    const next = mapAnswers(submission)
    for (const [key, value] of Object.entries(pendingRef.current)) {
      if (value === null) delete next[key]
      else next[key] = value
    }
    return wallpaper ? filterVisibleAnswerValues(questions, next) : next
  }

  function adoptSubmission(submission: Submission, preservePending = false) {
    if (submission.status === 'SUBMITTED') {
      pendingRef.current = {}
      autosaveAttemptRef.current = null
      if (timerRef.current) clearTimeout(timerRef.current)
    }
    const nextAnswers = preservePending && submission.status === 'DRAFT' ? mergePending(submission) : mapAnswers(submission)
    submissionRef.current = submission
    setProjection((current) => ({ ...current, submission, canStartCorrection: submission.status === 'SUBMITTED' }))
    answersRef.current = nextAnswers
    setAnswers(nextAnswers)
  }

  async function reloadLatestProjection(): Promise<ClientFormProjection | null> {
    const response = await fetch(`/api/public/installations/${encodeURIComponent(token)}`, { cache: 'no-store' })
    if (!response.ok) return null
    const latest = await response.json() as ClientFormProjection
    if (!latest?.submission) return null
    if (latest.submission.status === 'SUBMITTED') {
      pendingRef.current = {}
      autosaveAttemptRef.current = null
      if (timerRef.current) clearTimeout(timerRef.current)
    }
    submissionRef.current = latest.submission
    answersRef.current = mergePending(latest.submission, latest.form.questions)
    setProjection(latest)
    setAnswers(answersRef.current)
    return latest
  }

  function autosaveWasApplied(submission: Submission, attempt: AutosaveAttempt) {
    if (submission.status !== 'DRAFT' || submission.revisionNumber !== attempt.revisionNumber || submission.draftVersion < attempt.draftVersion + 1) return false
    const saved = mapAnswers(submission)
    return Object.entries(attempt.answers).every(([key, value]) =>
      isEmptyAnswer(value) ? saved[key] === undefined : sameAnswerValue(saved[key], value),
    )
  }

  function acknowledgeAutosave(attempt: AutosaveAttempt) {
    for (const [key, value] of Object.entries(attempt.answers)) {
      if (sameAnswerValue(pendingRef.current[key], value)) delete pendingRef.current[key]
    }
  }

  function persist(): Promise<boolean> {
    if (saveLoopRef.current) return saveLoopRef.current
    let drained = false
    const loop = (async () => {
      while (Object.keys(pendingRef.current).length > 0 || autosaveAttemptRef.current) {
        if (!autosaveAttemptRef.current) {
          const visibleKeys = new Set(evaluateVisibleFormQuestions(
            projection.form.questions,
            answersRef.current,
          ).map((question) => question.key))
          for (const questionKey of Object.keys(pendingRef.current)) {
            if (!visibleKeys.has(questionKey)) delete pendingRef.current[questionKey]
          }
          if (Object.keys(pendingRef.current).length === 0) continue
          // Keep partial measurements editable. Retrying an invalid autosave
          // verbatim would otherwise block every subsequent correction.
          if (wallpaper && projection.form.questions.some(q => q.type === 'DIMENSION' && visibleKeys.has(q.key) && issue(q, answersRef.current[q.key]))) {
            setSaveState('error')
            return false
          }
          const submission = submissionRef.current
          if (submission.status !== 'DRAFT') return false
          autosaveAttemptRef.current = {
            revisionNumber: submission.revisionNumber,
            draftVersion: submission.draftVersion,
            clientMutationId: mutationId(),
            answers: { ...pendingRef.current },
          }
        }
        const attempt = autosaveAttemptRef.current
        setSaveState('saving'); setError('')
        try {
          const response = await fetch('/api/public/installations/' + encodeURIComponent(token) + '/autosave', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ revisionNumber: attempt.revisionNumber, draftVersion: attempt.draftVersion, clientMutationId: attempt.clientMutationId, answers: Object.entries(attempt.answers).map(([questionKey, value]) => ({ questionKey, value })) }),
          })
          if (response.status === 409) {
            const latest = await reloadLatestProjection()
            if (!latest) throw new Error('Nie udało się pobrać nowszej wersji formularza.')
            if (autosaveWasApplied(latest.submission, attempt)) acknowledgeAutosave(attempt)
            autosaveAttemptRef.current = null
            continue
          }
          if (!response.ok) throw new Error('Nie udało się zapisać odpowiedzi.')
          const next = await response.json() as Submission
          acknowledgeAutosave(attempt)
          autosaveAttemptRef.current = null
          adoptSubmission(next, true)
        } catch {
          const latest = await reloadLatestProjection().catch(() => null)
          if (latest && autosaveWasApplied(latest.submission, attempt)) {
            acknowledgeAutosave(attempt)
            autosaveAttemptRef.current = null
            continue
          }
          setSaveState('error'); setError('Nie udało się zapisać. Spróbuj ponownie — Twoje odpowiedzi pozostają na ekranie.')
          return false
        }
      }
      drained = true
      setSaveState('saved')
      return true
    })()
    saveLoopRef.current = loop
    void loop.finally(() => {
      if (saveLoopRef.current === loop) saveLoopRef.current = null
      // Continue only after a successful drain to catch a change made in the
      // tiny gap before finalization. Failures keep their pending value and
      // remain visible until the client explicitly chooses retry.
      if (drained && Object.keys(pendingRef.current).length > 0) void persist()
    })
    return loop
  }

  function queueAnswer(questionKey: string, value: PendingAnswerValue) {
    queueAnswers({ [questionKey]: value })
  }

  function queueAnswers(patch: Record<string, PendingAnswerValue>) {
    const next = { ...answersRef.current }
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete next[key]
      else next[key] = value
      pendingRef.current[key] = value
    }
    const nextVisible = evaluateVisibleFormQuestions(projection.form.questions, next)
    if (wallpaper) {
      // Deselecting a tile also discards its descendants before the debounce.
      // A quick re-selection must not revive the old answers on the server.
      const shown = new Set(nextVisible.map(q => q.key))
      for (const key of Object.keys(next)) {
        if (shown.has(key)) continue
        delete next[key]
        pendingRef.current[key] = null
      }
    }
    answersRef.current = next
    setAnswers(next)
    setFieldErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => {
      const question = nextVisible.find((item) => item.key === key)
      return question && !hasValidAnswer(question, next[key])
    })))
    submitAttemptRef.current = null
    // A local change is not saved until the queue reaches the server.  Mark it
    // immediately so a debounce window can never claim that a newer answer is
    // already persisted.
    setSaveState('saving'); setError('')
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => { void persist() }, 550)
  }

  async function submit() {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (!await persist()) return
    const submission = submissionRef.current
    const attempt = submitAttemptRef.current ?? {
      revisionNumber: submission.revisionNumber,
      draftVersion: submission.draftVersion,
      clientMutationId: mutationId(),
      ...(projection.visitFee && !projection.visitFee.clientAcceptedAt && visitFeeAccepted ? {
        visitFeeAccepted: true as const,
        visitFeeSnapshotDigest: projection.visitFee.snapshotDigest,
      } : {}),
    }
    submitAttemptRef.current = attempt
    setSubmitting(true); setError('')
    try {
      const response = await fetch('/api/public/installations/' + encodeURIComponent(token) + '/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attempt),
      })
      const data = await response.json() as Submission | { error?: string; fieldErrors?: Record<string, string> }
      if (!response.ok) {
        const message = 'error' in data && typeof data.error === 'string' ? data.error : 'Nie udało się wysłać formularza.'
        // A concrete 4xx means this exact request did not commit. Rebase on
        // the current draft and deliberately start a new logical submit only
        // when the customer clicks again. Transport failures remain below.
        if (response.status >= 400 && response.status < 500) {
          const latest = await reloadLatestProjection().catch(() => null)
          if (latest?.submission.status === 'SUBMITTED' && latest.submission.revisionNumber === attempt.revisionNumber) {
            submitAttemptRef.current = null
            setSaveState('saved')
            return
          }
          submitAttemptRef.current = null
          const currentQuestions = latest?.form.questions ?? projection.form.questions
          const currentVisible = evaluateVisibleFormQuestions(currentQuestions, answersRef.current)
          const receivedErrors = 'fieldErrors' in data ? data.fieldErrors : undefined
          focusErrorRef.current = true
          setValidationAttempt((current) => current + 1)
          setFieldErrors(Object.fromEntries(currentVisible.flatMap((question) => {
            const message = receivedErrors?.[question.key]
            return typeof message === 'string' && !hasValidAnswer(question, answersRef.current[question.key]) ? [[question.key, message]] : []
          })))
          setError(response.status === 409
            ? 'Formularz został zapisany w nowszej wersji. Odświeżyliśmy dane — sprawdź je i spróbuj ponownie.'
            : message)
          return
        }
        throw new Error(message)
      }
      submitAttemptRef.current = null
      setFieldErrors({})
      adoptSubmission(data as Submission); setSaveState('saved')
    } catch (caught) {
      const latest = await reloadLatestProjection().catch(() => null)
      if (latest?.submission.status === 'SUBMITTED' && latest.submission.revisionNumber === attempt.revisionNumber) {
        submitAttemptRef.current = null
        setSaveState('saved')
        return
      }
      setError(caught instanceof Error ? caught.message : 'Nie udało się wysłać formularza.')
    } finally { setSubmitting(false) }
  }

  async function startCorrection() {
    setSubmitting(true); setError('')
    const clientMutationId = correctionMutationIdRef.current ?? mutationId()
    correctionMutationIdRef.current = clientMutationId
    try {
      const response = await fetch('/api/public/installations/' + encodeURIComponent(token) + '/correction', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientMutationId }),
      })
      if (!response.ok) throw new Error('Nie udało się rozpocząć korekty.')
      const draft = await response.json() as Submission
      correctionMutationIdRef.current = null
      pendingRef.current = {}; setFieldErrors({}); adoptSubmission(draft); setSaveState('saved')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Nie udało się rozpocząć korekty.') } finally { setSubmitting(false) }
  }

  async function acceptVisitFee() {
    const fee = projection.visitFee
    if (!fee || fee.clientAcceptedAt || !visitFeeAccepted) return
    setSubmitting(true); setError('')
    try {
      const response = await fetch('/api/public/installations/' + encodeURIComponent(token) + '/accept-visit-fee', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accepted: true, snapshotDigest: fee.snapshotDigest }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null
        if (response.status === 409) await reloadLatestProjection()
        throw new Error(data?.error ?? 'Nie udało się potwierdzić informacji o opłacie.')
      }
      const refreshed = await response.json() as ClientFormProjection
      submissionRef.current = refreshed.submission
      setProjection(refreshed)
      setAnswers(mapAnswers(refreshed.submission))
      setVisitFeeAccepted(Boolean(refreshed.visitFee?.clientAcceptedAt))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Nie udało się potwierdzić informacji o opłacie.')
    } finally { setSubmitting(false) }
  }

  const submitted = projection.submission.status === 'SUBMITTED'
  const preparation = wallpaper ? null : getPreparationContext(projection.rooms, visible, answers)
  const guide = useGuide(preparation, projection.number, submitted)
  const requiresVisitFeeAcceptance = Boolean(projection.visitFee && !projection.visitFee.clientAcceptedAt)
  const filesByQuestion = useMemo(() => {
    const grouped = new Map<string, string[]>()
    for (const file of projection.files ?? []) grouped.set(file.questionKey, [...(grouped.get(file.questionKey) ?? []), file.originalFilename])
    return grouped
  }, [projection.files])
  const visitFeeSection = projection.visitFee && <VisitFeeSection
    fee={projection.visitFee}
    submitted={submitted}
    accepted={visitFeeAccepted}
    submitting={submitting}
    onToggle={(checked) => { setVisitFeeAccepted(checked); if (!submitted) submitAttemptRef.current = null }}
    onConfirm={() => void acceptVisitFee()}
  />
  if (wallpaper) return <WallpaperForm
    key={projection.submission.status + '-' + projection.submission.revisionNumber}
    projection={projection}
    answers={answers}
    update={queueAnswers}
    submit={() => void submit()}
    busy={submitting || uploadingFile}
    startCorrection={() => void startCorrection()}
    fee={visitFeeSection}
    needsAcceptance={requiresVisitFeeAcceptance && !visitFeeAccepted}
    fieldErrors={fieldErrors}
    validationAttempt={validationAttempt}
    error={error}
    saveState={saveState}
    retry={() => void persist()}
    requestContact={async () => {
      setError('')
      try {
        const response = await fetch('/api/public/installations/' + encodeURIComponent(token) + '/contact', { method: 'POST' })
        const result = await response.json() as { requested?: boolean; error?: string }
        if (!response.ok || !result.requested) throw new Error(result.error || 'Nie udało się przekazać prośby o kontakt.')
        return true
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Nie udało się przekazać prośby o kontakt.')
        return false
      }
    }}
    controls={question => <ClientFileControl
      token={token}
      question={question}
      error={fieldErrors[question.key]}
      errorId={'question-error-' + question.key}
      validationAttempt={validationAttempt}
      loadExistingFiles
      onUploading={setUploadingFile}
      onFileNames={names => setProjection(current => ({
        ...current,
        files: [
          ...current.files.filter(file => file.questionKey !== question.key),
          ...names.map(name => ({ questionKey: question.key, originalFilename: name, createdAt: '' })),
        ],
      }))}
      onFilesPresent={() => setFieldErrors(current => {
        if (!current[question.key]) return current
        const next = { ...current }
        delete next[question.key]
        return next
      })}
    />}
  />
  return <main className={styles.shell} hidden={guide?.open}>
    {guide?.page}
    <div className={styles.frame}>
      <p className={styles.kicker}>{projection.brand} · przygotowanie montażu</p>
      <h1 className={styles.title}>Dzień dobry.</h1>
      <p className={styles.lead}>Kilka krótkich odpowiedzi pomoże nam przygotować montaż. W razie niepewności wybierz „Nie wiem” — ustalimy to razem przed terminem.</p>
      <p className={styles.contact}>Kontakt: {projection.contact.label} · <a href={`mailto:${projection.contact.email}`}>{projection.contact.email}</a></p>
      <p className={`${styles.kicker} ${styles.mono}`} style={{ marginTop: 16 }}>{projection.number} · wersja formularza {projection.form.templateVersion}</p>
      <JobMap rooms={projection.rooms} />
      {submitted ? <section className={styles.confirmation} aria-live="polite">
        <strong>Formularz został wysłany.</strong><br />Zapisaliśmy wersję {projection.submission.revisionNumber}. Odpowiedzi wymagające ustalenia omówimy przed montażem.
        <div style={{ marginTop: 12 }}><button type="button" className={styles.secondary} onClick={() => void startCorrection()} disabled={submitting}>Zgłoś korektę</button></div>
        {guide?.links}
        {visitFeeSection}
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </section> : <form ref={formRef} className={styles.form} onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <section className={styles.section} aria-labelledby="questions-heading">
          <h2 id="questions-heading" className={styles.sectionHeading}>Krótka rozmowa o miejscu montażu</h2>
          <p className={styles.sectionHelp}>Odpowiadaj po kolei. Formularz zapisuje zmiany automatycznie.</p>
          {!preparation?.primerKeys.length && guide?.links}
          <div className={styles.questions}>{groups.map((group, index) => <div className={styles.questionGroup} key={group.map((question) => question.key).join(':')} aria-label={`Część ${index + 1} formularza`}>
            {group.map((question) => <ClientQuestionRenderer key={question.key} question={question} questions={projection.form.questions} value={answers[question.key]} mode="interactive" guidance={preparation?.primerKeys.includes(question.key) ? guide?.links : null} error={fieldErrors[question.key]} errorId={`question-error-${question.key}`} onChange={(value) => queueAnswer(question.key, value)} fileContent={question.type === 'FILE' ? <ClientFileControl token={token} question={question} error={fieldErrors[question.key]} errorId={`question-error-${question.key}`} validationAttempt={validationAttempt} onFilesPresent={() => setFieldErrors((current) => {
              if (!current[question.key]) return current
              const next = { ...current }; delete next[question.key]; return next
            })} loadExistingFiles={projection.submission.revisionNumber > 1} /> : undefined} />)}
          </div>)}</div>
        </section>
        {unknownSelected && <p className={styles.unknown}><strong>Ustalimy przed montażem.</strong> Nie musisz teraz wpisywać przybliżonego wymiaru.</p>}
        <div className={styles.statusRow} role="status" aria-live="polite">
          {saveState === 'saving' && <span className={styles.statusSaving}>Zapisywanie…</span>}
          {saveState === 'saved' && <span className={styles.statusSaved}>Wszystko zapisane</span>}
          {saveState === 'error' && <><span>Wystąpił błąd zapisu.</span><button type="button" className={styles.secondary} onClick={() => void persist()}>Spróbuj ponownie</button></>}
        </div>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {visitFeeSection}
        <button type="submit" className={styles.submit} disabled={submitting || (requiresVisitFeeAcceptance && !visitFeeAccepted)}>{submitting ? 'Wysyłanie…' : 'Wyślij formularz'}</button>
      </form>}
      {submitted && <section className={styles.section} aria-labelledby="submitted-answers-heading">
        <h2 id="submitted-answers-heading" className={styles.sectionHeading}>Wysłane odpowiedzi</h2>
        <div className={styles.questions}>{visible.map((question) => <ClientQuestionRenderer key={question.key} question={question} questions={projection.form.questions} value={answers[question.key]} mode="readonly" fileContent={question.type === 'FILE' ? <p className={styles.fileNotice}>{filesByQuestion.get(question.key)?.length ? `Przesłane pliki: ${filesByQuestion.get(question.key)!.join(', ')}` : 'Brak przesłanych plików'}</p> : undefined} />)}</div>
      </section>}
    </div>
  </main>
}

function ClientFileControl({ token, question, loadExistingFiles, error, errorId, validationAttempt, onFilesPresent, onUploading, onFileNames }: { onUploading?: (loading: boolean) => void; onFileNames?: (names: string[]) => void; token: string; question: Question; loadExistingFiles: boolean; error?: string; errorId: string; validationAttempt: number; onFilesPresent: () => void }) {
  const [files, setFiles] = useState<Array<{ id: string; originalFilename: string }>>([])
  const photosOnly = question.key === 'wd_photos'
  const full = photosOnly && files.length >= photoLimit
  const [uploading, setUploading] = useState(false)
  const [message, setMessage] = useState('')
  const [handoff, setHandoff] = useState<null | { id: string; qrSvg: string; expiresAt: string }>(null)
  const namesRef = useRef(onFileNames)
  namesRef.current = onFileNames
  const onFilesPresentRef = useRef(onFilesPresent)
  onFilesPresentRef.current = onFilesPresent

  const refreshFiles = useCallback(async () => {
    const response = await fetch(`/api/public/installations/${encodeURIComponent(token)}/files?questionKey=${encodeURIComponent(question.key)}`, { cache: 'no-store' })
    if (!response.ok) return false
    const data = await response.json() as { files?: Array<{ id: string; originalFilename: string }> }
    setFiles(data.files ?? [])
    namesRef.current?.((data.files ?? []).map(file => file.originalFilename))
    if (data.files?.length) onFilesPresentRef.current()
    return true
  }, [question.key, token])

  // A late submit may precede an upload, or another tab may have removed a
  // previously listed file. Reconcile each validation attempt with a fresh
  // server list; cached presence alone never dismisses a new FILE error.
  useEffect(() => {
    if (error) void refreshFiles().catch(() => false)
  }, [error, validationAttempt, refreshFiles])

  // A FILE control can mount with files inherited from a submitted revision
  // after the customer explicitly opens a correction. Load them without
  // requiring a new QR handoff or a duplicate upload.
  useEffect(() => { if (loadExistingFiles) void refreshFiles().catch(() => setMessage('Nie udało się pobrać listy plików.')) }, [loadExistingFiles, refreshFiles])

  useEffect(() => {
    if (!handoff) return
    let stopped = false
    const poll = () => { void refreshFiles().then((ok) => { if (!ok && !stopped) setMessage('Nie udało się odświeżyć listy plików.') }) }
    poll()
    const interval = window.setInterval(poll, 2_500)
    return () => { stopped = true; window.clearInterval(interval) }
  }, [handoff, refreshFiles]) // Polling exists only during a live desktop-to-phone handoff.

  async function upload(file: File | undefined) {
    if (!file || uploading) return
    const issue = photosOnly && photoError(file, files.length)
    if (issue) { setMessage(issue); return }
    onUploading?.(true)
    setUploading(true); setMessage('Dodajemy plik…')
    const data = new FormData()
    data.set('questionKey', question.key)
    data.set('file', file)
    try {
      const response = await fetch(`/api/public/installations/${encodeURIComponent(token)}/files`, { method: 'POST', body: data })
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(result?.error ?? 'Nie udało się dodać pliku.')
      }
      await refreshFiles()
      setMessage('Plik został dodany.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nie udało się dodać pliku.')
    } finally { setUploading(false); onUploading?.(false) }
  }

  async function createHandoff() {
    setMessage('Przygotowujemy kod dla telefonu…')
    try {
      const response = await fetch(`/api/public/installations/${encodeURIComponent(token)}/handoffs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questionKey: question.key }),
      })
      if (!response.ok) throw new Error('Nie udało się przygotować kodu dla telefonu.')
      const result = await response.json() as { handoffId: string; qrSvg: string; expiresAt: string }
      setHandoff({ id: result.handoffId, qrSvg: result.qrSvg, expiresAt: result.expiresAt })
      setMessage('')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się przygotować kodu dla telefonu.') }
  }

  async function stopHandoff() {
    const current = handoff
    if (!current) return
    setHandoff(null)
    await fetch(`/api/public/installations/${encodeURIComponent(token)}/handoffs/${encodeURIComponent(current.id)}`, { method: 'DELETE' }).catch(() => undefined)
  }

  return <article className={styles.question}>
    <strong>{question.label}{question.required && <span className={styles.required}>*</span>}</strong>
    {question.help && <p className={styles.help}>{question.help}</p>}
    {photosOnly ? <>
    <p className={styles.fileNotice}>{photoHint}</p>
    <div className={styles.uploadOptions}>
      <label>
        <Camera />Zrób zdjęcie
        <input aria-label="Zrób zdjęcie" type="file" accept={photoMime} capture="environment" disabled={uploading || full}
          onChange={event => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      </label>
      <label>
        <Images />Dodaj z galerii
        <input aria-label={`Dodaj plik: ${question.label}`} type="file" accept={photoMime} disabled={uploading || full}
          aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
          onChange={event => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      </label>
    </div>
    </> : <>
    <p className={styles.fileNotice}>Dodaj plik, jeśli go masz. Zdjęcie można też przekazać z telefonu — nie musisz robić go teraz.</p>
    <label className={styles.filePicker}>
      <span>{uploading ? 'Dodawanie pliku…' : 'Wybierz plik'}</span>
      <input aria-label={`Dodaj plik: ${question.label}`} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={uploading} onChange={(event) => void upload(event.currentTarget.files?.[0])} />
    </label>
    </>}
    <button type="button" className={styles.secondary} disabled={uploading || full || Boolean(handoff)} onClick={() => void createHandoff()}>Dodaj z telefonu</button>
    {handoff && <section className={styles.handoff} aria-label={`Kod telefonu: ${question.label}`}>
      <img className={styles.qr} alt="Kod QR do dodania pliku z telefonu" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(handoff.qrSvg)}`} />
      <div><strong>Otwórz aparat telefonu i zeskanuj kod.</strong><p>Po dodaniu pliku lista odświeży się automatycznie. Kod jest ważny do {new Date(handoff.expiresAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}.</p><button type="button" className={styles.secondary} onClick={() => void stopHandoff()}>Zakończ przekazanie</button></div>
    </section>}
    {files.length > 0 && <ul className={styles.fileList} aria-label={`Dodane pliki: ${question.label}`}>{files.map((file) => <li key={file.id}>
      {photosOnly && <Image unoptimized width={82} height={82} className={styles.thumb} alt="" referrerPolicy="no-referrer"
        src={`/api/public/installations/${encodeURIComponent(token)}/files/${encodeURIComponent(file.id)}?questionKey=wd_photos`} />}
      {file.originalFilename}
    </li>)}</ul>}
    {message && <p className={styles.fileMessage} role="status">{message}</p>}
  </article>
}
