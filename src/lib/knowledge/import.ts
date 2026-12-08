import type { PrismaClient } from '@/generated/prisma'
import { usesRuleValue } from '@/lib/knowledge/expr'
import { contentToData, procedureSourceHash, questionContentSchema, type QuestionContent } from '@/lib/knowledge/questions'
import { slugify, supplierRuleKey, SUPPLIER_TITLES, type KnowledgeActor } from '@/lib/knowledge/rules'
import { SEED_QUESTIONS, type SeedQuestion } from '@/lib/knowledge/seed-data/questions'
import { SEED_QUIZZES, SEED_STEPS, TRAINING_PLAN } from '@/lib/knowledge/seed-data/plan'
import { SEED_RULES, SUPPLIER_LEAD_TIMES } from '@/lib/knowledge/seed-data/rules'
import sheet from '@/lib/knowledge/seed-data/sheet.json'
import { CUSTOMER_SERVICE_CATEGORY, SUPPLIER_FIELD_KEYS, type SupplierFieldKey } from '@/lib/knowledge/topics'

export interface CaseType {
  no: number
  title: string
  before: string
  steps: string
  template: string
  escalation: string
}

type SheetSupplier = { name: string; category: string } & Record<SupplierFieldKey, string>

export const CASE_TYPES = sheet.caseTypes as CaseType[]
export const SHEET_SUPPLIERS = sheet.suppliers as SheetSupplier[]

export const TEMPLATE_HEADING = 'Szablon odpowiedzi'

export function caseTypeSlug(caseType: Pick<CaseType, 'no' | 'title'>) {
  return `ok-${String(caseType.no).padStart(2, '0')}-${slugify(caseType.title)}`.slice(0, 120).replace(/-+$/, '')
}

/**
 * A case type as a procedure article. The reply template is a blockquote with hard line breaks,
 * so it reads well in the normal viewer and can be turned back into plain text for copying.
 */
export function caseTypeMarkdown(caseType: CaseType) {
  const lines = caseType.steps.split('\n').map((line) => line.trim()).filter(Boolean)
  const steps = lines.filter((line) => /^\d+\.\s/.test(line))
  const notes = lines.filter((line) => !/^\d+\.\s/.test(line))
  const template = caseType.template
    .split('\n')
    .map((line) => (line.trim() ? `> ${line.trim()}  ` : '>'))
    .join('\n')
  return [
    '## Co ustalić, zanim odpowiesz',
    caseType.before,
    '## Kroki',
    steps.join('\n'),
    ...(notes.length ? [notes.join('\n\n')] : []),
    `## ${TEMPLATE_HEADING}`,
    template,
    '## Kiedy do Piotra lub kierownika',
    caseType.escalation,
  ].join('\n\n')
}

/** Plain text of the reply template inside a procedure, or null when it has none. */
export function extractReplyTemplate(markdown: string): string | null {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => new RegExp(`^#{1,6}\\s+${TEMPLATE_HEADING}\\s*$`, 'i').test(line.trim()))
  if (start === -1) return null
  const body: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line.trim())) break
    body.push(line.replace(/^\s*>\s?/, '').trimEnd())
  }
  const text = body.join('\n').trim()
  return text || null
}

/** Splits "NMC (Noël & Marquet)" into the name used in the app and the note kept with the category. */
export function supplierIdentity(supplier: Pick<SheetSupplier, 'name' | 'category'>) {
  const match = /^(.*?)\s*\((.*)\)\s*$/.exec(supplier.name)
  if (!match) return { name: supplier.name.trim(), category: supplier.category.trim() }
  return { name: match[1].trim(), category: `${supplier.category.trim()} (${match[2].trim()})` }
}

const OPTION_IDS = 'abcdefgh'

export function seedQuestionContent(question: SeedQuestion): QuestionContent {
  const options = question.options.map((text, index) => ({ id: OPTION_IDS[index], text }))
  return questionContentSchema.parse({
    kind: question.kind,
    scenario: question.scenario,
    prompt: question.prompt,
    options,
    correct: options.slice(0, question.correctCount).map((option) => option.id),
    answerExpr: question.answerExpr ?? null,
    answerUnit: question.answerUnit ?? null,
    tolerance: question.tolerance ?? 0,
    explanation: question.explanation ?? null,
  })
}

