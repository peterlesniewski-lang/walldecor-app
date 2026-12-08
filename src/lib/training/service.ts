import type { Prisma, PrismaClient } from '@/generated/prisma'
import { isKnowledgeManager, type KnowledgeActor } from '@/lib/knowledge/rules'
import { buildPlanState, GOAL_TEMPLATES, isAppOnlyStep, MENTOR_ONLY_KINDS, plannedDate, scoreSimulation, workingDayNumber } from '@/lib/training/plan'
import { getPassedQuizKeys, warsawDay } from '@/lib/training/quiz'

type Tx = Prisma.TransactionClient

export class TrainingError extends Error {
  constructor(readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'INVALID' | 'LOCKED' | 'CONFLICT', message: string) {
    super(message)
    this.name = 'TrainingError'
  }
}

export const OUTSIDE_APP_NOTE = 'Zaliczono poza aplikacją'
export const DEFAULT_PLAN_KEY = 'obsluga-klienta'

function assertMentor(actor: KnowledgeActor) {
  if (!isKnowledgeManager(actor)) throw new TrainingError('FORBIDDEN', 'To może zrobić tylko opiekun.')
}

/** The trainee reads their own training; mentors (ADMIN, MANAGER) read everyone's. */
export async function getEnrollmentFor(db: PrismaClient, enrollmentId: string, viewer: KnowledgeActor) {
  const enrollment = await db.trainingEnrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      plan: { include: { steps: true } },
      progress: true,
      assessments: { orderBy: { performedAt: 'desc' } },
      goals: { orderBy: [{ milestoneDay: 'asc' }, { order: 'asc' }] },
    },
  })
  if (!enrollment) return null
  if (!isKnowledgeManager(viewer) && enrollment.userId !== viewer.id) return null
  return enrollment
}

export async function getEnrollmentView(db: PrismaClient, enrollmentId: string, viewer: KnowledgeActor, now = new Date()) {
  const enrollment = await getEnrollmentFor(db, enrollmentId, viewer)
  if (!enrollment) return null
  const passedQuizKeys = await getPassedQuizKeys(db, enrollment.userId)
  return {
    enrollment,
    passedQuizKeys,
    state: buildPlanState(enrollment.plan.steps, enrollment.progress, passedQuizKeys),
    workingDay: workingDayNumber(enrollment.startDate, now),
  }
}

export async function createEnrollment(
  db: PrismaClient,
  input: { userId: string; planKey?: string; startDate: Date; salon: string; mentorId?: string | null },
  actor: KnowledgeActor,
) {
  assertMentor(actor)
  const plan = await db.trainingPlan.findUnique({ where: { key: input.planKey ?? DEFAULT_PLAN_KEY } })
  if (!plan) throw new TrainingError('NOT_FOUND', 'Plan szkolenia nie został jeszcze zaimportowany.')
  const user = await db.user.findUnique({ where: { id: input.userId }, select: { id: true, isActive: true, role: true } })
  if (!user?.isActive || user.role === 'INSTALLER') throw new TrainingError('INVALID', 'Wybierz aktywne konto pracownika.')
  const existing = await db.trainingEnrollment.findUnique({ where: { planId_userId: { planId: plan.id, userId: user.id } } })
  if (existing) throw new TrainingError('CONFLICT', 'Ta osoba jest już zapisana na to szkolenie.')

  return db.trainingEnrollment.create({
    data: {
      planId: plan.id,
      userId: user.id,
      mentorId: input.mentorId ?? actor.id,
      salon: input.salon,
      startDate: input.startDate,
      goals: {
        create: GOAL_TEMPLATES.flatMap(({ milestoneDay, goals }) => goals.map((title, index) => ({ milestoneDay, order: index + 1, title }))),
      },
    },
  })
}

