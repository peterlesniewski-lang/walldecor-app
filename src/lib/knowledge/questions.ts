import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Prisma, PrismaClient } from '@/generated/prisma'
import { evaluateExpr, usesRuleValue, type RuleValues } from '@/lib/knowledge/expr'
import { KnowledgeError, type KnowledgeActor } from '@/lib/knowledge/rules'
import { TOPIC_KEYS } from '@/lib/knowledge/topics'

type Tx = Prisma.TransactionClient

export const questionOptionSchema = z.object({ id: z.string().min(1).max(8), text: z.string().trim().min(1).max(600) })

/** What a person (or a suggestion) may set on a question. Links to the rule or procedure are kept separately. */
export const questionContentSchema = z
  .object({
    kind: z.enum(['choice', 'multi', 'numeric']),
    scenario: z.boolean().default(false),
    prompt: z.string().trim().min(8).max(2000),
    options: z.array(questionOptionSchema).max(8).default([]),
    correct: z.array(z.string()).max(8).default([]),
    answerExpr: z.string().trim().max(300).nullish(),
    answerUnit: z.string().trim().max(40).nullish(),
    tolerance: z.number().min(0).max(1_000_000).default(0),
    explanation: z.string().trim().max(2000).nullish(),
  })
  .superRefine((content, ctx) => {
    if (content.kind === 'numeric') {
      if (!content.answerExpr) ctx.addIssue({ code: 'custom', message: 'Pytanie liczbowe wymaga wzoru odpowiedzi.' })
      return
    }
    const ids = new Set(content.options.map((option) => option.id))
    if (content.options.length < 2 || ids.size !== content.options.length) {
      ctx.addIssue({ code: 'custom', message: 'Pytanie wyboru wymaga co najmniej dwóch różnych odpowiedzi.' })
    }
    if (content.correct.some((id) => !ids.has(id))) {
      ctx.addIssue({ code: 'custom', message: 'Poprawna odpowiedź musi być jedną z podanych.' })
    }
    if (content.kind === 'choice' && content.correct.length !== 1) {
      ctx.addIssue({ code: 'custom', message: 'Pytanie jednokrotnego wyboru ma dokładnie jedną poprawną odpowiedź.' })
    }
    if (content.kind === 'multi' && content.correct.length < 1) {
      ctx.addIssue({ code: 'custom', message: 'Zaznacz co najmniej jedną poprawną odpowiedź.' })
    }
  })

export type QuestionContent = z.infer<typeof questionContentSchema>
export type QuestionOption = z.infer<typeof questionOptionSchema>

export const questionTopicSchema = z.enum(TOPIC_KEYS)

