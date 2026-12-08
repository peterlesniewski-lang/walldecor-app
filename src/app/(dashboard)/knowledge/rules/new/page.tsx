import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { isKnowledgeManager } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { TOPICS } from '@/lib/knowledge/topics'
import { RuleForm } from '@/components/knowledge/RuleForm'
import { cardClass } from '@/components/knowledge/ui'

export default async function NewRulePage({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const viewer = await requireKnowledgeViewer()
  if (!isKnowledgeManager(viewer)) notFound()
  const params = await searchParams
  const topic = TOPICS.some((candidate) => candidate.key === params.topic) ? params.topic! : 'zasady-ogolne'
  const procedures = await prisma.article.findMany({ where: { type: 'procedure' }, select: { id: true, title: true }, orderBy: { title: 'asc' } })

  return (
    <div className="mx-auto max-w-3xl p-6">
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-gray-500">
        <Link href="/knowledge/rules" className="hover:text-gray-900">Zasady</Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-gray-900">Nowa zasada</span>
      </nav>
      <div className={`${cardClass} p-6`}>
        <h1 className="mb-5 text-xl font-bold text-gray-900">Nowa zasada</h1>
        <RuleForm
          rule={{ id: null, topic, title: '', body: '', value: null, valueTo: null, unit: null, source: null, visibility: 'public', status: 'active', articleIds: [] }}
          procedures={procedures}
        />
      </div>
    </div>
  )
}
