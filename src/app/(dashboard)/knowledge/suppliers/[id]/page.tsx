import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { isKnowledgeManager } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { SUPPLIER_FIELDS } from '@/lib/knowledge/topics'
import { SupplierFieldForm } from '@/components/knowledge/SupplierForms'
import { cardClass, dateOnly, KnowledgeTabs, ValueChip } from '@/components/knowledge/ui'

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireKnowledgeViewer()
  const isManager = isKnowledgeManager(viewer)
  const { id } = await params
  const [supplier, reviewCount] = await Promise.all([
    prisma.knowledgeSupplier.findUnique({ where: { id }, include: { rules: true } }),
    isManager ? prisma.quizQuestion.count({ where: { status: 'review' } }) : 0,
  ])
  if (!supplier || !supplier.active) notFound()

  return (
    <div className="mx-auto max-w-4xl p-6">
      <KnowledgeTabs active="suppliers" isManager={isManager} reviewCount={reviewCount} />
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-gray-500">
        <Link href="/knowledge/suppliers" className="hover:text-gray-900">Dostawcy</Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-gray-900">{supplier.name}</span>
      </nav>

      <h1 className="text-2xl font-bold text-gray-900">{supplier.name}</h1>
      {supplier.category && <p className="mt-1 text-sm text-gray-600">{supplier.category}</p>}

      <dl className={`${cardClass} mt-6 divide-y divide-[var(--wd-border)]`}>
        {SUPPLIER_FIELDS.map((field) => {
          const rule = supplier.rules.find((candidate) => candidate.supplierField === field.key)
          const empty = !rule || (!rule.body.trim() && rule.value === null)
          return (
            <div key={field.key} className="grid gap-2 px-5 py-4 sm:grid-cols-[13rem_1fr]">
              <dt className="text-sm font-bold text-gray-900">{field.label}</dt>
              <dd className="min-w-0">
                <div className="flex items-start justify-between gap-3">
                  {empty ? (
                    <p className="text-sm italic text-amber-700">Do uzupełnienia</p>
                  ) : (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-gray-800">{rule.body}</p>
                  )}
                  {rule && <ValueChip rule={rule} />}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <SupplierFieldForm
                    key={`${field.key}-${rule?.version ?? 0}`}
                    supplierId={supplier.id}
                    field={field.key}
                    body={rule?.body ?? ''}
                    value={rule?.value ?? null}
                    valueTo={rule?.valueTo ?? null}
                    unit={rule?.unit ?? null}
                    withValue={field.key === 'leadTime'}
                  />
                  {rule && (
                    <Link href={`/knowledge/rules/${rule.id}`} className="text-xs text-[var(--wd-text-muted)] underline-offset-2 hover:text-gray-900 hover:underline">
                      Historia · {rule.updatedByName ?? 'import'}, {dateOnly(rule.updatedAt)}
                    </Link>
                  )}
                </div>
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
