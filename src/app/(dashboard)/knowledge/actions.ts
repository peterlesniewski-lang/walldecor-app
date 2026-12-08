'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { importCustomerServiceKnowledge, type ImportReport } from '@/lib/knowledge/import'
import { generateProposal, generateProposals, proposalsEnabled } from '@/lib/knowledge/proposals'
import {
  approveQuestion,
  createQuestion,
  parseProcedureSteps,
  questionContentSchema,
  questionTopicSchema,
  rejectProposal,
  retireQuestion,
} from '@/lib/knowledge/questions'
import {
  createRule,
  isKnowledgeManager,
  KnowledgeError,
  saveSupplierField,
  slugify,
  updateRule,
  type KnowledgeActor,
  type RuleChangeResult,
} from '@/lib/knowledge/rules'
import { getKnowledgeActor } from '@/lib/knowledge/session'
import { SUPPLIER_FIELD_KEYS } from '@/lib/knowledge/topics'

type Failure = { error: string }

function failure(error: unknown): Failure {
  if (error instanceof KnowledgeError) return { error: error.message }
  if ((error as { code?: string }).code === 'P2002') return { error: 'Taki wpis już istnieje.' }
  console.error('[knowledge] action failed', error)
  return { error: 'Zapis się nie powiódł. Odśwież stronę i spróbuj ponownie.' }
}

const invalid = (issues: z.ZodError): Failure => ({ error: issues.issues[0]?.message || 'Popraw dane w formularzu.' })

async function requireActor(level: 'viewer' | 'manager' | 'admin'): Promise<KnowledgeActor | Failure> {
  const actor = await getKnowledgeActor()
  if (!actor) return { error: 'Zaloguj się ponownie.' }
  if (level === 'manager' && !isKnowledgeManager(actor)) return { error: 'Zasady może zmieniać kierownik lub właściciel.' }
  if (level === 'admin' && actor.role !== 'ADMIN') return { error: 'To może zrobić tylko właściciel.' }
  return actor
}

/** Suggestions are prepared after the response is sent, so saving a rule never waits for the model. */
function scheduleProposals(proposalIds: string[]) {
  if (proposalIds.length === 0 || !proposalsEnabled()) return
  after(async () => {
    await generateProposals(prisma, proposalIds)
    revalidatePath('/knowledge/questions')
  })
}

function refreshKnowledge() {
  revalidatePath('/knowledge', 'layout')
  revalidatePath('/training', 'layout')
}

// ─── Rules ───────────────────────────────────────────────────────────────────

const amount = z.number({ message: 'Wartość musi być liczbą.' }).finite().nullable()

const ruleSchema = z.object({
  id: z.string().min(1).nullish(),
  topic: questionTopicSchema,
  title: z.string().trim().min(3, 'Temat zasady jest za krótki.').max(200),
  body: z.string().trim().max(8000),
  value: amount,
  valueTo: amount,
  unit: z.string().trim().max(40).nullable(),
  source: z.string().trim().max(300).nullable(),
  visibility: z.enum(['public', 'manager']),
  status: z.enum(['active', 'archived']),
  articleIds: z.array(z.string()).max(60),
  minor: z.boolean(),
  changeNote: z.string().trim().max(300).nullable(),
})

export type RuleSaveResult = { ok: true; ruleId: string; change: RuleChangeResult | null; proposalsPlanned: boolean } | Failure

export async function saveRuleAction(input: unknown): Promise<RuleSaveResult> {
  const actor = await requireActor('manager')
  if ('error' in actor) return actor
  const parsed = ruleSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { id, minor, changeNote, ...data } = parsed.data
  try {
    if (!id) {
      const base = slugify(data.title) || 'zasada'
      const taken = await prisma.knowledgeRule.findUnique({ where: { key: base }, select: { id: true } })
      const rule = await createRule(prisma, { ...data, key: taken ? `${base}-${randomUUID().slice(0, 6)}` : base }, actor)
      refreshKnowledge()
      return { ok: true, ruleId: rule.id, change: null, proposalsPlanned: false }
    }
    const change = await updateRule(prisma, id, { ...data, minor, changeNote }, actor)
    scheduleProposals(change.proposalIds)
    refreshKnowledge()
    return { ok: true, ruleId: id, change, proposalsPlanned: change.proposalIds.length > 0 && proposalsEnabled() }
  } catch (error) {
    return failure(error)
  }
}

// ─── Suppliers ───────────────────────────────────────────────────────────────

const supplierFieldSchema = z.object({
  supplierId: z.string().min(1),
  field: z.enum(SUPPLIER_FIELD_KEYS),
  body: z.string().trim().max(4000),
  value: amount,
  valueTo: amount,
  unit: z.string().trim().max(40).nullable(),
})

/** Supplier data is filled in by salon staff as part of their training, so every knowledge reader may save it. */
export async function saveSupplierFieldAction(input: unknown): Promise<{ ok: true } | Failure> {
  const actor = await requireActor('viewer')
  if ('error' in actor) return actor
  const parsed = supplierFieldSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const result = await saveSupplierField(prisma, parsed.data, actor)
    if ('proposalIds' in result) scheduleProposals(result.proposalIds)
    refreshKnowledge()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Podaj nazwę dostawcy.').max(120),
  category: z.string().trim().max(200),
})

