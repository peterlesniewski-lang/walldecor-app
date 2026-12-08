import Link from 'next/link'
import { History } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { extractReplyTemplate } from '@/lib/knowledge/import'
import { ruleVisibilityWhere } from '@/lib/knowledge/rules'
import { CopyButton } from './CopyButton'
import { cardClass, dateTime, MONO, quietButton, ValueChip } from './ui'

/**
 * What the knowledge base adds below an article: the reply template ready to copy, the rules
 * the procedure relies on, and the change history. Renders nothing when there is nothing to add.
 */
export async function ProcedureExtras({ article, viewer }: { article: { id: string; content: string; type: string }; viewer: { role: string } }) {
  const isManager = viewer.role === 'ADMIN' || viewer.role === 'MANAGER'
  const visible = ruleVisibilityWhere(viewer)
  const template = extractReplyTemplate(article.content)
  const [links, versions, questionCounts] = await Promise.all([
    visible ? prisma.knowledgeRuleArticle.findMany({ where: { articleId: article.id, rule: visible }, include: { rule: true }, orderBy: { rule: { title: 'asc' } } }) : [],
    isManager ? prisma.articleVersion.findMany({ where: { articleId: article.id }, orderBy: { createdAt: 'desc' }, take: 20 }) : [],
    isManager ? prisma.quizQuestion.groupBy({ by: ['status'], where: { articleId: article.id }, _count: { _all: true } }) : [],
  ])
  const questions = (status: string) => questionCounts.find((row) => row.status === status)?._count._all ?? 0
  const hasQuestions = questionCounts.length > 0
  const showQuestions = isManager && (hasQuestions || (viewer.role === 'ADMIN' && article.type === 'procedure' && links.length > 0))
  if (!template && links.length === 0 && versions.length === 0 && !showQuestions) return null

  return (
    <div className="mt-6 space-y-6">
      {template && (
        <section className={`${cardClass} overflow-hidden`}>
          <div className="flex items-center justify-between gap-3 border-b border-[var(--wd-border)] bg-[var(--wd-off-white)] px-5 py-3">
            <h2 className="text-sm font-bold text-gray-900">Szablon odpowiedzi do skopiowania</h2>
            <CopyButton text={template} />
          </div>
          <p className="whitespace-pre-line px-5 py-4 text-sm leading-relaxed text-gray-800">{template}</p>
          <p className="border-t border-[var(--wd-border)] px-5 py-2.5 text-xs text-[var(--wd-text-muted)]">Uzupełnij pola w nawiasach kwadratowych, zanim wyślesz.</p>
        </section>
      )}

      {links.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">Zasady, na których opiera się ta procedura</h2>
          <ul className={`${cardClass} divide-y divide-[var(--wd-border)]`}>
            {links.map(({ rule }) => (
              <li key={rule.id}>
                <Link href={`/knowledge/rules/${rule.id}`} className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-[var(--wd-off-white)]">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{rule.title}</p>
                    {rule.body && <p className="mt-0.5 line-clamp-2 text-sm text-gray-600">{rule.body}</p>}
                  </div>
                  <ValueChip rule={rule} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {showQuestions && (
        <section className={`${cardClass} flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-gray-700`}>
          <p>
            Pytania do tej procedury w quizach: <span className={MONO}>{questions('active')}</span> · do sprawdzenia: <span className={MONO}>{questions('review')}</span>
          </p>
          <div className="flex gap-2">
            {hasQuestions && <Link href={`/knowledge/questions?article=${article.id}&status=all`} className={quietButton}>Pokaż pytania</Link>}
            {viewer.role === 'ADMIN' && <Link href={`/knowledge/questions/new?articleId=${article.id}`} className={quietButton}>Dodaj pytanie</Link>}
          </div>
        </section>
      )}

      {versions.length > 0 && (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">
            <History className="h-4 w-4" /> Historia zmian
          </h2>
          <ol className="space-y-2">
            {versions.map((version) => (
              <li key={version.id} className={`${cardClass} px-4 py-2.5`}>
                <details>
                  <summary className="cursor-pointer text-sm text-gray-900">
                    <span className="font-semibold">{version.authorName}</span>
                    <span className="text-[var(--wd-text-muted)]"> zmienił(a) treść · {dateTime(version.createdAt)} · pokaż wersję sprzed zmiany</span>
                  </summary>
                  <p className="mt-2 text-sm font-semibold text-gray-800">{version.title}</p>
                  <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--wd-surface-2)] p-3 font-[family-name:var(--font-jakarta)] text-[13px] leading-relaxed text-gray-600">{version.content}</pre>
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