async function loadForChange(tx: Tx, enrollmentId: string) {
  const enrollment = await tx.trainingEnrollment.findUnique({
    where: { id: enrollmentId },
    include: { plan: { include: { steps: true } }, progress: true },
  })
  if (!enrollment) throw new TrainingError('NOT_FOUND', 'Nie ma takiego szkolenia.')
  return enrollment
}

async function recordManualQuizPass(
  tx: Tx,
  input: { userId: string; quizKey: string; date: Date; scorePercent: number | null; note: string | null },
  actor: KnowledgeActor,
) {
  const quiz = await tx.quiz.findUnique({ where: { key: input.quizKey } })
  if (!quiz) throw new TrainingError('NOT_FOUND', `Nie ma quizu ${input.quizKey}.`)
  if (input.scorePercent !== null && input.scorePercent < quiz.passPercent) {
    throw new TrainingError('INVALID', `Wynik poniżej progu ${quiz.passPercent}% nie jest zaliczeniem.`)
  }
  const already = await tx.quizAttempt.findFirst({ where: { quizId: quiz.id, userId: input.userId, passed: true } })
  if (already) return already
  return tx.quizAttempt.create({
    data: {
      quizId: quiz.id,
      userId: input.userId,
      attemptDay: warsawDay(input.date),
      source: 'manual',
      total: 0,
      scorePercent: input.scorePercent,
      passed: true,
      manualNote: input.note || OUTSIDE_APP_NOTE,
      recordedById: actor.id,
      recordedByName: actor.name,
      startedAt: input.date,
      submittedAt: input.date,
    },
  })
}

export type QuizBackfillMode = 'waive' | 'manual_pass'

export interface StepChangeInput {
  enrollmentId: string
  stepId: string
  done: boolean
  /** Mentor only: the actual date, when the step was completed earlier. */
  completedAt?: Date | null
  outsideApp?: boolean
  note?: string | null
  /** Mentor only, quiz steps: record a pass achieved elsewhere, or leave the quiz to be taken in the app. */
  quizMode?: QuizBackfillMode
  quizScorePercent?: number | null
}

/**
 * The trainee ticks their own learning steps on unlocked days. The mentor can settle any step,
 * with the real date and a note, including steps locked behind a quiz.
 */
export async function setStepProgress(
  db: PrismaClient,
  input: StepChangeInput,
  actor: KnowledgeActor,
  now = new Date(),
  /** Set only by the simulation form, which is the one way to settle the simulation step. */
  options: { fromSimulationForm?: boolean } = {},
) {
  return db.$transaction(async (tx) => {
    const enrollment = await loadForChange(tx, input.enrollmentId)
    const step = enrollment.plan.steps.find((candidate) => candidate.id === input.stepId)
    if (!step) throw new TrainingError('NOT_FOUND', 'Nie ma takiego kroku w planie.')
    const mentor = isKnowledgeManager(actor)
    if (input.done && isAppOnlyStep(step) && !options.fromSimulationForm) {
      throw new TrainingError(
        'INVALID',
        step.quizKey ? 'Quiz końcowy zdaje się w aplikacji. Nie można wpisać go ręcznie.' : 'Symulację zalicza formularz symulacji z wynikiem co najmniej 7 z 8.',
      )
    }

    if (!mentor) {
      if (enrollment.userId !== actor.id) throw new TrainingError('FORBIDDEN', 'To nie jest Twoje szkolenie.')
      if (MENTOR_ONLY_KINDS.has(step.kind)) throw new TrainingError('FORBIDDEN', 'Ten krok potwierdza opiekun.')
      const passed = await passedKeys(tx, enrollment.userId)
      const day = buildPlanState(enrollment.plan.steps, enrollment.progress, passed).days.find((candidate) => candidate.day === step.day)
      if (day?.locked) throw new TrainingError('LOCKED', `Ten dzień otworzy się po zaliczeniu: ${day.missingQuizKeys.join(', ')}.`)
    }

    const where = { enrollmentId_stepId: { enrollmentId: enrollment.id, stepId: step.id } }
    if (!input.done) {
      await tx.trainingStepProgress.deleteMany({ where: { enrollmentId: enrollment.id, stepId: step.id } })
      // Undoing a quiz step also withdraws a pass the mentor had entered by hand; attempts made in the app stay.
      if (mentor && step.quizKey) {
        await tx.quizAttempt.deleteMany({ where: { userId: enrollment.userId, source: 'manual', quiz: { key: step.quizKey } } })
      }
      return { stepId: step.id, done: false }
    }

    const completedAt = mentor ? (input.completedAt ?? now) : now
    const outsideApp = mentor ? !!input.outsideApp : false
    let status = 'done'
    if (step.quizKey) {
      if (input.quizMode === 'manual_pass') {
        await recordManualQuizPass(
          tx,
          { userId: enrollment.userId, quizKey: step.quizKey, date: completedAt, scorePercent: input.quizScorePercent ?? null, note: input.note ?? null },
          actor,
        )
      } else {
        status = 'waived'
      }
    }
    const data = {
      status,
      completedAt,
      outsideApp,
      note: mentor ? input.note?.trim() || (outsideApp ? OUTSIDE_APP_NOTE : null) : null,
      recordedById: actor.id,
      recordedByName: actor.name,
    }
    await tx.trainingStepProgress.upsert({ where, update: data, create: { enrollmentId: enrollment.id, stepId: step.id, ...data } })
    return { stepId: step.id, done: status === 'done' }
  })
}

