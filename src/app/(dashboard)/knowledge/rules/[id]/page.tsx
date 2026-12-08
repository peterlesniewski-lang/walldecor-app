import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight, FileText, History, Pencil } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatRuleValue, usesRuleValue } from '@/lib/knowledge/expr'
import { isKnowledgeManager, ruleVisibilityWhere } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { supplierFieldLabel, topicLabel } from '@/lib/knowledge/topics'
import { RuleForm } from '@/components/knowledge/RuleForm'
import { cardClass, dateTime, KnowledgeTabs, MONO, quietButton, ValueChip } from '@/components/knowledge/ui'

export default async function RulePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireKnowledgeViewer()
  const isManager = isKnowledgeManager(viewer)
  const { id } = await params

  const rule = await prisma.knowledgeRule.findFirst({
    where: { id, ...ruleVisibilityWhere(viewer) },
    include: {
      versions: { orderBy: { version: 'desc' } },
      supplier: true,
      articles: { include: { article: { select: { id: true, title: true, slug: true, visibility: true } } } },
      questions: { select: { kind: true, answerExpr: true, status: true } },
    },
  })
  if (!rule) notFound()

  const linked = rule.articles.map((link) => link.article).filter((article) => isManager || article.visibility === 'public')
  const active = rule.questions.filter((question) => question.status === 'active')
  const follows = active.filter((question) => question.kind === 'numeric' && usesRuleValue(question.answerExpr)).length
  const inReview = rule.questions.filter((question) => question.status === 'review').length
  const [procedures, reviewCount] = isManager
    ? await Promise.all([
        prisma.article.findMany({ where: { type: 'procedure' }, select: { id: true, title: true }, orderBy: { title: 'asc' } }),
        prisma.quizQuestion.count({ where: { status: 'review' } }),
      ])
    : [[], 0]

  return (
    <div className="mx-auto max-w-4xl p-6">
      <KnowledgeTabs active={rule.supplierId ? 'suppliers' : 'rules'} isManager={isManager} reviewCount={reviewCount} />

      <nav className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-gray-500">
        {rule.supplier ? (
          <>
            <Link href="/knowledge/suppliers" className="hover:text-gray-900">Dostawcy</Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link href={`/knowledge/suppliers/${rule.supplier.id}`} className="hover:text-gray-900">{rule.supplier.name}</Link>
          </>
        ) : (
          <>
            <Link href="/knowledge/rules" className="hover:text-gray-900">Zasady</Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link href={`/knowledge/rules?topic=${rule.topic}`} className="hover:text-gray-900">{topicLabel(rule.topic)}</Link>
          </>
        )}
      </nav>

      <article className={`${cardClass} overflow-hidden`}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--wd-border)] bg-[var(--wd-off-white)] px-6 py-5">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight text-gray-900">{rule.supplier ? `${rule.supplier.name}: ${supplierFieldLabel(rule.supplierField).toLowerCase()}` : rule.title}</h1>
            <p className="mt-1.5 text-sm text-[var(--wd-text-muted)]">
              Wersja {rule.version} · ostatnia zmiana {dateTime(rule.updatedAt)}
              {rule.updatedByName && <> · {rule.updatedByName}</>}
              {rule.status !== 'active' && <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-xs font-medium text-gray-600">wycofana</span>}
              {isManager && rule.visibility === 'manager' && <span className="ml-2 rounded bg-gray-900 px-1.5 py-0.5 text-xs font-medium text-white">tylko kierownictwo</span>}
            </p>
          </div>
          <ValueChip rule={rule} size="lg" />
        </div>
        <div className="space-y-4 px-6 py-5">
          {rule.body ? (
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-gray-800">{rule.body}</p>
          ) : (
            <p className="text-sm italic text-gray-400">Brak opisu.</p>
          )}
          {rule.source && <p className="text-xs text-[var(--wd-text-muted)]">Źródło: {rule.source}</p>}
        </div>
      </article>

      {linked.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">Procedury, które z niej korzystają</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {linked.map((article) => (
              <li key={article.id}>
                <Link href={`/knowledge/${article.slug}`} className={`${cardClass} flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium text-gray-800 hover:border-gray-900`}>
                  <FileText className="h-4 w-4 shrink-0 text-[var(--wd-text-muted)]" />
                  <span className="truncate">{article.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isManager && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">Pytania w quizach</h2>
          <div className={`${cardClass} flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-gray-700`}>
            <p>
              W quizach: <span className={MONO}>{active.length}</span>
              {follows > 0 && <> (w tym liczbowe liczone z wartości: <span className={MONO}>{follows}</span>)</>} · do sprawdzenia: <span className={MONO}>{inReview}</span>
            </p>
            <div className="flex gap-2">
              <Link href={`/knowledge/questions?rule=${rule.id}&status=all`} className={quietButton}>Pokaż pytania</Link>
              {viewer.role === 'ADMIN' && <Link href={`/knowledge/questions/new?ruleId=${rule.id}`} className={quietButton}>Dodaj pytanie</Link>}
            </div>
          </div>
        </section>
      )}

      {isManager && (
        <details className={`${cardClass} mt-6 px-6 py-4`}>
          <summary className="flex cursor-pointer select-none items-center gap-2 text-sm font-bold text-gray-900">
            <Pencil className="h-4 w-4" /> Edytuj zasadę
          </summary>
          <div className="mt-5">
            <RuleForm
              rule={{
                id: rule.id,
                topic: rule.topic,
                title: rule.title,
                body: rule.body,
                value: rule.value,
                valueTo: rule.valueTo,
                unit: rule.unit,
                source: rule.source,
                visibility: rule.visibility,
                status: rule.status,
                articleIds: rule.articles.map((link) => link.articleId),
              }}
              procedures={procedures}
              impact={{ follows, needsReview: active.length - follows }}
              lockTopic={!!rule.supplierId}
            />
          </div>
        </details>
      )}

      <section className="mt-8">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">
          <History className="h-4 w-4" /> Historia zmian
        </h2>
        <ol className="relative space-y-4 border-l border-[var(--wd-border)] pl-5">
          {rule.versions.map((version, index) => {
            const previous = rule.versions[index + 1]
            const was = previous ? formatRuleValue(previous) : ''
            const is = formatRuleValue(version)
            return (
              <li key={version.id} className="relative">
                <span className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-gray-900" />
                <p className="text-sm text-gray-900">
                  <span className={`${MONO} mr-2 text-xs text-[var(--wd-text-muted)]`}>v{version.version}</span>
                  <span className="font-semibold">{version.authorName}</span>
                  <span className="text-[var(--wd-text-muted)]"> · {dateTime(version.createdAt)}</span>
                </p>
                {version.changeNote && <p className="mt-0.5 text-sm text-gray-700">{version.changeNote}</p>}
                {!previous ? (
                  <p className="mt-0.5 text-sm text-[var(--wd-text-muted)]">Pierwsza wersja{is && <> · wartość <span className={MONO}>{is}</span></>}</p>
                ) : (
                  <div className="mt-1 space-y-1 text-sm text-gray-700">
                    {was !== is && (
                      <p>
                        Wartość: <span className={`${MONO} text-gray-400 line-through`}>{was || 'brak'}</span> → <span className={`${MONO} font-medium text-gray-900`}>{is || 'brak'}</span>
                      </p>
                    )}
                    {previous.title !== version.title && <p>Temat: „{previous.title}” → „{version.title}”</p>}
                    {previous.body !== version.body && (
                      <details>
                        <summary className="cursor-pointer text-[var(--wd-text-muted)] hover:text-gray-900">Zmieniona treść: pokaż poprzednią</summary>
                        <p className="mt-1.5 whitespace-pre-line rounded-lg bg-[var(--wd-surface-2)] px-3 py-2 text-[13px] leading-relaxed text-gray-600">{previous.body || '(pusta)'}</p>
                      </details>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
