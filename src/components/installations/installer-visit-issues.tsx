'use client'

import { useId, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import type { VisitIssue } from '@/lib/installations/installer-visit-issues'
import type { InstallationVisitValue } from './installation-visits-panel'
import { formatWarsawDateTime } from '@/lib/installations/visit-time'
import css from './installer-work.module.css'

type Visit = Pick<InstallationVisitValue, 'id' | 'startsAt' | 'revision' | 'status'>

function IssueAction({ orderId, visit, issue }: { orderId: string; visit: Visit; issue?: VisitIssue }) {
  const router = useRouter()
  const modal = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pending, transition] = useTransition()
  const [revision, setRevision] = useState(visit.revision)
  const title = issue ? 'Wyjaśnij problem' : 'Zgłoś problem'
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (saving || pending || message.trim().length < 3) return
    setSaving(true)
    setError('')
    try {
      const result = await fetch(`/api/installations/${orderId}/visits/${visit.id}/issues`, {
        method: issue ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: message.trim(), expectedRevision: revision, issueId: issue?.id }),
      })
      const data = await result.json().catch(() => null)
      if (!result.ok || !data?.id) {
        setError(data?.error ?? 'Nie udało się zapisać zgłoszenia. Spróbuj ponownie.')
        if (result.status === 409) transition(() => router.refresh())
        return
      }
      modal.current?.close()
      setMessage('')
      transition(() => router.refresh())
    } catch {
      setError('Brak połączenia. Twoja wiadomość pozostała w formularzu.')
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <button
        className={css.secondary}
        type="button"
        disabled={saving || pending}
        onClick={() => {
          setError('')
          setRevision(visit.revision)
          modal.current?.showModal()
        }}
      >
        {issue ? <CheckCircle2 /> : <TriangleAlert />}
        {title}
      </button>
      <dialog
        ref={modal}
        className={css.modal}
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (saving) event.preventDefault()
        }}
      >
        <form onSubmit={submit}>
          <h2 id={titleId}>{title}</h2>
          <p>{visit.startsAt && formatWarsawDateTime(visit.startsAt)}</p>
          <p>
            {issue
              ? issue.message
              : 'Do czasu decyzji salonu nie będzie można zakończyć tej wizyty ani podpisać protokołu.'}
          </p>
          <label>
            {issue ? 'Ustalenie dla ekipy' : 'Co wymaga decyzji salonu?'}
            <textarea
              maxLength={1000}
              rows={5}
              value={message}
              required
              disabled={saving}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          <small>Wpis zobaczą salon i osoby przypisane do wizyty. Pomiń dane kontaktowe klienta.</small>
          {error && (
            <p role="alert" className={css.alert}>
              {error}
            </p>
          )}
          <div className={css.actions}>
            <button
              type="button"
              className={css.secondary}
              disabled={saving}
              onClick={() => modal.current?.close()}
            >
              Anuluj
            </button>
            <button className={css.primary} disabled={saving || pending || message.trim().length < 3}>
              {saving ? 'Zapisywanie…' : issue ? 'Zapisz ustalenie' : 'Zgłoś do salonu'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}

export function InstallerVisitIssues({
  orderId,
  visits,
  issues,
  canResolve = false,
  canReport = false,
}: {
  orderId: string
  visits: Visit[]
  issues: VisitIssue[]
  canResolve?: boolean
  canReport?: boolean
}) {
  const entries = visits.flatMap((visit) => {
    const history = issues.filter((issue) => issue.visitId === visit.id)
    const report = canReport && visit.status === 'CONFIRMED' && !history.some((issue) => !issue.resolution)
    if (!history.length && !report) return []
    return (
      <div key={visit.id}>
        {history.map((issue) => (
          <div key={issue.id} className={issue.resolution ? css.decision : css.issue}>
            <strong>{issue.resolution ? 'Ustalenie z salonem' : 'Problem zgłoszony'}</strong>
            <small>
              {canResolve && visit.startsAt ? 'Wizyta ' + formatWarsawDateTime(visit.startsAt) + ' · ' : ''}
              Zgłoszono {formatWarsawDateTime(issue.reportedAt)}
            </small>
            <p>{issue.message}</p>
            {issue.resolution && <strong>{issue.resolution}</strong>}
            {canResolve && !issue.resolution && <IssueAction orderId={orderId} visit={visit} issue={issue} />}
          </div>
        ))}
        {report && <IssueAction orderId={orderId} visit={visit} />}
      </div>
    )
  })
  if (!entries.length) return null
  return canResolve ? (
    <section className={`${css.theme} ${css.panel} ${css.decisions}`} id="visit-issues">
      <h2>
        <TriangleAlert /> Zgłoszenia ekipy
      </h2>
      {entries}
    </section>
  ) : (
    <>{entries}</>
  )
}
