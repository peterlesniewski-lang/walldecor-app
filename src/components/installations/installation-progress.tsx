'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, ClipboardCheck } from 'lucide-react'
import type { InstallationFormRevisionView } from './form-revision-panel'
import styles from './installation-progress.module.css'

type Props = {
  id: string
  status: string
  rooms: number
  snapshot?: string
  revisions: InstallationFormRevisionView[]
  visits: { status: string }[]
  issues: { resolution: string | null }[]
  protocols: { isLatest: boolean; status: string; hasIncompleteWorks: boolean }[]
  readiness: { isReady: boolean; openBlockingCount: number; visitFeeAcceptanceRequired?: boolean }
  sent: boolean
}

function highlights(revision: InstallationFormRevisionView) {
  const values = new Map(revision.answers.map(item => [item.questionKey, item]))
  const details: string[] = []
  for (const q of revision.questions) {
    const answer = values.get(q.key)
    if (!answer) continue
    const name = q.label.split(' · ')[0] + ' · '
    const field = q.key.replace(/^wd_r\d+_/, '')
    if (field === 'items' && Array.isArray(answer.value)) {
      for (const value of answer.value) {
        const tile = q.tileMeta?.[q.options?.indexOf(value) ?? -1]
        if (tile?.highlight || tile?.kind === 'tall') details.push(name + value)
      }
    }
    if (field === 'paperDoor') {
      const door = values.get(q.key.replace('paperDoor', 'door'))?.displayValue
      const type = door ? ' (' + door.toLocaleLowerCase('pl') + ')' : ''
      const action = answer.value === 'YES' ? 'tapetujemy skrzydło' : answer.value === 'NO' ? 'bez tapetowania skrzydła' : 'skrzydło do ustalenia'
      details.push(name + 'Drzwi' + type + ' — ' + action)
    }
    if (field === 'height') details.push(name + 'Wysokość ' + answer.displayValue + ' cm')
    if (field === 'recess' && answer.value === 'YES') details.push(name + 'Tapetowanie wnęk okiennych')
    if (field === 'remove' && answer.value !== 'Wszystkie') details.push(name + 'Demontaż elementów — ' + answer.displayValue.toLocaleLowerCase('pl'))
    if (field === 'wd_note') details.push('Od klienta · ' + answer.displayValue)
  }
  return details
}

export function InstallationProgress({ id, status, rooms, revisions, visits, issues, protocols, readiness, snapshot, sent }: Props) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()
  const tile = snapshot?.includes('"tileRooms"')
  if (snapshot && !tile) return null
  const submitted = revisions.filter(r => r.status === 'SUBMITTED').sort((a,b) => b.revisionNumber - a.revisionNumber)[0]
  const draft = revisions.some(r => r.status === 'DRAFT')
  const latest = protocols.filter(p => p.isLatest)
  const scheduled = visits.some(v => v.status === 'CONFIRMED')
  const problem = issues.some(issue => !issue.resolution)
  const approved = ['READY_TO_PLAN', 'SCHEDULED', 'IN_PROGRESS', 'AWAITING_ACCEPTANCE', 'AWAITING_INVOICE', 'CLOSED'].includes(status)
  const clear = readiness.isReady && !draft && !problem
  const finished = status === 'CLOSED'
  const stage = finished ? 4 : scheduled || latest.length ? 3 : approved && clear ? 2 : submitted || readiness.openBlockingCount ? 1 : 0
  const outstanding = latest.some(p => ['REFUSED', 'ACCEPTED_WITH_REMARKS'].includes(p.status) || p.hasIncompleteWorks)
  const [headline, action, href] =
    finished ? ['Zlecenie zamknięte', 'Zobacz odbiór', '#acceptance'] :
    problem ? ['Problem na miejscu', 'Zobacz zgłoszenie', '#visit-issues'] :
    readiness.openBlockingCount ? ['Do wyjaśnienia', 'Sprawdź ustalenia', '#preparation'] :
    !rooms ? ['Dodaj pomieszczenia', 'Uzupełnij zakres', '#scope'] :
    !snapshot ? ['Przygotuj formularz', 'Wybierz pytania', '#client-form'] :
    !submitted || draft ? [draft ? (submitted ? 'Klient poprawia odpowiedzi' : 'Klient wypełnia formularz') : sent ? 'Czekamy na odpowiedzi' : 'Formularz do wysłania', 'Przejdź do formularza', '#client-form'] :
    readiness.visitFeeAcceptanceRequired ? ['Potrzebna akceptacja opłaty', 'Sprawdź opłatę', '#visit-fee'] :
    latest.length ? [outstanding ? 'Odbiór wymaga ustalenia' : latest.every(p => p.status === 'ACCEPTED') ? 'Protokół przyjęty' : 'Odbiór w toku', 'Sprawdź protokół', '#acceptance'] :
    scheduled ? ['Termin potwierdzony', 'Zobacz wizyty', '#visits'] :
    approved ? ['Gotowe do planowania', 'Ustal termin', '#visits'] :
    ['Sprawdź odpowiedzi', 'Zobacz formularz', '#client-form']
  const notes = submitted ? highlights(submitted) : []
  async function approve() {
    setPending(true)
    setError('')
    try {
      const res = await fetch('/api/installations/' + id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'READY_TO_PLAN' }),
      })
      if (!res.ok) throw new Error()
      router.refresh()
    } catch { setError('Nie udało się potwierdzić przygotowania. Odśwież kartę i sprawdź otwarte sprawy.') }
    finally { setPending(false) }
  }
  return <section className={styles.flow} aria-label="Przebieg montażu">
    <ol>{['Formularz', 'Weryfikacja', 'Termin', 'Montaż i odbiór', 'Koniec'].map((step,i) =>
      <li key={step} data-done={i <= stage} aria-current={stage === i ? 'step' : undefined}>
        <b>{i < stage ? <Check size={14} /> : i+1}</b>{step}
      </li>)}</ol>
    <div className={styles.row}>
      <strong>{headline}</strong>
      <a href={href}>{action} <ArrowRight size={16} /></a>
      {submitted && clear && !approved && !scheduled && !latest.length && ['DRAFT','AWAITING_CLIENT'].includes(status) &&
        <button type="button" disabled={pending} onClick={approve}><ClipboardCheck size={18} /> Zatwierdź przygotowanie</button>}
    </div>
    {notes.length > 0 && <div className={styles.notes}><b>Do uwzględnienia</b>{notes.map((line,i) => <p key={i}>{line}</p>)}</div>}
    {error && <p role="alert">{error}</p>}
  </section>
}
