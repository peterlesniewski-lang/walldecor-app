import type { Prisma, PrismaClient } from '@/generated/prisma'
import { evaluateExpr, formatRuleValue, usesRuleValue } from '@/lib/knowledge/expr'
import type { SupplierFieldKey } from '@/lib/knowledge/topics'

export type KnowledgeActor = { id: string; name: string; role: string }
type Tx = Prisma.TransactionClient

export class KnowledgeError extends Error {
  constructor(readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'INVALID' | 'CONFLICT', message: string) {
    super(message)
    this.name = 'KnowledgeError'
  }
}

export const isKnowledgeManager = (actor: { role: string }) => actor.role === 'ADMIN' || actor.role === 'MANAGER'

/** EMPLOYEE sees public rules only; INSTALLER sees nothing (same boundary as the Wiki). */
export function ruleVisibilityWhere(viewer: { role: string }): Prisma.KnowledgeRuleWhereInput | null {
  if (isKnowledgeManager(viewer)) return {}
  if (viewer.role === 'EMPLOYEE') return { visibility: 'public', status: 'active' }
  return null
}

export interface RuleContent {
  title: string
  body: string
  value: number | null
  valueTo: number | null
  unit: string | null
}

export interface RuleCreateInput extends RuleContent {
  key: string
  topic: string
  source?: string | null
  visibility?: string
  supplierId?: string | null
  supplierField?: string | null
  articleIds?: string[]
}

export interface RuleUpdateInput extends Partial<RuleContent> {
  topic?: string
  source?: string | null
  visibility?: string
  status?: string
  articleIds?: string[]
  /** A typo-level correction: saved to history, but questions stay in quizzes and nobody is notified. */
  minor?: boolean
  changeNote?: string | null
}

export interface RuleChangeResult {
  ruleId: string
  version: number
  contentChanged: boolean
  /** Numeric questions whose correct answer now follows the new value. */
  autoUpdatedQuestions: number
  /** Questions taken out of quizzes and waiting for a person. */
  questionsSentToReview: number
  proposalIds: string[]
  noticedUsers: number
}

const CONTENT_FIELDS = ['title', 'body', 'value', 'valueTo', 'unit'] as const

function normalizeContent(content: RuleContent): RuleContent {
  const value = content.value ?? null
  return {
    title: content.title.trim(),
    body: content.body.trim(),
    value,
    // A range needs its lower bound.
    valueTo: value === null ? null : (content.valueTo ?? null),
    unit: value === null ? null : content.unit?.trim() || null,
  }
}

function assertContent(content: RuleContent) {
  if (content.title.length < 3) throw new KnowledgeError('INVALID', 'Temat zasady jest za krótki.')
  if (content.valueTo !== null && content.value !== null && content.valueTo < content.value) {
    throw new KnowledgeError('INVALID', 'Górna granica zakresu nie może być mniejsza od dolnej.')
  }
}

export async function createRule(db: PrismaClient, input: RuleCreateInput, actor: KnowledgeActor) {
  const content = normalizeContent(input)
  assertContent(content)
  return db.$transaction(async (tx) => {
    const rule = await tx.knowledgeRule.create({
      data: {
        key: input.key,
        topic: input.topic,
        ...content,
        source: input.source?.trim() || null,
        visibility: input.visibility ?? 'public',
        supplierId: input.supplierId ?? null,
        supplierField: input.supplierField ?? null,
        updatedById: actor.id,
        updatedByName: actor.name,
        articles: input.articleIds?.length
          ? { create: [...new Set(input.articleIds)].map((articleId) => ({ articleId })) }
          : undefined,
      },
    })
    await tx.knowledgeRuleVersion.create({
      data: { ruleId: rule.id, version: 1, ...content, authorId: actor.id, authorName: actor.name },
    })
    return rule
  })
}

