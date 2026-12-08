import { getServerSession } from 'next-auth'
import { notFound, redirect } from 'next/navigation'
import { BookOpen } from 'lucide-react'
import { authOptions } from '@/lib/auth'
import { getArticles } from '@/lib/wikipedia/actions'
import { ArticleList } from '@/components/wikipedia/ArticleList'
import { KnowledgeTabs } from '@/components/knowledge/ui'
import { CATEGORIES } from '@/lib/validations/wikipedia'
import { prisma } from '@/lib/prisma'

export default async function KnowledgePage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  // Keep the generic Wiki sealed for installers independently of proxy rules.
  // Their least-privilege operational knowledge lives under /installations.
  if (session.user.role === 'INSTALLER') notFound()

  const role = session.user.role as 'ADMIN' | 'MANAGER' | 'EMPLOYEE'
  const isManager = role === 'ADMIN' || role === 'MANAGER'

  // A link such as /knowledge?category=customer-service opens the list on that category.
  const { category } = await searchParams
  const initialCategory = (CATEGORIES as readonly string[]).includes(category ?? '') ? (category as (typeof CATEGORIES)[number]) : undefined
  const [articles, reviewCount] = await Promise.all([
    getArticles(initialCategory ? { category: initialCategory } : {}, role, session.user.id),
    isManager ? prisma.quizQuestion.count({ where: { status: 'review' } }) : 0,
  ])

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-gray-900">
          <BookOpen className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900">Business Wikipedia</h1>
          <p className="text-sm text-gray-500">Encyklopedia wiedzy biznesowej dla właściciela i zespołu</p>
        </div>
      </div>

      <KnowledgeTabs active="articles" isManager={isManager} reviewCount={reviewCount} />

      <ArticleList initialArticles={articles} isManager={isManager} initialCategory={initialCategory ?? 'all'} />
    </div>
  )
}
