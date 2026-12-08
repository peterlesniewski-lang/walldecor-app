import type { PrismaClient } from '@/generated/prisma'
import { flagQuestionsForArticleChange } from '@/lib/knowledge/questions'
import type { KnowledgeActor } from '@/lib/knowledge/rules'

type ArticleState = { id: string; title: string; content: string }

/**
 * Called after an article or procedure was edited: keeps the previous wording (author, date)
 * and takes questions written against a changed step out of the quizzes.
 * Returns the ids of the review suggestions to prepare.
 */
export async function recordArticleChange(db: PrismaClient, before: ArticleState, after: ArticleState, actor: KnowledgeActor) {
  if (before.title === after.title && before.content === after.content) return []
  await db.articleVersion.create({
    data: { articleId: before.id, title: before.title, content: before.content, authorId: actor.id, authorName: actor.name },
  })
  if (before.content === after.content) return []
  return flagQuestionsForArticleChange(db, after, before.content)
}
