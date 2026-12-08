import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { parseProcedureSteps } from '@/lib/knowledge/questions'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { NewQuestionForm } from '@/components/knowledge/NewQuestionForm'
import { cardClass, ValueChip } from '@/components/knowledge/ui'

export default async function NewQuestionPage({ searchParams }: { searchParams: Promise<{ ruleId?: string; articleId?: string }> }) {
  const viewer = await requireKnowledgeViewer()
  if (viewer.role !== 'ADMIN') notFound()
  const params = await searchParams
  const [rule, article, rules] = await Promise.all([
    params.ruleId ? prisma.knowledgeRule.findUnique({ where: { id: params.ruleId } }) : null,
    params.articleId ? prisma.article.findUnique({ where: { id: params.articleId }, select: { id: true, title: true, slug: true, content: true } }) : null,
    prisma.knowledgeRule.findMany({ where: { status: 'active', supplierId: null }, select: { id: true, title: true, topic: true }, orderBy: { title: 'asc' } }),
  ])
  if ((params.ruleId && !rule) || (params.articleId && !article)) notFound()
  const backHref = rule ? `/knowledge/rules/${rule.id}` : article ? `/knowledge/${article.slug}` : '/knowledge/questions?status=active'

  return (
    <div className="mx-auto max-w-3xl p-6">
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-gray-500">
        <Link href="/knowledge/questions" className="hover:text-gray-900">Pytania</Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-gray-900">Nowe pytanie</span>
      </nav>
      <div className={`${cardClass} p-6`}>
        <h1 className="text-xl font-bold text-gray-900">Nowe pytanie</h1>
        {rule && (
          <div className="mt-3 flex items-start justify-between gap-3 rounded-lg bg-[var(--wd-off-white)] px-3.5 py-3">
            <div>
              <p className="text-sm font-semibold text-gray-900">Zasada: {rule.title}</p>
              {rule.body && <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-gray-600">{rule.body}</p>}
            </div>
            <ValueChip rule={rule} />
          </div>
        )}
        {article && <p className="mt-3 rounded-lg bg-[var(--wd-off-white)] px-3.5 py-3 text-sm font-semibold text-gray-900">Procedura: {article.title}</p>}
        <p className="mb-5 mt-3 text-sm text-gray-500">Pytanie napisane tutaj od razu wchodzi do quizów swojego działu.</p>
        <NewQuestionForm
          rule={rule ? { id: rule.id, topic: rule.topic } : null}
          article={article ? { id: article.id, steps: [...parseProcedureSteps(article.content)].map(([no, text]) => ({ no, text })) } : null}
          rules={rules}
          backHref={backHref}
        />
      </div>
    </div>
  )
}
