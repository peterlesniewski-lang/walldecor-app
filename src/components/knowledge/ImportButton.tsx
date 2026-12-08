'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { importKnowledgeAction } from '@/app/(dashboard)/knowledge/actions'
import type { ImportReport } from '@/lib/knowledge/import'
import { Notice, primaryButton } from './ui'

const ROWS: { key: keyof ImportReport; label: string }[] = [
  { key: 'procedures', label: 'Typy spraw (procedury z szablonami)' },
  { key: 'rules', label: 'Zasady' },
  { key: 'suppliers', label: 'Dostawcy' },
  { key: 'questions', label: 'Pytania' },
  { key: 'quizzes', label: 'Quizy' },
  { key: 'planSteps', label: 'Kroki planu szkolenia' },
]

export function ImportButton({ label = 'Importuj wiedzę obsługi klienta' }: { label?: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [report, setReport] = useState<ImportReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  function run() {
    setError(null)
    startTransition(async () => {
      const result = await importKnowledgeAction()
      if ('error' in result) {
        setError(result.error)
        return
      }
      setReport(result.report)
      router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <button type="button" className={primaryButton} onClick={run} disabled={pending}>
        {pending ? 'Importuję…' : label}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
      {report && (
        <Notice tone="ok">
          <p className="mb-1 font-semibold">Import zakończony.</p>
          <ul className="space-y-0.5">
            {ROWS.map(({ key, label: rowLabel }) => (
              <li key={key}>
                {rowLabel}: dodano {report[key].created}, już było {report[key].existing}
                {key === 'questions' && report.questions.created > 0 && <> (w quizach od razu: {report.questions.active}, do zatwierdzenia: {report.questions.review})</>}
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  )
}
