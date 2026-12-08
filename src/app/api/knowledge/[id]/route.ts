import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { updateArticle, deleteArticle } from '@/lib/wikipedia/actions'
import { ArticleUpdateSchema } from '@/lib/validations/wikipedia'
import { after } from 'next/server'
import { prisma } from '@/lib/prisma'
import { recordArticleChange } from '@/lib/knowledge/articles'
import { generateProposals, proposalsEnabled } from '@/lib/knowledge/proposals'

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!['ADMIN', 'MANAGER'].includes(session.user.role ?? '')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  const parsed = ArticleUpdateSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 })
  }

  const before = await prisma.article.findUnique({ where: { id }, select: { id: true, title: true, content: true } })
  const article = await updateArticle(id, parsed.data)
  if (before) {
    // Knowledge base: keep the previous wording and take questions about changed steps out of quizzes.
    const actor = { id: session.user.id, name: session.user.name ?? session.user.username ?? 'Użytkownik', role: session.user.role }
    const proposalIds = await recordArticleChange(prisma, before, article, actor)
    if (proposalIds.length > 0 && proposalsEnabled()) after(() => generateProposals(prisma, proposalIds))
  }
  return NextResponse.json(article)
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!['ADMIN', 'MANAGER'].includes(session.user.role ?? '')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  await deleteArticle(id)
  return NextResponse.json({ ok: true })
}
