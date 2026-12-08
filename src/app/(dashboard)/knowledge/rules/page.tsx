import Link from 'next/link'
import { ArrowUpRight, Plus, Scale, Search } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { isKnowledgeManager, ruleVisibilityWhere } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { TOPICS, topicLabel } from '@/lib/knowledge/topics'
import { ImportButton } from '@/components/knowledge/ImportButton'
import { cardClass, inputClass, KnowledgeTabs, MONO, PageHeader, primaryButton, ValueChip } from '@/components/knowledge/ui'

const GROUPS = [
  { key: 'service', label: 'Obsługa klienta' },
  { key: 'product', label: 'Produkty' },
] as const

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ topic?: string; q?: string }> }) {
  const viewer = await requireKnowledgeViewer()
  const isManager = isKnowledgeManager(viewer)
  const params = await searchParams
  const query = params.q?.trim() ?? ''
  const topic = TOPICS.some((candidate) => candidate.key === params.topic) ? params.topic! : 'zasady-ogolne'

  // Supplier data has its own screen; here are the rules people look up by subject.
  const visible = { ...ruleVisibilityWhere(viewer), supplierId: null }
  const [counts, rules, reviewCount, total] = await Promise.all([
    prisma.knowledgeRule.groupBy({ by: ['topic'], where: visible, _count: { _all: true } }),
    prisma.knowledgeRule.findMany({
      where: query
        ? { ...visible, OR: [{ title: { contains: query } }, { body: { contains: query } }] }
        : { ...visible, topic },
      orderBy: [{ status: 'asc' }, { title: 'asc' }],
      take: 200,
      include: { _count: { select: { articles: true } } },
    }),
    isManager ? prisma.quizQuestion.count({ where: { status: 'review' } }) : 0,
    prisma.knowledgeRule.count(),
  ])
  const countOf = (key: string) => counts.find((row) => row.topic === key)?._count._all ?? 0

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader icon={<Scale />} title="Zasady" subtitle="Krótkie ustalenia firmy: co wolno, ile, w jakim terminie. Jedno miejsce, z którego korzystają procedury i quizy.">
        {isManager && (
          <Link href={`/knowledge/rules/new?topic=${topic}`} className={primaryButton}>
            <Plus className="h-4 w-4" /> Nowa zasada
          </Link>
        )}
      </PageHeader>
      <KnowledgeTabs active="rules" isManager={isManager} reviewCount={reviewCount} />

      {total === 0 ? (
        <div className={`${cardClass} p-8 text-center`}>
          <p className="text-base font-semibold text-gray-900">Baza zasad jest pusta</p>
          <p className="mx-auto mt-1 max-w-xl text-sm text-gray-500">
            Jednorazowy import wczytuje 30 typów spraw z szablonami odpowiedzi, zasady z arkusza decyzji, dane dostawców, pytania i plan szkolenia. Potem wszystko
            edytuje się tutaj.
          </p>
          <div className="mt-5 flex justify-center">{viewer.role === 'ADMIN' ? <ImportButton /> : <p className="text-sm text-gray-500">Import uruchamia właściciel.</p>}</div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
          <aside className="space-y-5">
            <form action="/knowledge/rules" className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input name="q" defaultValue={query} placeholder="Szukaj w zasadach" className={`${inputClass} pl-9`} aria-label="Szukaj w zasadach" />
            </form>
            {GROUPS.map((group) => (
              <div key={group.key}>
                <p className="mb-1.5 px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--wd-text-muted)]">{group.label}</p>
                <ul>
                  {TOPICS.filter((candidate) => candidate.group === group.key).map((candidate) => {
                    const current = !query && candidate.key === topic
                    return (
                      <li key={candidate.key}>
                        <Link
                          href={`/knowledge/rules?topic=${candidate.key}`}
                          aria-current={current ? 'page' : undefined}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors ${
                            current ? 'bg-gray-900 font-semibold text-white' : 'text-gray-700 hover:bg-[var(--wd-surface-2)]'
                          }`}
                        >
                          <span>{candidate.label}</span>
                          <span className={`${MONO} text-xs ${current ? 'text-white/70' : 'text-[var(--wd-text-muted)]'}`}>{countOf(candidate.key)}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </aside>

          <section>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold text-gray-900">{query ? `Wyniki dla „${query}”` : topicLabel(topic)}</h2>
              <p className="text-sm text-[var(--wd-text-muted)]">
                {rules.length} {rules.length === 1 ? 'zasada' : 'zasad'}
                {query && (
                  <>
                    {' · '}
                    <Link href={`/knowledge/rules?topic=${topic}`} className="underline underline-offset-2 hover:text-gray-900">wyczyść</Link>
                  </>
                )}
              </p>
            </div>

            {!query && topic === 'dostawcy' && (
              <Link href="/knowledge/suppliers" className={`${cardClass} mb-3 flex items-center justify-between gap-3 px-4 py-3 text-sm text-gray-700 hover:border-gray-900`}>
                <span>Dostępność, zamówienia, terminy i próbki każdego dostawcy są na osobnym ekranie.</span>
                <span className="inline-flex items-center gap-1 font-semibold text-gray-900">Dostawcy <ArrowUpRight className="h-4 w-4" /></span>
              </Link>
            )}

            {rules.length === 0 ? (
              <p className={`${cardClass} px-4 py-8 text-center text-sm text-gray-500`}>{query ? 'Nic nie pasuje do tego hasła.' : 'W tym dziale nie ma jeszcze zasad.'}</p>
            ) : (
              <ul className={`${cardClass} divide-y divide-[var(--wd-border)] overflow-hidden`}>
                {rules.map((rule) => (
                  <li key={rule.id}>
                    <Link href={`/knowledge/rules/${rule.id}`} className="group block px-4 py-3.5 transition-colors hover:bg-[var(--wd-off-white)]">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 group-hover:underline group-hover:underline-offset-2">
                            {rule.title}
                            {rule.status !== 'active' && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-500">wycofana</span>}
                            {isManager && rule.visibility === 'manager' && (
                              <span className="ml-2 rounded bg-gray-900 px-1.5 py-0.5 text-[11px] font-medium text-white">tylko kierownictwo</span>
                            )}
                          </p>
                          {rule.body && <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-gray-600">{rule.body}</p>}
                          <p className="mt-1.5 text-xs text-[var(--wd-text-muted)]">
                            {query && <>{topicLabel(rule.topic)} · </>}
                            {rule._count.articles > 0 && <>procedury: {rule._count.articles} · </>}
                            wersja {rule.version}
                          </p>
                        </div>
                        <ValueChip rule={rule} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {total > 0 && viewer.role === 'ADMIN' && (
        <details className="mt-10 text-sm text-gray-500">
          <summary className="cursor-pointer select-none">Import z arkusza</summary>
          <div className="mt-3 max-w-2xl space-y-3">
            <p>Import tylko dodaje brakujące wpisy. Tego, co już jest w aplikacji, nie nadpisuje, więc można go bezpiecznie uruchomić ponownie.</p>
            <ImportButton label="Uzupełnij brakujące wpisy" />
          </div>
        </details>
      )}
    </div>
  )
}
