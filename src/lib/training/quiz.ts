import type { PrismaClient } from '@/generated/prisma'
import { numericAnswerMatches, parseNumericAnswer } from '@/lib/knowledge/expr'
import { expectedNumericAnswer, parseIds, parseOptions, type QuestionOption } from '@/lib/knowledge/questions'
import { parseStringArray } from '@/lib/knowledge/rules'

export class QuizError extends Error {
  constructor(
    readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'DAILY_LIMIT' | 'NO_QUESTIONS' | 'LOCKED' | 'ALREADY_SUBMITTED',
    message: string,
  ) {
    super(message)
    this.name = 'QuizError'
  }
}

/** A question as it was served in one attempt, including the answer that was correct at that moment. */
export interface ServedQuestion {
  id: string
  topic: string
  kind: 'choice' | 'multi' | 'numeric'
  scenario: boolean
  prompt: string
  options: QuestionOption[]
  correct: string[]
  expected: number | null
  unit: string | null
  tolerance: number
  explanation: string | null
  ruleId: string | null
  ruleTitle: string | null
  articleSlug: string | null
  articleTitle: string | null
}

/** What the browser gets before the attempt is submitted: no answers, no explanations. */
export type PublicQuestion = Pick<ServedQuestion, 'id' | 'kind' | 'scenario' | 'prompt' | 'options' | 'unit'>

export const toPublicQuestion = ({ id, kind, scenario, prompt, options, unit }: ServedQuestion): PublicQuestion => ({
  id,
  kind,
  scenario,
  prompt,
  options,
  unit,
})

export type Rng = () => number

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

/** Random draw; `scenarioTarget` reserves that many places for scenario questions when the pool has them. */
export function pickQuestions<T extends { scenario: boolean }>(pool: readonly T[], count: number, rng: Rng = Math.random, scenarioTarget = 0) {
  const scenarios = shuffle(pool.filter((question) => question.scenario), rng).slice(0, Math.min(scenarioTarget, count))
  const rest = shuffle(pool.filter((question) => !scenarios.includes(question)), rng).slice(0, count - scenarios.length)
  return shuffle([...scenarios, ...rest], rng)
}

export function gradeAnswer(question: ServedQuestion, answer: unknown): boolean {
  if (question.kind === 'numeric') {
    return question.expected !== null && numericAnswerMatches(parseNumericAnswer(answer), question.expected, question.tolerance)
  }
  const given = Array.isArray(answer) ? answer.filter((item): item is string => typeof item === 'string') : typeof answer === 'string' ? [answer] : []
  if (given.length !== question.correct.length) return false
  const chosen = new Set(given)
  return chosen.size === question.correct.length && question.correct.every((id) => chosen.has(id))
}

export function gradeAttempt(questions: ServedQuestion[], answers: Record<string, unknown>, passPercent: number) {
  const results = questions.map((question) => ({ questionId: question.id, correct: gradeAnswer(question, answers[question.id]) }))
  const total = questions.length
  const correctCount = results.filter((result) => result.correct).length
  return {
    results,
    total,
    correctCount,
    scorePercent: total === 0 ? 0 : Math.round((correctCount * 100) / total),
    // Compared without rounding: 12/15 is exactly 80%, 33/40 (82.5%) is below 85%.
    passed: total > 0 && correctCount * 100 >= passPercent * total,
  }
}

/** Calendar day in Poland: the attempt limit is "two per day", not "two per 24 hours". */
export function warsawDay(date: Date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(date)
}

const FINAL_SCENARIO_TARGET = 10

export function parseServedQuestions(json: string): ServedQuestion[] {
  try {
    const parsed: unknown = JSON.parse(json)
    return Array.isArray(parsed) ? (parsed as ServedQuestion[]) : []
  } catch {
    return []
  }
}

type QuestionRow = {
  id: string
  topic: string
  kind: string
  scenario: boolean
  prompt: string
  optionsJson: string
  correctJson: string
  answerExpr: string | null
  answerUnit: string | null
  tolerance: number
  explanation: string | null
  ruleId: string | null
  rule: { title: string; status: string; value: number | null; valueTo: number | null } | null
  article: { slug: string; title: string } | null
}

/** The question with its answer as of now; null when it cannot be asked (withdrawn rule, value gone). */
export function serveQuestion(question: QuestionRow): ServedQuestion | null {
  if (question.rule && question.rule.status !== 'active') return null
  let expected: number | null = null
  if (question.kind === 'numeric') {
    try {
      expected = expectedNumericAnswer(question, question.rule)
    } catch {
      return null
    }
  }
  return {
    id: question.id,
    topic: question.topic,
    kind: question.kind as ServedQuestion['kind'],
    scenario: question.scenario,
    prompt: question.prompt,
    options: parseOptions(question.optionsJson),
    correct: parseIds(question.correctJson),
    expected,
    unit: question.answerUnit,
    tolerance: question.tolerance,
    explanation: question.explanation,
    ruleId: question.ruleId,
    ruleTitle: question.rule?.title ?? null,
    articleSlug: question.article?.slug ?? null,
    articleTitle: question.article?.title ?? null,
  }
}

export async function loadQuestionPool(db: PrismaClient, topics: string[]): Promise<ServedQuestion[]> {
  const questions = await db.quizQuestion.findMany({
    where: { status: 'active', topic: { in: topics } },
    include: { rule: true, article: { select: { slug: true, title: true } } },
  })
  return questions.map(serveQuestion).filter((question): question is ServedQuestion => question !== null)
}