export async function updateRule(
  db: PrismaClient,
  ruleId: string,
  input: RuleUpdateInput,
  actor: KnowledgeActor,
): Promise<RuleChangeResult> {
  return db.$transaction(async (tx) => {
    const before = await tx.knowledgeRule.findUnique({ where: { id: ruleId } })
    if (!before) throw new KnowledgeError('NOT_FOUND', 'Nie ma takiej zasady.')

    const after = normalizeContent({
      title: input.title ?? before.title,
      body: input.body ?? before.body,
      value: input.value === undefined ? before.value : input.value,
      valueTo: input.valueTo === undefined ? before.valueTo : input.valueTo,
      unit: input.unit === undefined ? before.unit : input.unit,
    })
    assertContent(after)
    const contentChanged = CONTENT_FIELDS.some((field) => before[field] !== after[field])
    const version = contentChanged ? before.version + 1 : before.version

    await tx.knowledgeRule.update({
      where: { id: ruleId },
      data: {
        ...after,
        topic: input.topic ?? before.topic,
        source: input.source === undefined ? before.source : input.source?.trim() || null,
        visibility: input.visibility ?? before.visibility,
        status: input.status ?? before.status,
        version,
        ...(contentChanged ? { updatedById: actor.id, updatedByName: actor.name } : {}),
      },
    })

    if (input.articleIds) {
      await tx.knowledgeRuleArticle.deleteMany({ where: { ruleId } })
      for (const articleId of new Set(input.articleIds)) {
        await tx.knowledgeRuleArticle.create({ data: { ruleId, articleId } })
      }
    }

    const result: RuleChangeResult = {
      ruleId,
      version,
      contentChanged,
      autoUpdatedQuestions: 0,
      questionsSentToReview: 0,
      proposalIds: [],
      noticedUsers: 0,
    }
    if (!contentChanged) return result

    await tx.knowledgeRuleVersion.create({
      data: {
        ruleId,
        version,
        ...after,
        changeNote: input.changeNote?.trim() || (input.minor ? 'Drobna poprawka' : null),
        authorId: actor.id,
        authorName: actor.name,
      },
    })
    if (input.minor) return result

    const impact = await applyRuleChangeToQuestions(tx, ruleId, before, after)
    result.autoUpdatedQuestions = impact.autoUpdated.length
    result.questionsSentToReview = impact.proposalIds.length
    result.proposalIds = impact.proposalIds
    result.noticedUsers = await notifyPeopleWhoPassedTopic(tx, {
      ruleId,
      topic: input.topic ?? before.topic,
      version,
      before,
      after,
      controlQuestionId: impact.autoUpdated[0] ?? null,
    })
    return result
  })
}

/**
 * Numeric questions derived from the rule's value keep running with the new answer.
 * Every other question about the rule leaves the quizzes until a person approves its wording.
 */
async function applyRuleChangeToQuestions(tx: Tx, ruleId: string, before: RuleContent, after: RuleContent) {
  const questions = await tx.quizQuestion.findMany({
    where: { ruleId, status: { in: ['active', 'review'] } },
    orderBy: { key: 'asc' },
  })
  const autoUpdated: string[] = []
  const proposalIds: string[] = []
  const context = JSON.stringify({ before, after })

  for (const question of questions) {
    if (question.status === 'active' && followsRuleValue(question, before, after)) {
      autoUpdated.push(question.id)
      continue
    }
    await tx.quizQuestion.update({
      where: { id: question.id },
      data: { status: 'review', reviewReason: question.status === 'review' ? question.reviewReason : 'rule_changed' },
    })
    // An older, undecided suggestion describes a rule that no longer exists.
    await tx.quizQuestionProposal.updateMany({
      where: { questionId: question.id, status: { in: ['pending', 'ready', 'failed'] } },
      data: { status: 'rejected', aiError: 'Zastąpiona: zasada zmieniła się ponownie.' },
    })
    const proposal = await tx.quizQuestionProposal.create({
      data: { questionId: question.id, reason: 'rule_changed', contextJson: context },
    })
    proposalIds.push(proposal.id)
  }
  return { autoUpdated, proposalIds }
}