async function passedKeys(tx: Tx, userId: string) {
  const passed = await tx.quizAttempt.findMany({ where: { userId, passed: true }, distinct: ['quizId'], select: { quiz: { select: { key: true } } } })
  return new Set(passed.map((attempt) => attempt.quiz.key))
}

/**
 * Backfill for a person who started before the app: days `fromDay`–`toDay` become completed with
 * their planned dates. Steps already settled are left as they are.
 */
export async function markDaysCompletedOutsideApp(
  db: PrismaClient,
  input: { enrollmentId: string; fromDay: number; toDay: number; quizMode: QuizBackfillMode; note?: string | null },
  actor: KnowledgeActor,
) {
  assertMentor(actor)
  if (input.fromDay < 1 || input.toDay < input.fromDay) throw new TrainingError('INVALID', 'Podaj poprawny zakres dni.')
  return db.$transaction(async (tx) => {
    const enrollment = await loadForChange(tx, input.enrollmentId)
    const settled = new Set(enrollment.progress.map((row) => row.stepId))
    const passed = await passedKeys(tx, enrollment.userId)
    const steps = enrollment.plan.steps.filter((step) => step.day >= input.fromDay && step.day <= input.toDay)
    let marked = 0
    let leftForApp = 0
    for (const step of steps) {
      if (settled.has(step.id) || (step.quizKey && passed.has(step.quizKey))) continue
      if (isAppOnlyStep(step)) {
        leftForApp += 1
        continue
      }
      const completedAt = plannedDate(enrollment.startDate, step.day)
      let status = 'done'
      if (step.quizKey) {
        if (input.quizMode === 'manual_pass') {
          await recordManualQuizPass(tx, { userId: enrollment.userId, quizKey: step.quizKey, date: completedAt, scorePercent: null, note: input.note ?? null }, actor)
        } else {
          status = 'waived'
        }
      }
      await tx.trainingStepProgress.create({
        data: {
          enrollmentId: enrollment.id,
          stepId: step.id,
          status,
          completedAt,
          outsideApp: true,
          note: input.note?.trim() || OUTSIDE_APP_NOTE,
          recordedById: actor.id,
          recordedByName: actor.name,
        },
      })
      marked += 1
    }
    return { marked, leftForApp }
  })
}

export interface AssessmentInput {
  enrollmentId: string
  kind: 'email_reply' | 'offer' | 'simulation'
  title: string
  week?: number | null
  performedAt: Date
  result?: 'ok' | 'needs_fix'
  checkedKeys?: string[]
  comment?: string | null
}