export async function createSupplierAction(input: unknown): Promise<{ ok: true; supplierId: string } | Failure> {
  const actor = await requireActor('manager')
  if ('error' in actor) return actor
  const parsed = supplierSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const last = await prisma.knowledgeSupplier.aggregate({ _max: { order: true } })
    const supplier = await prisma.knowledgeSupplier.create({ data: { ...parsed.data, order: (last._max.order ?? 0) + 1 } })
    refreshKnowledge()
    return { ok: true, supplierId: supplier.id }
  } catch (error) {
    return failure(error)
  }
}

// ─── Import ──────────────────────────────────────────────────────────────────

/** Create-only: fills in what is missing and never overwrites what was edited in the app. */
export async function importKnowledgeAction(): Promise<{ ok: true; report: ImportReport } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  try {
    const report = await importCustomerServiceKnowledge(prisma, actor)
    refreshKnowledge()
    revalidatePath('/operations/procedures')
    return { ok: true, report }
  } catch (error) {
    return failure(error)
  }
}

// ─── Questions ───────────────────────────────────────────────────────────────
// Only the owner (ADMIN) decides what enters the quizzes.

const approveSchema = z.object({
  questionId: z.string().min(1),
  proposalId: z.string().min(1).nullish(),
  content: questionContentSchema.optional(),
})

export async function approveQuestionAction(input: unknown): Promise<{ ok: true } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  const parsed = approveSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    await approveQuestion(prisma, parsed.data, actor)
    refreshKnowledge()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

/**
 * Approves, with their current wording, questions that wait only because they came from the
 * import. Questions waiting after a rule or step change are skipped: each needs a look.
 */
export async function bulkApproveImportedAction(input: unknown): Promise<{ ok: true; approved: number; skipped: number } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  const parsed = z.object({ questionIds: z.array(z.string().min(1)).min(1).max(400) }).safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const eligible = await prisma.quizQuestion.findMany({
      where: { id: { in: parsed.data.questionIds }, status: 'review', reviewReason: 'import' },
      select: { id: true },
    })
    let approved = 0
    for (const { id } of eligible) {
      try {
        await approveQuestion(prisma, { questionId: id }, actor)
        approved += 1
      } catch (error) {
        if (!(error instanceof KnowledgeError)) throw error
      }
    }
    refreshKnowledge()
    return { ok: true, approved, skipped: parsed.data.questionIds.length - approved }
  } catch (error) {
    return failure(error)
  }
}

export async function retireQuestionAction(questionId: string): Promise<{ ok: true } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  try {
    await retireQuestion(prisma, questionId, actor)
    refreshKnowledge()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

export async function rejectProposalAction(proposalId: string): Promise<{ ok: true } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  try {
    await rejectProposal(prisma, proposalId, actor)
    refreshKnowledge()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

/** Asks for a (new) suggestion for a question that waits for review. The question itself is not touched. */
export async function requestProposalAction(questionId: string): Promise<{ ok: true } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  if (!proposalsEnabled()) return { error: 'Propozycje są wyłączone: w ustawieniach serwera brakuje klucza ANTHROPIC_API_KEY.' }
  try {
    const question = await prisma.quizQuestion.findUnique({
      where: { id: questionId },
      include: {
        rule: { include: { versions: { orderBy: { version: 'desc' }, take: 2 } } },
        article: { select: { title: true, content: true } },
        proposals: { where: { status: { in: ['pending', 'failed'] } }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    })
    if (!question) return { error: 'Nie ma takiego pytania.' }
    if (question.status !== 'review') return { error: 'Propozycję można przygotować tylko dla pytania, które czeka na sprawdzenie.' }

    let proposalId = question.proposals[0]?.id
    if (!proposalId) {
      await prisma.quizQuestionProposal.updateMany({
        where: { questionId, status: 'ready' },
        data: { status: 'rejected', decidedById: actor.id, decidedByName: actor.name, decidedAt: new Date() },
      })
      const snapshot = (rule: { title: string; body: string; value: number | null; valueTo: number | null; unit: string | null }) => ({
        title: rule.title,
        body: rule.body,
        value: rule.value,
        valueTo: rule.valueTo,
        unit: rule.unit,
      })
      const step = question.article && question.stepNo !== null ? (parseProcedureSteps(question.article.content).get(question.stepNo) ?? null) : null
      const context = question.rule
        ? { before: snapshot(question.rule.versions[1] ?? question.rule), after: snapshot(question.rule) }
        : { procedure: question.article?.title ?? '', stepNo: question.stepNo, before: step, after: step ?? question.article?.content.slice(0, 6000) ?? null }
      const created = await prisma.quizQuestionProposal.create({
        data: { questionId, reason: question.rule ? 'rule_changed' : 'step_changed', contextJson: JSON.stringify(context) },
      })
      proposalId = created.id
    }
    const outcome = await generateProposal(prisma, proposalId)
    refreshKnowledge()
    if (outcome === 'failed') {
      const failed = await prisma.quizQuestionProposal.findUnique({ where: { id: proposalId }, select: { aiError: true } })
      return { error: failed?.aiError ?? 'Nie udało się przygotować propozycji.' }
    }
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

const newQuestionSchema = z.object({
  topic: questionTopicSchema,
  ruleId: z.string().min(1).nullable(),
  articleId: z.string().min(1).nullable(),
  stepNo: z.number().int().min(1).max(99).nullable(),
  content: questionContentSchema,
})

export async function createQuestionAction(input: unknown): Promise<{ ok: true } | Failure> {
  const actor = await requireActor('admin')
  if ('error' in actor) return actor
  const parsed = newQuestionSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  const { content, ...link } = parsed.data
  try {
    await createQuestion(prisma, { key: `q-${randomUUID().slice(0, 10)}`, content, link }, actor)
    refreshKnowledge()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}
