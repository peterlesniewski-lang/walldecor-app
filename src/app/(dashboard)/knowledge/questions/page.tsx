import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ListChecks } from 'lucide-react'
import type { Prisma } from '@/generated/prisma'
import { prisma } from '@/lib/prisma'
import { evaluateExpr, formatNumber } from '@/lib/knowledge/expr'
import { parseStoredProposal, proposalsEnabled } from '@/lib/knowledge/proposals'
import { contentOfQuestion, type QuestionContent } from '@/lib/knowledge/questions'
import { isKnowledgeManager } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { TOPICS, topicLabel } from '@/lib/knowledge/topics'
import { BulkApproveButton, QuestionCard, type QuestionCardData } from '@/components/knowledge/QuestionCard'
import { cardClass, dateOnly, inputClass, KnowledgeTabs, MONO, Notice, PageHeader, primaryButton } from '@/components/knowledge/ui'

const PAGE_SIZE = 30
const STATUSES = [
  { key: 'review', label: 'Do sprawdzenia' },
  { key: 'active', label: 'W quizach' },
  { key: 'retired', label: 'Wycofane' },
] as const

function answerText(content: QuestionContent, rule: { value: number | null; valueTo: number | null } | null) {
  if (content.kind !== 'numeric' || !content.answerExpr) return null
  try {
    const result = formatNumber(evaluateExpr(content.answerExpr, rule ?? { value: null, valueTo: null }))
    return content.answerUnit ? `${result} ${content.answerUnit}` : result
  } catch {
    return 'nie da się policzyć'
  }
}

