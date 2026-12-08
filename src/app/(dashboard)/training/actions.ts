'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { isKnowledgeManager, type KnowledgeActor } from '@/lib/knowledge/rules'
import { getKnowledgeActor } from '@/lib/knowledge/session'
import { buildPlanState } from '@/lib/training/plan'
import {
  getPassedQuizKeys,
  gradeAnswer,
  parseServedQuestions,
  QuizError,
  serveQuestion,
  startAttempt,
  submitAttempt,
  toPublicQuestion,
  type PublicQuestion,
  type ServedQuestion,
} from '@/lib/training/quiz'
import {
  addAssessment,
  createEnrollment,
  deleteAssessment,
  markDaysCompletedOutsideApp,
  setGoalStatus,
  setReadiness,
  setStepProgress,
  TrainingError,
} from '@/lib/training/service'

type Failure = { error: string }

function failure(error: unknown): Failure {
  if (error instanceof TrainingError || error instanceof QuizError) return { error: error.message }
  console.error('[training] action failed', error)
  return { error: 'Zapis się nie powiódł. Odśwież stronę i spróbuj ponownie.' }
}

const invalid = (issues: z.ZodError): Failure => ({ error: issues.issues[0]?.message || 'Popraw dane w formularzu.' })

async function requireActor(mentor = false): Promise<KnowledgeActor | Failure> {
  const actor = await getKnowledgeActor()
  if (!actor) return { error: 'Zaloguj się ponownie.' }
  if (mentor && !isKnowledgeManager(actor)) return { error: 'To może zrobić tylko opiekun.' }
  return actor
}

const refresh = () => revalidatePath('/training', 'layout')