function followsRuleValue(
  question: { kind: string; answerExpr: string | null },
  before: RuleContent,
  after: RuleContent,
) {
  if (question.kind !== 'numeric' || !usesRuleValue(question.answerExpr)) return false
  // A different unit changes what the question asks, not only the number.
  if (before.unit !== after.unit) return false
  try {
    evaluateExpr(question.answerExpr!, after)
    return true
  } catch {
    return false
  }
}

async function notifyPeopleWhoPassedTopic(
  tx: Tx,
  change: {
    ruleId: string
    topic: string
    version: number
    before: RuleContent
    after: RuleContent
    controlQuestionId: string | null
  },
) {
  const quizzes = await tx.quiz.findMany({ select: { id: true, topics: true } })
  const quizIds = quizzes.filter((quiz) => parseStringArray(quiz.topics).includes(change.topic)).map((quiz) => quiz.id)
  if (quizIds.length === 0) return 0

  const passed = await tx.quizAttempt.findMany({
    where: { quizId: { in: quizIds }, passed: true },
    distinct: ['userId'],
    select: { userId: true },
  })
  const was = formatRuleValue(change.before)
  const is = formatRuleValue(change.after)
  const message = was && is && was !== is ? `Było: ${was}. Jest: ${is}.` : 'Treść zasady została zmieniona.'

  for (const { userId } of passed) {
    await tx.knowledgeChangeNotice.upsert({
      where: { userId_ruleId_ruleVersion: { userId, ruleId: change.ruleId, ruleVersion: change.version } },
      update: {},
      create: { userId, ruleId: change.ruleId, ruleVersion: change.version, questionId: change.controlQuestionId },
    })
    await tx.notification.create({
      data: {
        userId,
        type: 'knowledge_rule_changed',
        title: `Zmiana zasady: ${change.after.title}`,
        message,
        link: '/training',
      },
    })
  }
  return passed.length
}

export function parseStringArray(json: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(json ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

// ─── Suppliers ───────────────────────────────────────────────────────────────

export function supplierRuleKey(supplierName: string, field: string) {
  return `dostawca-${slugify(supplierName)}-${field.toLowerCase()}`
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

/**
 * Supplier data is a set of rules grouped by supplier, so it has the same history and can feed
 * numeric questions. Salon staff may fill it in (onboarding task), hence no manager check here:
 * the caller decides who may call it.
 */
export async function saveSupplierField(
  db: PrismaClient,
  input: { supplierId: string; field: SupplierFieldKey; body: string; value: number | null; valueTo: number | null; unit: string | null },
  actor: KnowledgeActor,
): Promise<RuleChangeResult | { ruleId: string; created: true }> {
  const supplier = await db.knowledgeSupplier.findUnique({ where: { id: input.supplierId } })
  if (!supplier) throw new KnowledgeError('NOT_FOUND', 'Nie ma takiego dostawcy.')
  const existing = await db.knowledgeRule.findUnique({
    where: { supplierId_supplierField: { supplierId: supplier.id, supplierField: input.field } },
  })
  const content = { body: input.body, value: input.value, valueTo: input.valueTo, unit: input.unit }
  if (existing) return updateRule(db, existing.id, content, actor)

  const rule = await createRule(
    db,
    {
      key: supplierRuleKey(supplier.name, input.field),
      topic: 'dostawcy',
      title: `${supplier.name}: ${SUPPLIER_TITLES[input.field]}`,
      ...content,
      source: 'Uzupełnione w aplikacji',
      supplierId: supplier.id,
      supplierField: input.field,
    },
    actor,
  )
  return { ruleId: rule.id, created: true }
}

export const SUPPLIER_TITLES: Record<SupplierFieldKey, string> = {
  availability: 'dostępność',
  ordering: 'zamówienie',
  leadTime: 'termin dostawy',
  samples: 'próbki',
  complaint: 'reklamacja',
  contact: 'kontakt',
}