export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; topic?: string; rule?: string; article?: string; page?: string }>
}) {
  const viewer = await requireKnowledgeViewer()
  if (!isKnowledgeManager(viewer)) notFound()
  const params = await searchParams
  const status = params.status === 'all' ? 'all' : (STATUSES.find((candidate) => candidate.key === params.status)?.key ?? 'review')
  const topic = TOPICS.some((candidate) => candidate.key === params.topic) ? params.topic! : null
  const page = Math.max(1, Number(params.page) || 1)

  const scope: Prisma.QuizQuestionWhereInput = {
    ...(topic ? { topic } : {}),
    ...(params.rule ? { ruleId: params.rule } : {}),
    ...(params.article ? { articleId: params.article } : {}),
  }
  const where: Prisma.QuizQuestionWhereInput = { ...scope, ...(status === 'all' ? {} : { status }) }

  const [questions, total, byStatus, importIds, reviewByTopic] = await Promise.all([
    prisma.quizQuestion.findMany({
      where,
      orderBy: [{ status: 'desc' }, { topic: 'asc' }, { key: 'asc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        rule: { select: { id: true, title: true, value: true, valueTo: true } },
        article: { select: { slug: true, title: true } },
        proposals: { where: { status: { in: ['pending', 'ready', 'failed'] } }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }),
    prisma.quizQuestion.count({ where }),
    prisma.quizQuestion.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
    prisma.quizQuestion.findMany({ where: { ...scope, status: 'review', reviewReason: 'import' }, select: { id: true } }),
    prisma.quizQuestion.groupBy({ by: ['topic'], where: { status: 'review' }, _count: { _all: true } }),
  ])
  const countOf = (key: string) => byStatus.find((row) => row.status === key)?._count._all ?? 0
  const reviewTotal = reviewByTopic.reduce((sum, row) => sum + row._count._all, 0)
  const canDecide = viewer.role === 'ADMIN'
  const proposalsOn = proposalsEnabled()

  const cards: QuestionCardData[] = questions.map((question) => {
    const content = contentOfQuestion(question)
    const latest = question.proposals[0]
    const stored = latest ? parseStoredProposal(latest.proposedJson) : null
    return {
      id: question.id,
      topicLabel: topicLabel(question.topic),
      status: question.status,
      reviewReason: question.reviewReason,
      content,
      target: question.rule
        ? { label: `Zasada: ${question.rule.title}`, href: `/knowledge/rules/${question.rule.id}` }
        : question.article
          ? { label: `Procedura: ${question.article.title}${question.stepNo ? `, krok ${question.stepNo}` : ''}`, href: `/knowledge/${question.article.slug}` }
          : null,
      currentAnswer: answerText(content, question.rule),
      approved: question.approvedByName && question.approvedAt ? `${question.approvedByName}, ${dateOnly(question.approvedAt)}` : null,
      proposal: latest
        ? {
            id: latest.id,
            status: latest.status,
            changeSummary: stored?.changeSummary ?? '',
            content: stored?.content ?? null,
            answer: stored ? answerText(stored.content, question.rule) : null,
            aiError: latest.aiError,
          }
        : null,
    }
  })

  const link = (next: Record<string, string | null>) => {
    const query = new URLSearchParams()
    const merged = { status, topic, rule: params.rule ?? null, article: params.article ?? null, ...next }
    for (const [key, value] of Object.entries(merged)) if (value) query.set(key, value)
    return `/knowledge/questions?${query}`
  }
  const pages = Math.ceil(total / PAGE_SIZE)

  return (
    <div className="mx-auto max-w-5xl p-6">
      <PageHeader icon={<ListChecks />} title="Pytania do quizów" subtitle="Każde pytanie wskazuje zasadę albo krok procedury. Do quizów wchodzi tylko to, co zatwierdzi człowiek.">
        {canDecide && <Link href="/knowledge/questions/new" className={primaryButton}>Nowe pytanie</Link>}
      </PageHeader>
      <KnowledgeTabs active="questions" isManager reviewCount={reviewTotal} />

      {!canDecide && <div className="mb-4"><Notice>Pytania zatwierdza właściciel. Tutaj możesz je przeglądać.</Notice></div>}
      {(params.rule || params.article) && (
        <div className="mb-4">
          <Notice>
            Widok zawężony do jednej {params.rule ? 'zasady' : 'procedury'}. <Link href="/knowledge/questions" className="font-semibold underline underline-offset-2">Pokaż wszystkie</Link>
          </Notice>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg border border-[var(--wd-border)] bg-white p-0.5">
          {STATUSES.map((candidate) => (
            <Link
              key={candidate.key}
              href={link({ status: candidate.key, page: null })}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${status === candidate.key ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'}`}
            >
              {candidate.label} <span className={`${MONO} ml-1 text-xs opacity-70`}>{countOf(candidate.key)}</span>
            </Link>
          ))}
        </div>
        <form action="/knowledge/questions" className="flex items-center gap-2">
          <input type="hidden" name="status" value={status} />
          {params.rule && <input type="hidden" name="rule" value={params.rule} />}
          {params.article && <input type="hidden" name="article" value={params.article} />}
          <select name="topic" defaultValue={topic ?? ''} className={`${inputClass} w-auto`} aria-label="Dział">
            <option value="">Wszystkie działy</option>
            {TOPICS.map((candidate) => {
              const waiting = reviewByTopic.find((row) => row.topic === candidate.key)?._count._all ?? 0
              return (
                <option key={candidate.key} value={candidate.key}>
                  {candidate.label}{waiting ? ` (do sprawdzenia: ${waiting})` : ''}
                </option>
              )
            })}
          </select>
          <button type="submit" className="rounded-lg border border-[var(--wd-border)] bg-white px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-[var(--wd-surface-2)]">Pokaż</button>
        </form>
        {canDecide && status === 'review' && (
          <div className="ml-auto">
            <BulkApproveButton questionIds={importIds.map((row) => row.id)} scope={topic ? topicLabel(topic) : 'wszystkie działy'} />
          </div>
        )}
      </div>

      {cards.length === 0 ? (
        <p className={`${cardClass} px-4 py-10 text-center text-sm text-gray-500`}>
          {status === 'review' ? 'Nic nie czeka na sprawdzenie.' : 'Brak pytań w tym widoku.'}
        </p>
      ) : (
        <ul className="space-y-4">
          {cards.map((card) => (
            <QuestionCard key={`${card.id}-${card.status}-${card.proposal?.id ?? ''}-${card.proposal?.status ?? ''}`} data={card} canDecide={canDecide} proposalsOn={proposalsOn} />
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={link({ page: String(page - 1) })} className="font-semibold text-gray-900 hover:underline">← Poprzednie</Link> : <span />}
          <span className={`${MONO} text-[var(--wd-text-muted)]`}>{page} / {pages}</span>
          {page < pages ? <Link href={link({ page: String(page + 1) })} className="font-semibold text-gray-900 hover:underline">Następne →</Link> : <span />}
        </nav>
      )}
    </div>
  )
}
