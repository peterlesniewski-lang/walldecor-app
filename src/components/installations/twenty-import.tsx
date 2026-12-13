'use client'

import { useState } from 'react'
import { Download, ExternalLink, Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { parseTwentyLink, twentyLink, type TwentyContact } from './twenty-reference'

export function TwentyImport({ value, onChange, onApply, canRead, configured, disabled }: {
  value: string; onChange: (value: string) => void; onApply: (contact: TwentyContact) => void
  canRead: boolean; configured: boolean; disabled: boolean
}) {
  const [contact, setContact] = useState<TwentyContact | null>(null)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState('')
  const reference = parseTwentyLink(value)
  async function preview() {
    if (!reference || loading) return
    setLoading(true)
    setContact(null)
    setFeedback('')
    try {
      const response = await fetch('/api/installations/twenty/lookup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: twentyLink(reference) }), cache: 'no-store',
      })
      const data = await response.json()
      if (response.ok && data.contact) setContact(data.contact)
      else setFeedback(response.status === 403 ? 'Brak uprawnień do importu. Możesz zapisać sam link.' : data.error)
    } catch {
      setFeedback('Nie udało się odczytać danych. Link możesz zapisać niezależnie od importu.')
    } finally { setLoading(false) }
  }
  return <section className="space-y-3 rounded-2xl border p-5 sm:p-6" style={{ background: 'var(--wd-white)', borderColor: 'rgba(30, 30, 30, 0.12)' }}>
    <Label htmlFor="twenty-url" className="flex items-center gap-2"><Link2 size={17} /> Zlecenie lub etap w Twenty · opcjonalnie</Label>
    <div className="flex flex-wrap items-center gap-3">
      <Input type="url" id="twenty-url" value={value} autoComplete="off" maxLength={2000}
        placeholder="https://crm.walldecor.pl/object/etap/…" className="min-w-0 flex-[1_1_260px]"
        disabled={disabled || loading} aria-invalid={Boolean(value.trim() && !reference)}
        onChange={event => { onChange(event.target.value); setContact(null); setFeedback('') }} />
      {canRead && configured && <Button type="button" variant="outline" disabled={!reference || loading || disabled} onClick={preview}>
        <Download size={16} /> {loading ? 'Pobieranie…' : 'Pobierz dane klienta'}
      </Button>}
    </div>
    {value.trim() && !reference && <p className="text-sm text-red-700">Wklej adres zlecenia lub etapu z crm.walldecor.pl.</p>}
    {reference && <a className="inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4"
      href={twentyLink(reference)} target="_blank" rel="noopener noreferrer">Sprawdź w Twenty <ExternalLink size={14} /></a>}
    <p className="text-sm text-stone-600">{canRead && !configured
      ? 'Import z Twenty nie jest skonfigurowany. Możesz zapisać sam link i wpisać dane ręcznie.'
      : 'Link zapisze się w karcie montażu. Dane w Twenty pozostaną bez zmian.'}</p>
    {contact && <div className="space-y-3 rounded-xl bg-stone-50 p-4">
      <p className="text-sm font-bold">Dane klienta z Twenty</p>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {[
          ['Imię i nazwisko', [contact.firstName, contact.lastName].filter(Boolean).join(' ')],
          ['Telefon', contact.phone], ['E-mail', contact.email], ['Miejscowość', contact.city],
        ].map(([label, item]) => <div key={label} className="min-w-0"><dt className="text-stone-600">{label}</dt>
          <dd className="break-words font-semibold">{item || 'Brak danych'}</dd></div>)}
      </dl>
      <p className="text-sm text-stone-600">Sprawdź dane i potwierdź adres montażu. Pola edytowane ręcznie pozostaną bez zmian.</p>
      <Button type="button" variant="outline" disabled={disabled}
        onClick={() => { onApply(contact); setContact(null); setFeedback('Sprawdź dane w formularzu przed utworzeniem karty.') }}>
        Uzupełnij puste pola
      </Button>
    </div>}
    {feedback && <p role="status" className="text-sm font-medium">{feedback}</p>}
  </section>
}