export function parseOptions(json: string): QuestionOption[] {
  try {
    const parsed = z.array(questionOptionSchema).safeParse(JSON.parse(json))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

export function parseIds(json: string): string[] {
  try {
    const parsed = z.array(z.string()).safeParse(JSON.parse(json))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}

export function contentOfQuestion(question: {
  kind: string
  scenario: boolean
  prompt: string
  optionsJson: string
  correctJson: string
  answerExpr: string | null
  answerUnit: string | null
  tolerance: number
  explanation: string | null
}): QuestionContent {
  return {
    kind: question.kind as QuestionContent['kind'],
    scenario: question.scenario,
    prompt: question.prompt,
    options: parseOptions(question.optionsJson),
    correct: parseIds(question.correctJson),
    answerExpr: question.answerExpr,
    answerUnit: question.answerUnit,
    tolerance: question.tolerance,
    explanation: question.explanation,
  }
}

export function contentToData(content: QuestionContent) {
  const numeric = content.kind === 'numeric'
  return {
    kind: content.kind,
    scenario: content.scenario,
    prompt: content.prompt,
    optionsJson: JSON.stringify(numeric ? [] : content.options),
    correctJson: JSON.stringify(numeric ? [] : content.correct),
    answerExpr: numeric ? (content.answerExpr ?? null) : null,
    answerUnit: numeric ? content.answerUnit || null : null,
    tolerance: numeric ? content.tolerance : 0,
    explanation: content.explanation || null,
  }
}

/** The correct number for a numeric question, computed now from the linked rule. */
export function expectedNumericAnswer(question: { answerExpr: string | null }, rule: RuleValues | null) {
  if (!question.answerExpr) throw new KnowledgeError('INVALID', 'Pytanie liczbowe nie ma wzoru odpowiedzi.')
  return evaluateExpr(question.answerExpr, rule ?? { value: null, valueTo: null })
}

function assertNumericComputes(content: QuestionContent, rule: RuleValues | null) {
  if (content.kind !== 'numeric') return
  if (usesRuleValue(content.answerExpr) && !rule) {
    throw new KnowledgeError('INVALID', 'Wzór korzysta z wartości zasady, a pytanie nie jest powiązane z zasadą.')
  }
  try {
    expectedNumericAnswer({ answerExpr: content.answerExpr ?? null }, rule)
  } catch (error) {
    throw new KnowledgeError('INVALID', error instanceof Error ? error.message : 'Wzór odpowiedzi jest niepoprawny.')
  }
}

// ─── Procedure steps ─────────────────────────────────────────────────────────

/** Numbered steps under the "Kroki" heading of a procedure, keyed by their number. */
export function parseProcedureSteps(markdown: string): Map<number, string> {
  const steps = new Map<number, string>()
  let inside = false
  for (const line of markdown.split('\n')) {
    const heading = /^#{1,6}\s+(.*)$/.exec(line.trim())
    if (heading) {
      inside = /^kroki\b/i.test(heading[1].trim())
      continue
    }
    if (!inside) continue
    const step = /^\s*(\d+)[.)]\s+(.*)$/.exec(line)
    if (step) steps.set(Number(step[1]), step[2].trim())
  }
  return steps
}

const hash = (text: string) => createHash('sha256').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 24)

/** Fingerprint of what a question was written against: one step, or the whole procedure. */
export function procedureSourceHash(markdown: string, stepNo: number | null) {
  if (stepNo === null) return hash(markdown)
  const step = parseProcedureSteps(markdown).get(stepNo)
  return step === undefined ? 'missing-step' : hash(step)
}

/**
 * After a procedure is edited: questions pointing at a changed step (or, without a step,
 * at the changed procedure) leave the quizzes and wait for a person.
 */
export async function flagQuestionsForArticleChange(
  db: PrismaClient,
  article: { id: string; title: string; content: string },
  previousContent: string,
) {
  return db.$transaction(async (tx) => {
    const questions = await tx.quizQuestion.findMany({ where: { articleId: article.id, status: 'active' } })
    const proposalIds: string[] = []
    for (const question of questions) {
      const current = procedureSourceHash(article.content, question.stepNo)
      if (question.sourceHash === current) continue
      await tx.quizQuestion.update({
        where: { id: question.id },
        data: { status: 'review', reviewReason: 'step_changed' },
      })
      const steps = { before: parseProcedureSteps(previousContent), after: parseProcedureSteps(article.content) }
      const proposal = await tx.quizQuestionProposal.create({
        data: {
          questionId: question.id,
          reason: 'step_changed',
          contextJson: JSON.stringify({
            procedure: article.title,
            stepNo: question.stepNo,
            before: question.stepNo === null ? previousContent.slice(0, 6000) : (steps.before.get(question.stepNo) ?? null),
            after: question.stepNo === null ? article.content.slice(0, 6000) : (steps.after.get(question.stepNo) ?? null),
          }),
        },
      })
      proposalIds.push(proposal.id)
    }
    return proposalIds
  })
}

// ─── Saving and approving ────────────────────────────────────────────────────

export interface QuestionLinkInput {
  topic: string
  ruleId: string | null
  articleId: string | null
  stepNo: number | null
}

async function resolveLink(tx: Tx, link: QuestionLinkInput) {
  if (!link.ruleId && !link.articleId) {
    throw new KnowledgeError('INVALID', 'Pytanie musi wskazywać zasadę albo procedurę.')
  }
  const rule = link.ruleId ? await tx.knowledgeRule.findUnique({ where: { id: link.ruleId } }) : null
  if (link.ruleId && !rule) throw new KnowledgeError('NOT_FOUND', 'Nie ma takiej zasady.')
  const article = link.articleId ? await tx.article.findUnique({ where: { id: link.articleId } }) : null
  if (link.articleId && !article) throw new KnowledgeError('NOT_FOUND', 'Nie ma takiej procedury.')
  if (article && link.stepNo !== null && !parseProcedureSteps(article.content).has(link.stepNo)) {
    throw new KnowledgeError('INVALID', `Procedura nie ma kroku ${link.stepNo}.`)
  }
  return {
    rule,
    sourceHash: article ? procedureSourceHash(article.content, link.stepNo) : null,
  }
}

/** A person writes a new question; it is active at once because a person wrote it. */
export async function createQuestion(
  db: PrismaClient,
  input: { key: string; content: QuestionContent; link: QuestionLinkInput },
  actor: KnowledgeActor,
) {
  return db.$transaction(async (tx) => {
    const { rule, sourceHash } = await resolveLink(tx, input.link)
    assertNumericComputes(input.content, rule)
    return tx.quizQuestion.create({
      data: {
        key: input.key,
        topic: input.link.topic,
        ...contentToData(input.content),
        ruleId: input.link.ruleId,
        articleId: input.link.articleId,
        stepNo: input.link.articleId ? input.link.stepNo : null,
        sourceHash,
        status: 'active',
        approvedById: actor.id,
        approvedByName: actor.name,
        approvedAt: new Date(),
      },
    })
  })
}

/**
 * The only way a question (re)enters the quizzes: a person approves it, optionally with new
 * wording (their own edit or an accepted suggestion). Open suggestions are closed.
 */
export async function approveQuestion(
  db: PrismaClient,
  input: { questionId: string; content?: QuestionContent; proposalId?: string | null },
  actor: KnowledgeActor,
) {
  return db.$transaction(async (tx) => {
    const question = await tx.quizQuestion.findUnique({ where: { id: input.questionId }, include: { rule: true, article: true } })
    if (!question) throw new KnowledgeError('NOT_FOUND', 'Nie ma takiego pytania.')
    const content = input.content ?? contentOfQuestion(question)
    assertNumericComputes(content, question.rule)

    const updated = await tx.quizQuestion.update({
      where: { id: question.id },
      data: {
        ...contentToData(content),
        status: 'active',
        reviewReason: null,
        version: input.content ? question.version + 1 : question.version,
        sourceHash: question.article ? procedureSourceHash(question.article.content, question.stepNo) : null,
        approvedById: actor.id,
        approvedByName: actor.name,
        approvedAt: new Date(),
      },
    })
    const decided = { decidedById: actor.id, decidedByName: actor.name, decidedAt: new Date() }
    if (input.proposalId) {
      await tx.quizQuestionProposal.updateMany({
        where: { id: input.proposalId, questionId: question.id },
        data: { status: 'approved', ...decided },
      })
    }
    await tx.quizQuestionProposal.updateMany({
      where: { questionId: question.id, status: { in: ['pending', 'ready', 'failed'] } },
      data: { status: 'rejected', ...decided },
    })
    // People told about the rule change get this question as their control question.
    if (question.ruleId) {
      await tx.knowledgeChangeNotice.updateMany({
        where: { ruleId: question.ruleId, status: 'pending', questionId: null },
        data: { questionId: question.id },
      })
    }
    return updated
  })
}

export async function retireQuestion(db: PrismaClient, questionId: string, actor: KnowledgeActor) {
  return db.$transaction(async (tx) => {
    await tx.quizQuestionProposal.updateMany({
      where: { questionId, status: { in: ['pending', 'ready', 'failed'] } },
      data: { status: 'rejected', decidedById: actor.id, decidedByName: actor.name, decidedAt: new Date() },
    })
    return tx.quizQuestion.update({ where: { id: questionId }, data: { status: 'retired', reviewReason: null } })
  })
}

export async function rejectProposal(db: PrismaClient, proposalId: string, actor: KnowledgeActor) {
  return db.quizQuestionProposal.update({
    where: { id: proposalId },
    data: { status: 'rejected', decidedById: actor.id, decidedByName: actor.name, decidedAt: new Date() },
  })
}
