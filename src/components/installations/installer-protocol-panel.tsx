'use client'

import { useState } from 'react'
import css from './installer-work.module.css'
import { useRouter } from 'next/navigation'
import { FilePenLine, ArrowUpRight } from 'lucide-react'
import { formatWarsawDateTime } from '@/lib/installations/visit-time'

export type AcceptanceCandidate = {
  id: string
  visitId: string
  startsAt: Date | string | null
  groupKey: string
  workType: string
  scopeCount: number
  status: string | null
  blockedReason: string | null
}

const statusName: Record<string, string> = {
  DRAFT: 'szkic',
  INSTALLER_SIGNED: 'podpis wykonawcy złożony',
  ACCEPTED: 'odebrano',
  ACCEPTED_WITH_REMARKS: 'odebrano z uwagami',
  REFUSED: 'odmowa odbioru',
  UNILATERAL: 'protokół jednostronny',
}

export function InstallerProtocolPanel({
  orderId,
  candidates,
}: {
  orderId: string
  candidates: AcceptanceCandidate[]
}) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function open(candidate: AcceptanceCandidate) {
    if (candidate.status) {
      router.push(`/installations/${orderId}/protocols/${candidate.id}`)
      return
    }
    setBusy(candidate.id)
    setError('')
    try {
      const response = await fetch(`/api/installations/${orderId}/protocols`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitId: candidate.visitId, groupKey: candidate.groupKey }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Nie udało się otworzyć protokołu.')
      router.push(`/installations/${orderId}/protocols/${body.protocol.id}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Nie udało się otworzyć protokołu.')
      setBusy(null)
    }
  }

  return (
    <section id="acceptance" aria-labelledby="acceptance-heading" className={css.panel}>
      <h2 id="acceptance-heading">
        <FilePenLine /> Protokoły odbioru
      </h2>
      {!candidates.length && <p>Po rozpoczęciu wizyty pojawią się tu prace do udokumentowania.</p>}
      {candidates.map((candidate) => (
        <article className={css.protocol} key={candidate.id}>
          <div>
            <small>{candidate.startsAt ? formatWarsawDateTime(candidate.startsAt) : 'Wizyta'}</small>
            <h3>{candidate.workType}</h3>
            <p>
              {candidate.scopeCount}{' '}
              {candidate.scopeCount === 1 ? 'praca' : candidate.scopeCount < 5 ? 'prace' : 'prac'} ·{' '}
              {candidate.status ? (statusName[candidate.status] ?? candidate.status) : 'do przygotowania'}
            </p>
            {candidate.blockedReason && <p className={css.alert}>{candidate.blockedReason}</p>}
          </div>
          <button
            type="button"
            onClick={() => open(candidate)}
            disabled={busy !== null || Boolean(candidate.blockedReason)}
            className={css.primary}
          >
            {busy === candidate.id
              ? 'Otwieranie…'
              : candidate.status
                ? 'Otwórz protokół'
                : 'Przygotuj protokół'}
            <ArrowUpRight />
          </button>
        </article>
      ))}
      {error && (
        <p role="alert" className={css.alert}>
          {error}
        </p>
      )}
    </section>
  )
}