/** "2026-12-01" from a date input → noon UTC, so the calendar day is the same in Poland. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Podaj datę.')
  .transform((value) => new Date(`${value}T12:00:00Z`))
  .refine((date) => !Number.isNaN(date.getTime()), 'Podaj poprawną datę.')

// ─── Enrollment and plan ─────────────────────────────────────────────────────

const enrollSchema = z.object({ userId: z.string().min(1, 'Wybierz osobę.'), startDate: day, salon: z.enum(['JAG', 'PUL']) })

export async function enrollAction(input: unknown): Promise<{ ok: true; enrollmentId: string } | Failure> {
  const actor = await requireActor(true)
  if ('error' in actor) return actor
  const parsed = enrollSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const enrollment = await createEnrollment(prisma, parsed.data, actor)
    refresh()
    return { ok: true, enrollmentId: enrollment.id }
  } catch (error) {
    return failure(error)
  }
}

const stepSchema = z.object({
  enrollmentId: z.string().min(1),
  stepId: z.string().min(1),
  done: z.boolean(),
  completedAt: day.nullish(),
  outsideApp: z.boolean().optional(),
  note: z.string().trim().max(500).nullish(),
  quizMode: z.enum(['waive', 'manual_pass']).optional(),
  quizScorePercent: z.number().int().min(0).max(100).nullish(),
})

export async function setStepAction(input: unknown): Promise<{ ok: true } | Failure> {
  const actor = await requireActor()
  if ('error' in actor) return actor
  const parsed = stepSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  if (parsed.data.completedAt && parsed.data.completedAt.getTime() > Date.now() + 86_400_000) return { error: 'Data wykonania nie może być z przyszłości.' }
  try {
    await setStepProgress(prisma, parsed.data, actor)
    refresh()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

const backfillSchema = z.object({
  enrollmentId: z.string().min(1),
  fromDay: z.number().int().min(1).max(60),
  toDay: z.number().int().min(1).max(60),
  quizMode: z.enum(['waive', 'manual_pass']),
  note: z.string().trim().max(500).nullish(),
})

export async function backfillDaysAction(input: unknown): Promise<{ ok: true; marked: number; leftForApp: number } | Failure> {
  const actor = await requireActor(true)
  if ('error' in actor) return actor
  const parsed = backfillSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const result = await markDaysCompletedOutsideApp(prisma, parsed.data, actor)
    refresh()
    return { ok: true, marked: result.marked, leftForApp: result.leftForApp }
  } catch (error) {
    return failure(error)
  }
}

// ─── Mentor: assessments, goals, readiness ───────────────────────────────────

const assessmentSchema = z.object({
  enrollmentId: z.string().min(1),
  kind: z.enum(['email_reply', 'offer', 'simulation']),
  title: z.string().trim().min(2, 'Opisz krótko, czego dotyczy ocena.').max(200),
  week: z.number().int().min(1).max(12).nullish(),
  performedAt: day,
  result: z.enum(['ok', 'needs_fix']).optional(),
  checkedKeys: z.array(z.string()).max(20).optional(),
  comment: z.string().trim().max(2000).nullish(),
})

export async function addAssessmentAction(input: unknown): Promise<{ ok: true; passed: boolean | null } | Failure> {
  const actor = await requireActor(true)
  if ('error' in actor) return actor
  const parsed = assessmentSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const assessment = await addAssessment(prisma, parsed.data, actor)
    const passed = assessment.kind === 'simulation' ? assessment.result === 'pass' : null
    refresh()
    return { ok: true, passed }
  } catch (error) {
    return failure(error)
  }
}

export async function deleteAssessmentAction(assessmentId: string): Promise<{ ok: true } | Failure> {
  const actor = await requireActor(true)
  if ('error' in actor) return actor
  try {
    await deleteAssessment(prisma, assessmentId, actor)
    refresh()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

const goalSchema = z.object({ goalId: z.string().min(1), status: z.enum(['open', 'met', 'not_met']), note: z.string().trim().max(500).nullish() })

export async function setGoalAction(input: unknown): Promise<{ ok: true } | Failure> {
  const actor = await requireActor(true)
  if ('error' in actor) return actor
  const parsed = goalSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    await setGoalStatus(prisma, parsed.data, actor)
    refresh()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

export async function setReadinessAction(input: { enrollmentId: string; ready: boolean }): Promise<{ ok: true } | Failure> {
  const actor = await requireActor(true)
  if ('error' in actor) return actor
  try {
    await setReadiness(prisma, { enrollmentId: String(input.enrollmentId), ready: !!input.ready }, actor)
    refresh()
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

// ─── Quizzes ─────────────────────────────────────────────────────────────────

export type QuizStartResult = { ok: true; attemptId: string; questions: PublicQuestion[]; resumed: boolean } | Failure

export async function startQuizAction(quizKey: string): Promise<QuizStartResult> {
  const actor = await requireActor()
  if ('error' in actor) return actor
  try {
    // A trainee takes a quiz when its day in the plan is open. People outside a training may try any quiz.
    const enrollment = await prisma.trainingEnrollment.findFirst({
      where: { userId: actor.id },
      include: { plan: { include: { steps: true } }, progress: true },
    })
    if (enrollment) {
      const state = buildPlanState(enrollment.plan.steps, enrollment.progress, await getPassedQuizKeys(prisma, actor.id))
      const quizDay = state.days.find((candidate) => candidate.steps.some(({ step }) => step.quizKey === quizKey))
      if (quizDay?.locked) return { error: `Ten quiz otworzy się po zaliczeniu: ${quizDay.missingQuizKeys.join(', ')}.` }
    }
    const { attempt, resumed } = await startAttempt(prisma, { userId: actor.id, quizKey })
    return { ok: true, attemptId: attempt.id, questions: parseServedQuestions(attempt.questionsJson).map(toPublicQuestion), resumed }
  } catch (error) {
    return failure(error)
  }
}

export interface QuizReviewItem {
  id: string
  prompt: string
  kind: ServedQuestion['kind']
  options: ServedQuestion['options']
  correct: string[]
  expected: number | null
  unit: string | null
  given: unknown
  isCorrect: boolean
  explanation: string | null
  source: { label: string; href: string } | null
}

export type QuizSubmitResult =
  | { ok: true; passed: boolean; scorePercent: number; correctCount: number; total: number; passPercent: number; review: QuizReviewItem[] }
  | Failure

const submitSchema = z.object({
  attemptId: z.string().min(1),
  answers: z.record(z.string(), z.union([z.string().max(60), z.array(z.string().max(20)).max(10)])),
})

export async function submitQuizAction(input: unknown): Promise<QuizSubmitResult> {
  const actor = await requireActor()
  if ('error' in actor) return actor
  const parsed = submitSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const result = await submitAttempt(prisma, { userId: actor.id, userName: actor.name, attemptId: parsed.data.attemptId, answers: parsed.data.answers })
    const correctById = new Map(result.results.map((row) => [row.questionId, row.correct]))
    refresh()
    return {
      ok: true,
      passed: result.passed,
      scorePercent: result.scorePercent,
      correctCount: result.correctCount,
      total: result.total,
      passPercent: result.quiz.passPercent,
      review: parseServedQuestions(result.attempt.questionsJson).map((question) => ({
        id: question.id,
        prompt: question.prompt,
        kind: question.kind,
        options: question.options,
        correct: question.correct,
        expected: question.expected,
        unit: question.unit,
        given: parsed.data.answers[question.id] ?? null,
        isCorrect: correctById.get(question.id) ?? false,
        explanation: question.explanation,
        source: question.ruleId
          ? { label: question.ruleTitle ?? 'Zasada', href: `/knowledge/rules/${question.ruleId}` }
          : question.articleSlug
            ? { label: question.articleTitle ?? 'Procedura', href: `/knowledge/${question.articleSlug}` }
            : null,
      })),
    }
  } catch (error) {
    return failure(error)
  }
}

// ─── Rule-change notices ─────────────────────────────────────────────────────

const noticeSchema = z.object({ noticeId: z.string().min(1), answer: z.union([z.string().max(60), z.array(z.string().max(20)).max(10)]).nullish() })

/**
 * Closes the "a rule you passed has changed" notice: with a correct answer to its control
 * question, or by confirming the read when no question is available.
 */
