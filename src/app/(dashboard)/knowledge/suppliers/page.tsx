import Link from 'next/link'
import { Truck } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { isKnowledgeManager } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { SUPPLIER_FIELDS } from '@/lib/knowledge/topics'
import { AddSupplierForm } from '@/components/knowledge/SupplierForms'
import { cardClass, KnowledgeTabs, MONO, PageHeader, ValueChip } from '@/components/knowledge/ui'

export default async function SuppliersPage() {
  const viewer = await requireKnowledgeViewer()
  const isManager = isKnowledgeManager(viewer)
  const [suppliers, reviewCount] = await Promise.all([
    prisma.knowledgeSupplier.findMany({
      where: { active: true },
      orderBy: [{ order: 'asc' }, { name: 'asc' }],
      include: { rules: { where: { status: 'active' }, select: { supplierField: true, body: true, value: true, valueTo: true, unit: true } } },
    }),
    isManager ? prisma.quizQuestion.count({ where: { status: 'review' } }) : 0,
  ])
  const filledOf = (rules: { body: string; value: number | null }[]) => rules.filter((rule) => rule.body.trim() || rule.value !== null).length
  const incomplete = suppliers.filter((supplier) => filledOf(supplier.rules) < SUPPLIER_FIELDS.length).length

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader icon={<Truck />} title="Dostawcy" subtitle="Jak sprawdzić dostępność, złożyć zamówienie, ile się czeka, jak zamówić próbki i zgłosić reklamację.">
        {isManager && <AddSupplierForm />}
      </PageHeader>
      <KnowledgeTabs active="suppliers" isManager={isManager} reviewCount={reviewCount} />

      {suppliers.length === 0 ? (
        <p className={`${cardClass} px-4 py-10 text-center text-sm text-gray-500`}>Lista dostawców jest pusta. Wczytuje ją import w zakładce Zasady.</p>
      ) : (
        <>
          {incomplete > 0 && (
            <p className="mb-4 text-sm text-[var(--wd-text-muted)]">
              Niepełne karty: <span className={MONO}>{incomplete}</span> z <span className={MONO}>{suppliers.length}</span>. Braki może uzupełnić każdy pracownik salonu, zmiany zapisują się w historii.
            </p>
          )}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {suppliers.map((supplier) => {
              const filled = filledOf(supplier.rules)
              const leadTime = supplier.rules.find((rule) => rule.supplierField === 'leadTime')
              return (
                <li key={supplier.id}>
                  <Link href={`/knowledge/suppliers/${supplier.id}`} className={`${cardClass} flex h-full flex-col gap-2 p-4 transition-colors hover:border-gray-900`}>
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-bold leading-snug text-gray-900">{supplier.name}</p>
                      {leadTime && <ValueChip rule={leadTime} />}
                    </div>
                    {supplier.category && <p className="line-clamp-2 text-sm text-gray-600">{supplier.category}</p>}
                    <div className="mt-auto flex items-center gap-2 pt-2">
                      <div className="flex gap-0.5" aria-hidden>
                        {SUPPLIER_FIELDS.map((field, index) => (
                          <span key={field.key} className={`h-1.5 w-5 rounded-full ${index < filled ? 'bg-gray-900' : 'bg-[var(--wd-border)]'}`} />
                        ))}
                      </div>
                      <span className={`${MONO} text-xs text-[var(--wd-text-muted)]`}>{filled}/{SUPPLIER_FIELDS.length}</span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
