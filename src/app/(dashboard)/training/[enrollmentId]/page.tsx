import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { isKnowledgeManager } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { EnrollmentView } from '@/components/training/EnrollmentView'

export default async function EnrollmentPage({ params }: { params: Promise<{ enrollmentId: string }> }) {
  const viewer = await requireKnowledgeViewer()
  const { enrollmentId } = await params
  // Returns null for a training that does not exist or belongs to someone else.
  const view = await EnrollmentView({ enrollmentId, viewer })
  if (!view) notFound()

  return (
    <div className="mx-auto max-w-7xl p-6">
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-gray-500">
        <Link href="/training" className="hover:text-gray-900">Szkolenie</Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-gray-900">{isKnowledgeManager(viewer) ? 'Widok opiekuna' : 'Mój plan'}</span>
      </nav>
      {view}
    </div>
  )
}