/** Only answers computed from a decided rule value go live without a person's approval. */
export function seedQuestionIsActive(question: SeedQuestion) {
  return question.kind === 'numeric' && usesRuleValue(question.answerExpr)
}

export function parseQuestionLink(link: string): { ruleKey: string } | { caseNo: number; stepNo: number } {
  const [type, first, second] = link.split(':')
  if (type === 'r' && first) return { ruleKey: first }
  if (type === 'p' && first && second) return { caseNo: Number(first), stepNo: Number(second) }
  throw new Error(`Niepoprawne powiązanie pytania: ${link}`)
}

type Counter = { created: number; existing: number }
const counter = (): Counter => ({ created: 0, existing: 0 })

export interface ImportReport {
  procedures: Counter
  suppliers: Counter
  rules: Counter
  quizzes: Counter
  questions: Counter & { active: number; review: number }
  planSteps: Counter
}

/**
 * One-off import of the customer-service knowledge. Create-only: a record that already exists
 * (by slug or key) is left exactly as it is, so edits made in the app are never overwritten
 * and running the import twice changes nothing.
 */
export async function importCustomerServiceKnowledge(db: PrismaClient, actor: KnowledgeActor): Promise<ImportReport> {
  const report: ImportReport = {
    procedures: counter(),
    suppliers: counter(),
    rules: counter(),
    quizzes: counter(),
    questions: { ...counter(), active: 0, review: 0 },
    planSteps: counter(),
  }
  const author = { updatedById: actor.id, updatedByName: actor.name }

  // 1. Case types → procedures of the existing knowledge base.
  const articleByCase = new Map<number, { id: string; content: string }>()
  for (const caseType of CASE_TYPES) {
    const slug = caseTypeSlug(caseType)
    let article = await db.article.findUnique({ where: { slug }, select: { id: true, content: true } })
    if (article) {
      report.procedures.existing += 1
    } else {
      article = await db.article.create({
        data: {
          title: caseType.title,
          slug,
          content: caseTypeMarkdown(caseType),
          category: CUSTOMER_SERVICE_CATEGORY,
          visibility: 'public',
          type: 'procedure',
          tags: JSON.stringify(['typ sprawy', `nr ${caseType.no}`]),
        },
        select: { id: true, content: true },
      })
      report.procedures.created += 1
    }
    articleByCase.set(caseType.no, article)
  }

  // 2. Suppliers and their fields (each field is a rule, so it has history and can feed questions).
  for (const [index, sheetSupplier] of SHEET_SUPPLIERS.entries()) {
    const identity = supplierIdentity(sheetSupplier)
    let supplier = await db.knowledgeSupplier.findUnique({ where: { name: identity.name } })
    if (supplier) {
      report.suppliers.existing += 1
    } else {
      supplier = await db.knowledgeSupplier.create({ data: { ...identity, order: index + 1 } })
      report.suppliers.created += 1
    }
    for (const field of SUPPLIER_FIELD_KEYS) {
      const body = sheetSupplier[field]?.trim()
      if (!body) continue
      const key = supplierRuleKey(identity.name, field)
      const taken = await db.knowledgeRule.findFirst({
        where: { OR: [{ key }, { supplierId: supplier.id, supplierField: field }] },
        select: { id: true },
      })
      if (taken) {
        report.rules.existing += 1
        continue
      }
      const leadTime = field === 'leadTime' ? SUPPLIER_LEAD_TIMES[identity.name] : undefined
      const content = {
        title: `${identity.name}: ${SUPPLIER_TITLES[field]}`,
        body,
        value: leadTime?.value ?? null,
        valueTo: leadTime?.valueTo ?? null,
        unit: leadTime?.unit ?? null,
      }
      await db.knowledgeRule.create({
        data: {
          key,
          topic: 'dostawcy',
          ...content,
          source: 'Arkusz, zakładka „Dostawcy”',
          supplierId: supplier.id,
          supplierField: field,
          ...author,
          versions: { create: { version: 1, ...content, changeNote: 'Import z arkusza', authorId: actor.id, authorName: actor.name } },
        },
      })
      report.rules.created += 1
    }
  }

  // 3. Rules, linked to the procedures they apply to.
  for (const rule of SEED_RULES) {
    if (await db.knowledgeRule.findUnique({ where: { key: rule.key }, select: { id: true } })) {
      report.rules.existing += 1
      continue
    }
    const content = {
      title: rule.title,
      body: rule.body,
      value: rule.value ?? null,
      valueTo: rule.valueTo ?? null,
      unit: rule.value === undefined ? null : (rule.unit ?? null),
    }
    const articleIds = (rule.cases ?? []).map((no) => articleByCase.get(no)?.id).filter((id): id is string => !!id)
    await db.knowledgeRule.create({
      data: {
        key: rule.key,
        topic: rule.topic,
        ...content,
        source: rule.source,
        ...author,
        versions: { create: { version: 1, ...content, changeNote: 'Import', authorId: actor.id, authorName: actor.name } },
        articles: { create: [...new Set(articleIds)].map((articleId) => ({ articleId })) },
      },
    })
    report.rules.created += 1
  }

  // 4. Quizzes.
  for (const quiz of SEED_QUIZZES) {
    if (await db.quiz.findUnique({ where: { key: quiz.key }, select: { id: true } })) {
      report.quizzes.existing += 1
      continue
    }
    await db.quiz.create({ data: { ...quiz, topics: JSON.stringify(quiz.topics) } })
    report.quizzes.created += 1
  }

  // 5. Questions. Each one points at a rule or at a step of a procedure.
  for (const question of SEED_QUESTIONS) {
    if (await db.quizQuestion.findUnique({ where: { key: question.key }, select: { id: true } })) {
      report.questions.existing += 1
      continue
    }
    const link = parseQuestionLink(question.link)
    let ruleId: string | null = null
    let articleId: string | null = null
    let stepNo: number | null = null
    let sourceHash: string | null = null
    if ('ruleKey' in link) {
      const rule = await db.knowledgeRule.findUnique({ where: { key: link.ruleKey }, select: { id: true } })
      if (!rule) throw new Error(`Pytanie ${question.key}: nie ma zasady ${link.ruleKey}.`)
      ruleId = rule.id
    } else {
      const article = articleByCase.get(link.caseNo)
      if (!article) throw new Error(`Pytanie ${question.key}: nie ma typu sprawy ${link.caseNo}.`)
      articleId = article.id
      stepNo = link.stepNo
      sourceHash = procedureSourceHash(article.content, stepNo)
    }
    const active = seedQuestionIsActive(question)
    await db.quizQuestion.create({
      data: {
        key: question.key,
        topic: question.topic,
        ...contentToData(seedQuestionContent(question)),
        ruleId,
        articleId,
        stepNo,
        sourceHash,
        status: active ? 'active' : 'review',
        reviewReason: active ? null : 'import',
        approvedByName: active ? 'Import: odpowiedź liczona z zatwierdzonej zasady' : null,
        approvedAt: active ? new Date() : null,
      },
    })
    report.questions.created += 1
    report.questions[active ? 'active' : 'review'] += 1
  }

  // 6. Training plan.
  const plan =
    (await db.trainingPlan.findUnique({ where: { key: TRAINING_PLAN.key } })) ?? (await db.trainingPlan.create({ data: TRAINING_PLAN }))
  for (const step of SEED_STEPS) {
    const where = { planId_key: { planId: plan.id, key: step.key } }
    if (await db.trainingPlanStep.findUnique({ where, select: { id: true } })) {
      report.planSteps.existing += 1
      continue
    }
    await db.trainingPlanStep.create({
      data: {
        planId: plan.id,
        key: step.key,
        week: step.week,
        day: step.day,
        order: step.order,
        kind: step.kind,
        title: step.title,
        description: step.description ?? null,
        linksJson: JSON.stringify(step.links ?? []),
        quizKey: step.quizKey ?? null,
        gateQuizKeys: JSON.stringify(step.gateQuizKeys ?? []),
      },
    })
    report.planSteps.created += 1
  }

  return report
}