export interface QuizAvailability {
  attemptsToday: number
  attemptsLeftToday: number
  activeQuestions: number
  passed: boolean
}

export async function getQuizAvailability(db: PrismaClient, userId: string, quiz: { id: string; topics: string; maxAttemptsPerDay: number }, now: Date): Promise<QuizAvailability> {
  const [attemptsToday, activeQuestions, passed] = await Promise.all([
    db.quizAttempt.count({ where: { quizId: quiz.id, userId, source: 'app', attemptDay: warsawDay(now) } }),
    db.quizQuestion.count({ where: { status: 'active', topic: { in: parseStringArray(quiz.topics) } } }),
    db.quizAttempt.count({ where: { quizId: quiz.id, userId, passed: true } }),
  ])
  return {
    attemptsToday,
    attemptsLeftToday: Math.max(0, quiz.maxAttemptsPerDay - attemptsToday),
    activeQuestions,
    passed: passed > 0,
  }
}

/** Starts an attempt, or returns today's unfinished one (an abandoned page must not burn an attempt twice). */
export async function startAttempt(db: PrismaClient, input: { userId: string; quizKey: string; now?: Date; rng?: Rng }) {
  const now = input.now ?? new Date()
  const today = warsawDay(now)
  const quiz = await db.quiz.findUnique({ where: { key: input.quizKey } })
  if (!quiz || !quiz.active) throw new QuizError('NOT_FOUND', 'Nie ma takiego quizu.')

  const open = await db.quizAttempt.findFirst({
    where: { quizId: quiz.id, userId: input.userId, source: 'app', submittedAt: null },
    orderBy: { startedAt: 'desc' },
  })
  if (open?.attemptDay === today) return { quiz, attempt: open, resumed: true }
  if (open) await db.quizAttempt.deleteMany({ where: { quizId: quiz.id, userId: input.userId, source: 'app', submittedAt: null } })

  const usedToday = await db.quizAttempt.count({ where: { quizId: quiz.id, userId: input.userId, source: 'app', attemptDay: today } })
  if (usedToday >= quiz.maxAttemptsPerDay) {
    throw new QuizError('DAILY_LIMIT', `Wykorzystano ${quiz.maxAttemptsPerDay} podejścia na dziś. Kolejne będzie możliwe jutro.`)
  }

  const pool = await loadQuestionPool(db, parseStringArray(quiz.topics))
  if (pool.length === 0) throw new QuizError('NO_QUESTIONS', 'Ten quiz nie ma jeszcze zatwierdzonych pytań.')
  const rng = input.rng ?? Math.random
  const questions = pickQuestions(pool, Math.min(quiz.questionCount, pool.length), rng, quiz.kind === 'final' ? FINAL_SCENARIO_TARGET : 0).map(
    (question) => ({ ...question, options: shuffle(question.options, rng) }),
  )

  const attempt = await db.quizAttempt.create({
    data: {
      quizId: quiz.id,
      userId: input.userId,
      attemptDay: today,
      questionsJson: JSON.stringify(questions),
      total: questions.length,
      startedAt: now,
    },
  })
  return { quiz, attempt, resumed: false }
}

export async function submitAttempt(
  db: PrismaClient,
  input: { userId: string; userName: string; attemptId: string; answers: Record<string, unknown>; now?: Date },
) {
  const now = input.now ?? new Date()
  return db.$transaction(async (tx) => {
    const attempt = await tx.quizAttempt.findUnique({ where: { id: input.attemptId }, include: { quiz: true } })
    if (!attempt || attempt.userId !== input.userId) throw new QuizError('NOT_FOUND', 'Nie ma takiego podejścia.')
    if (attempt.submittedAt) throw new QuizError('ALREADY_SUBMITTED', 'To podejście zostało już ocenione.')

    const questions = parseServedQuestions(attempt.questionsJson)
    const graded = gradeAttempt(questions, input.answers, attempt.quiz.passPercent)
    const updated = await tx.quizAttempt.update({
      where: { id: attempt.id },
      data: {
        answersJson: JSON.stringify({ answers: input.answers, results: graded.results }),
        correctCount: graded.correctCount,
        scorePercent: graded.scorePercent,
        passed: graded.passed,
        submittedAt: now,
      },
    })

    if (graded.passed) {
      // Passing the quiz ticks its step in the person's training plan.
      const enrollments = await tx.trainingEnrollment.findMany({
        where: { userId: input.userId },
        include: { plan: { include: { steps: { where: { quizKey: attempt.quiz.key } } } } },
      })
      for (const enrollment of enrollments) {
        for (const step of enrollment.plan.steps) {
          const data = { status: 'done', completedAt: now, outsideApp: false, note: null, recordedById: input.userId, recordedByName: input.userName }
          await tx.trainingStepProgress.upsert({
            where: { enrollmentId_stepId: { enrollmentId: enrollment.id, stepId: step.id } },
            update: data,
            create: { enrollmentId: enrollment.id, stepId: step.id, ...data },
          })
        }
      }
    }
    return { attempt: updated, quiz: attempt.quiz, ...graded }
  })
}

export async function getPassedQuizKeys(db: PrismaClient, userId: string) {
  const passed = await db.quizAttempt.findMany({
    where: { userId, passed: true },
    distinct: ['quizId'],
    select: { quiz: { select: { key: true } } },
  })
  return new Set(passed.map((attempt) => attempt.quiz.key))
}