export async function addAssessment(db: PrismaClient, input: AssessmentInput, actor: KnowledgeActor) {
  assertMentor(actor)
  const enrollment = await db.trainingEnrollment.findUnique({ where: { id: input.enrollmentId }, select: { id: true } })
  if (!enrollment) throw new TrainingError('NOT_FOUND', 'Nie ma takiego szkolenia.')
  const base = {
    enrollmentId: enrollment.id,
    kind: input.kind,
    title: input.title.trim(),
    week: input.week ?? null,
    performedAt: input.performedAt,
    comment: input.comment?.trim() || null,
    assessorId: actor.id,
    assessorName: actor.name,
  }
  if (input.kind === 'simulation') {
    const scored = scoreSimulation(input.checkedKeys ?? [])
    const assessment = await db.trainingAssessment.create({
      data: {
        ...base,
        result: scored.passed ? 'pass' : 'fail',
        score: scored.score,
        maxScore: scored.maxScore,
        checklistJson: JSON.stringify(scored.items.map(({ key, label, required, checked }) => ({ key, label, required, checked }))),
      },
    })
    if (scored.passed) {
      // A passed simulation is the one thing that settles its step in the plan.
      const step = await db.trainingPlanStep.findFirst({
        where: { kind: 'assessment', key: { endsWith: '-symulacja' }, plan: { enrollments: { some: { id: enrollment.id } } } },
      })
      if (step) {
        await setStepProgress(
          db,
          { enrollmentId: enrollment.id, stepId: step.id, done: true, completedAt: input.performedAt, note: `Symulacja: ${scored.score} z ${scored.maxScore}` },
          actor,
          new Date(),
          { fromSimulationForm: true },
        )
      }
    }
    return assessment
  }
  if (!input.result) throw new TrainingError('INVALID', 'Wybierz ocenę.')
  return db.trainingAssessment.create({ data: { ...base, result: input.result } })
}

export async function deleteAssessment(db: PrismaClient, assessmentId: string, actor: KnowledgeActor) {
  assertMentor(actor)
  await db.trainingAssessment.delete({ where: { id: assessmentId } })
}

export async function setGoalStatus(
  db: PrismaClient,
  input: { goalId: string; status: 'open' | 'met' | 'not_met'; note?: string | null },
  actor: KnowledgeActor,
  now = new Date(),
) {
  assertMentor(actor)
  return db.trainingGoal.update({
    where: { id: input.goalId },
    data: {
      status: input.status,
      note: input.note?.trim() || null,
      decidedAt: input.status === 'open' ? null : now,
      decidedByName: input.status === 'open' ? null : actor.name,
    },
  })
}

/** "Gotowość do samodzielnej obsługi klienta": the owner's decision, recorded with who and when. */
export async function setReadiness(db: PrismaClient, input: { enrollmentId: string; ready: boolean }, actor: KnowledgeActor, now = new Date()) {
  if (actor.role !== 'ADMIN') throw new TrainingError('FORBIDDEN', 'Status gotowości nadaje właściciel.')
  return db.trainingEnrollment.update({
    where: { id: input.enrollmentId },
    data: input.ready
      ? { status: 'ready', readyAt: now, readyById: actor.id, readyByName: actor.name }
      : { status: 'active', readyAt: null, readyById: null, readyByName: null },
  })
}

/** A pending notice is closed by a correct answer to its control question, or by confirming the read when there is none. */
export async function listPendingNotices(db: PrismaClient, userId: string) {
  return db.knowledgeChangeNotice.findMany({
    where: { userId, status: 'pending' },
    orderBy: { createdAt: 'asc' },
    include: { rule: { include: { versions: { orderBy: { version: 'desc' }, take: 6 } } }, question: { include: { rule: true } } },
  })
}
