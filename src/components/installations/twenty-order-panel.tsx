import { ExternalLink } from 'lucide-react'
import { twentyLink, twentyReference } from './twenty-reference'

export function TwentyOrderPanel({ externalSystem, externalId }: {
  externalSystem?: string | null; externalId?: string | null
}) {
  const reference = twentyReference(externalSystem, externalId)
  if (!reference) return null
  return <section aria-label="Powiązanie z Twenty" className="rounded-2xl border px-5 py-4" style={{ background: 'var(--wd-white)' }}>
    <a href={twentyLink(reference)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-bold underline underline-offset-4">
      {externalSystem === 'TWENTY_ETAP' ? 'Otwórz etap w Twenty' : 'Otwórz zlecenie w Twenty'} <ExternalLink size={16} aria-hidden />
    </a>
  </section>
}