export async function answerNoticeAction(input: unknown): Promise<{ ok: true; done: boolean; correct: boolean | null; explanation: string | null } | Failure> {
  const actor = await requireActor()
  if ('error' in actor) return actor
  const parsed = noticeSchema.safeParse(input)
  if (!parsed.success) return invalid(parsed.error)
  try {
    const notice = await prisma.knowledgeChangeNotice.findUnique({
      where: { id: parsed.data.noticeId },
      include: { question: { include: { rule: true, article: { select: { slug: true, title: true } } } } },
    })
    if (!notice || notice.userId !== actor.id) return { error: 'Nie ma takiego powiadomienia.' }
    if (notice.status === 'done') return { ok: true, done: true, correct: notice.answeredCorrect, explanation: null }

    const served = notice.question?.status === 'active' ? serveQuestion(notice.question) : null
    if (!served) {
      // The control question exists but waits for the owner's approval: the notice stays open until then.
      const waiting = await prisma.quizQuestion.count({ where: { ruleId: notice.ruleId, status: 'review' } })
      if (waiting > 0) return { error: 'Pytanie kontrolne do tej zmiany czeka na zatwierdzenie. Wróć tu później.' }
      await prisma.knowledgeChangeNotice.update({ where: { id: notice.id }, data: { status: 'done', doneAt: new Date() } })
      refresh()
      return { ok: true, done: true, correct: null, explanation: null }
    }
    const correct = gradeAnswer(served, parsed.data.answer ?? null)
    await prisma.knowledgeChangeNotice.update({
      where: { id: notice.id },
      data: correct
        ? { status: 'done', answeredCorrect: true, attempts: { increment: 1 }, doneAt: new Date() }
        : { attempts: { increment: 1 }, answeredCorrect: false },
    })
    refresh()
    return { ok: true, done: correct, correct, explanation: correct ? served.explanation : null }
  } catch (error) {
    return failure(error)
  }
}
