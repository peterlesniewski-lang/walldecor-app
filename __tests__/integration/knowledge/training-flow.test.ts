// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { recordArticleChange } from '@/lib/knowledge/articles'
import { importCustomerServiceKnowledge } from '@/lib/knowledge/import'
import { generateProposal, parseStoredProposal, type ProposalModelCall } from '@/lib/knowledge/proposals'
import { approveQuestion, contentOfQuestion } from '@/lib/knowledge/questions'
import { ruleVisibilityWhere, updateRule, type KnowledgeActor } from '@/lib/knowledge/rules'
import { buildPlanState } from '@/lib/training/plan'
import { getPassedQuizKeys, loadQuestionPool, startAttempt, submitAttempt, type ServedQuestion } from '@/lib/training/quiz'
import { addAssessment, createEnrollment, getEnrollmentView, markDaysCompletedOutsideApp, setStepProgress } from '@/lib/training/service'

const dir = mkdtempSync(join(tmpdir(), 'wd-knowledge-training-'))
const file = join(dir, 'isolated.db')
const url = 'file:' + file
const db = new PrismaClient({ datasources: { db: { url } } })

const admin: KnowledgeActor = { id: 'admin', name: 'Admin', role: 'ADMIN' }
const manager: KnowledgeActor = { id: 'manager', name: 'Kierownik', role: 'MANAGER' }
const trainee: KnowledgeActor = { id: 'trainee', name: 'Nowa Osoba', role: 'EMPLOYEE' }
const colleague: KnowledgeActor = { id: 'colleague', name: 'Inna Osoba', role: 'EMPLOYEE' }

const DAY1 = new Date('2026-12-07T09:00:00Z')
const DAY2 = new Date('2026-12-08T09:00:00Z')

let enrollmentId = ''

/** Correct answers for an attempt, with the first `wrong` questions answered wrongly. */
function answersFor(questionsJson: string, wrong = 0) {
  const questions = JSON.parse(questionsJson) as ServedQuestion[]
  return Object.fromEntries(
    questions.map((question, index) => {
      if (index < wrong) return [question.id, question.kind === 'numeric' ? '-999999' : []]
      return [question.id, question.kind === 'numeric' ? String(question.expected) : question.kind === 'multi' ? question.correct : question.correct[0]]
    }),
  )
}

async function takeQuiz(quizKey: string, now: Date, wrong = 0) {
  const { attempt } = await startAttempt(db, { userId: trainee.id, quizKey, now })
  return submitAttempt(db, { userId: trainee.id, userName: trainee.name, attemptId: attempt.id, answers: answersFor(attempt.questionsJson, wrong), now })
}

async function planState() {
  const view = await getEnrollmentView(db, enrollmentId, admin)
  return view!.state
}

const stepByKey = async (suffix: string) => db.trainingPlanStep.findFirstOrThrow({ where: { key: { endsWith: suffix } } })
const ruleByKey = (key: string) => db.knowledgeRule.findUniqueOrThrow({ where: { key } })
const questionByKey = (key: string) => db.quizQuestion.findUniqueOrThrow({ where: { key } })

beforeAll(async () => {
  writeFileSync(file, '')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  for (const actor of [admin, manager, trainee, colleague]) {
    await db.user.create({ data: { id: actor.id, name: actor.name, role: actor.role, email: `${actor.id}@example.test`, passwordHash: 'unused' } })
  }
}, 120000)

afterAll(async () => {
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})

describe('customer-service knowledge import', () => {
  it('should create the 30 case types as public procedures of the customer-service category', async () => {
    const report = await importCustomerServiceKnowledge(db, admin)
    expect(report.procedures.created).toBe(30)
    expect(await db.article.count({ where: { category: 'customer-service', visibility: 'public' } })).toBe(30)
  }, 120000)

  it('should change nothing when it runs a second time', async () => {
    const before = { rules: await db.knowledgeRule.count(), questions: await db.quizQuestion.count(), versions: await db.knowledgeRuleVersion.count() }
    const report = await importCustomerServiceKnowledge(db, admin)
    expect([report.procedures.created, report.rules.created, report.questions.created, report.planSteps.created, report.suppliers.created]).toEqual([0, 0, 0, 0, 0])
    expect({ rules: await db.knowledgeRule.count(), questions: await db.quizQuestion.count(), versions: await db.knowledgeRuleVersion.count() }).toEqual(before)
  }, 120000)

  it('should leave an edit made in the app untouched by a later import', async () => {
    const rule = await ruleByKey('szt-zapas')
    await updateRule(db, rule.id, { value: 12, changeNote: 'test' }, admin)
    await importCustomerServiceKnowledge(db, admin)
    expect((await ruleByKey('szt-zapas')).value).toBe(12)
    await updateRule(db, rule.id, { value: rule.value, changeNote: 'powrót' }, admin)
  }, 120000)

  it('should put only numeric questions into the quizzes at import', async () => {
    const active = await db.quizQuestion.findMany({ where: { status: 'active' }, select: { kind: true } })
    expect(active.length).toBeGreaterThan(0)
    expect(active.every((question) => question.kind === 'numeric')).toBe(true)
  })

  it('should keep every other imported question waiting for approval', async () => {
    const review = await db.quizQuestion.count({ where: { status: 'review', reviewReason: 'import' } })
    expect(review).toBe((await db.quizQuestion.count()) - (await db.quizQuestion.count({ where: { status: 'active' } })))
  })

  it('should not serve a question that nobody approved', async () => {
    const pool = await loadQuestionPool(db, ['architekci'])
    expect(pool.map((question) => question.prompt)).not.toContain((await questionByKey('ar-05')).prompt)
  })

  it('should bring a question into the quizzes once a person approves it', async () => {
    for (const question of await db.quizQuestion.findMany({ where: { status: 'review' } })) {
      await approveQuestion(db, { questionId: question.id }, admin)
    }
    expect(await db.quizQuestion.count({ where: { status: 'review' } })).toBe(0)
  }, 120000)

  it('should show an employee only public rules that are in force', () => {
    expect(ruleVisibilityWhere(trainee)).toEqual({ visibility: 'public', status: 'active' })
  })

  it('should show an installer no rules at all', () => {
    expect(ruleVisibilityWhere({ role: 'INSTALLER' })).toBeNull()
  })
})

describe('training plan and quizzes', () => {
  it('should refuse enrolment by an employee', async () => {
    await expect(createEnrollment(db, { userId: trainee.id, startDate: DAY1, salon: 'PUL' }, trainee)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('should enrol a person with goals for days 30, 40, 60 and 90', async () => {
    const enrollment = await createEnrollment(db, { userId: trainee.id, startDate: DAY1, salon: 'PUL' }, manager)
    enrollmentId = enrollment.id
    const goals = await db.trainingGoal.findMany({ where: { enrollmentId }, distinct: ['milestoneDay'], select: { milestoneDay: true } })
    expect(goals.map((goal) => goal.milestoneDay).sort((a, b) => a - b)).toEqual([30, 40, 60, 90])
  })

  it('should not enrol the same person twice', async () => {
    await expect(createEnrollment(db, { userId: trainee.id, startDate: DAY1, salon: 'PUL' }, manager)).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('should hide the training of a colleague from an employee', async () => {
    expect(await getEnrollmentView(db, enrollmentId, colleague)).toBeNull()
  })

  it('should lock day 2 until quiz Q1 is passed', async () => {
    expect((await planState()).days.find((day) => day.day === 2)).toMatchObject({ locked: true, missingQuizKeys: ['Q1'] })
  })

  it('should let the trainee tick a learning step of an open day', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { day: 1, kind: 'learn' } })
    expect(await setStepProgress(db, { enrollmentId, stepId: step.id, done: true }, trainee)).toMatchObject({ done: true })
  })

  it('should refuse the trainee a step of a locked day', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { day: 2, kind: 'learn' } })
    await expect(setStepProgress(db, { enrollmentId, stepId: step.id, done: true }, trainee)).rejects.toMatchObject({ code: 'LOCKED' })
  })

  it('should refuse the trainee a step that the mentor confirms', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { quizKey: 'Q1' } })
    await expect(setStepProgress(db, { enrollmentId, stepId: step.id, done: true }, trainee)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('should refuse a colleague any change in somebody else’s plan', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { day: 1, kind: 'learn' } })
    await expect(setStepProgress(db, { enrollmentId, stepId: step.id, done: false }, colleague)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('should resume today’s unfinished attempt instead of using another one', async () => {
    const first = await startAttempt(db, { userId: trainee.id, quizKey: 'Q1', now: DAY1 })
    const second = await startAttempt(db, { userId: trainee.id, quizKey: 'Q1', now: DAY1 })
    expect(second).toMatchObject({ resumed: true, attempt: { id: first.attempt.id } })
  })

  it('should fail an attempt below 80% and keep the day locked', async () => {
    const result = await takeQuiz('Q1', DAY1, 4)
    expect(result).toMatchObject({ passed: false, correctCount: 11, total: 15 })
    expect((await planState()).days.find((day) => day.day === 2)?.locked).toBe(true)
  })

  it('should allow a second attempt on the same day', async () => {
    expect((await takeQuiz('Q1', DAY1, 5)).passed).toBe(false)
  })

  it('should refuse a third attempt on the same day', async () => {
    await expect(startAttempt(db, { userId: trainee.id, quizKey: 'Q1', now: DAY1 })).rejects.toMatchObject({ code: 'DAILY_LIMIT' })
  })

  it('should pass at exactly 80% on the next day and open day 2', async () => {
    const result = await takeQuiz('Q1', DAY2, 3)
    expect(result).toMatchObject({ passed: true, scorePercent: 80 })
    expect((await planState()).days.find((day) => day.day === 2)?.locked).toBe(false)
  })

  it('should tick the quiz step in the plan after a pass', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { quizKey: 'Q1' } })
    expect(await db.trainingStepProgress.findFirst({ where: { enrollmentId, stepId: step.id } })).toMatchObject({ status: 'done', outsideApp: false })
  })

  it('should refuse somebody else submitting the trainee’s attempt', async () => {
    const { attempt } = await startAttempt(db, { userId: trainee.id, quizKey: 'Q2', now: DAY2 })
    await expect(
      submitAttempt(db, { userId: colleague.id, userName: colleague.name, attemptId: attempt.id, answers: {}, now: DAY2 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('marking earlier stages as done', () => {
  it('should refuse backfilling by an employee', async () => {
    await expect(markDaysCompletedOutsideApp(db, { enrollmentId, fromDay: 2, toDay: 5, quizMode: 'waive' }, trainee)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('should mark days as done outside the app with their planned dates', async () => {
    const result = await markDaysCompletedOutsideApp(db, { enrollmentId, fromDay: 2, toDay: 28, quizMode: 'waive' }, manager)
    expect(result.marked).toBeGreaterThan(0)
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { day: 6, kind: 'learn' } })
    const row = await db.trainingStepProgress.findFirstOrThrow({ where: { enrollmentId, stepId: step.id } })
    // The training starts on Monday 7 Dec 2026, so plan day 6 is Monday 14 Dec.
    expect({ outsideApp: row.outsideApp, date: row.completedAt.toISOString().slice(0, 10), by: row.recordedByName }).toEqual({ outsideApp: true, date: '2026-12-14', by: 'Kierownik' })
  })

  it('should leave the quizzes of those days to be taken in the app without blocking later days', async () => {
    const state = await planState()
    const quizStep = state.days.flatMap((day) => day.steps).find(({ step }) => step.quizKey === 'Q3')
    expect(quizStep).toMatchObject({ done: false, waived: true })
    expect(state.days.every((day) => !day.locked)).toBe(true)
  })

  it('should keep a step that was already settled exactly as it was', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { quizKey: 'Q1' } })
    expect((await db.trainingStepProgress.findFirstOrThrow({ where: { enrollmentId, stepId: step.id } })).outsideApp).toBe(false)
  })

  it('should not tick the simulation when backfilling', async () => {
    const step = await stepByKey('-symulacja')
    expect(await db.trainingStepProgress.findFirst({ where: { enrollmentId, stepId: step.id } })).toBeNull()
  })

  it('should refuse settling the simulation by hand', async () => {
    const step = await stepByKey('-symulacja')
    await expect(setStepProgress(db, { enrollmentId, stepId: step.id, done: true, outsideApp: true }, admin)).rejects.toMatchObject({ code: 'INVALID' })
  })

  it('should refuse entering the final quiz by hand', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { quizKey: 'FINAL' } })
    await expect(
      setStepProgress(db, { enrollmentId, stepId: step.id, done: true, quizMode: 'manual_pass', quizScorePercent: 90 }, admin),
    ).rejects.toMatchObject({ code: 'INVALID' })
  })

  it('should record a quiz passed outside the app with the mentor’s name and the real date', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { quizKey: 'Q3' } })
    await setStepProgress(db, { enrollmentId, stepId: step.id, done: false }, manager)
    await setStepProgress(
      db,
      { enrollmentId, stepId: step.id, done: true, completedAt: new Date('2026-12-02T12:00:00Z'), outsideApp: true, quizMode: 'manual_pass', quizScorePercent: 87 },
      manager,
    )
    const attempt = await db.quizAttempt.findFirstOrThrow({ where: { userId: trainee.id, source: 'manual', quiz: { key: 'Q3' } } })
    expect(attempt).toMatchObject({ passed: true, scorePercent: 87, recordedByName: 'Kierownik', manualNote: 'Zaliczono poza aplikacją' })
  })

  it('should refuse a manual result below the pass mark', async () => {
    const step = await db.trainingPlanStep.findFirstOrThrow({ where: { quizKey: 'Q4' } })
    await setStepProgress(db, { enrollmentId, stepId: step.id, done: false }, manager)
    await expect(
      setStepProgress(db, { enrollmentId, stepId: step.id, done: true, quizMode: 'manual_pass', quizScorePercent: 60 }, manager),
    ).rejects.toMatchObject({ code: 'INVALID' })
  })

  it('should not settle the simulation step when an obligatory point is missing', async () => {
    const failed = await addAssessment(
      db,
      { enrollmentId, kind: 'simulation', title: 'Symulacja', performedAt: DAY2, checkedKeys: ['needs', 'products', 'differences', 'accessories', 'order', 'parameters', 'nextStep'] },
      manager,
    )
    expect(failed).toMatchObject({ result: 'fail', score: 7, maxScore: 8 })
    expect(await db.trainingStepProgress.findFirst({ where: { enrollmentId, stepId: (await stepByKey('-symulacja')).id } })).toBeNull()
  })

  it('should settle the simulation step from a passed simulation form, with the date it took place', async () => {
    const passed = await addAssessment(
      db,
      { enrollmentId, kind: 'simulation', title: 'Symulacja', performedAt: new Date('2026-12-04T12:00:00Z'), checkedKeys: ['needs', 'products', 'differences', 'calculations', 'accessories', 'order', 'parameters'] },
      manager,
    )
    expect(passed).toMatchObject({ result: 'pass', score: 7 })
    const row = await db.trainingStepProgress.findFirstOrThrow({ where: { enrollmentId, stepId: (await stepByKey('-symulacja')).id } })
    expect({ status: row.status, date: row.completedAt.toISOString().slice(0, 10), note: row.note }).toEqual({ status: 'done', date: '2026-12-04', note: 'Symulacja: 7 z 8' })
  })

  it('should refuse an assessment entered by an employee', async () => {
    await expect(
      addAssessment(db, { enrollmentId, kind: 'email_reply', title: 'Mail', performedAt: DAY2, result: 'ok' }, trainee),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('final quiz', () => {
  it('should fail the final quiz at 33 of 40', async () => {
    expect(await takeQuiz('FINAL', DAY2, 7)).toMatchObject({ passed: false, correctCount: 33, total: 40 })
  })

  it('should pass the final quiz at 34 of 40 and keep the history of attempts', async () => {
    expect(await takeQuiz('FINAL', DAY2, 6)).toMatchObject({ passed: true, correctCount: 34 })
    const history = await db.quizAttempt.findMany({ where: { userId: trainee.id, quiz: { key: 'FINAL' } }, orderBy: { startedAt: 'asc' }, select: { passed: true } })
    expect(history.map((attempt) => attempt.passed)).toEqual([false, true])
  })

  it('should mark the final quiz as passed in the plan', async () => {
    expect((await getPassedQuizKeys(db, trainee.id)).has('FINAL')).toBe(true)
    const state = buildPlanState(
      (await db.trainingPlanStep.findMany()).map((step) => step),
      await db.trainingStepProgress.findMany({ where: { enrollmentId } }),
      await getPassedQuizKeys(db, trainee.id),
    )
    expect(state.days.flatMap((day) => day.steps).find(({ step }) => step.quizKey === 'FINAL')?.done).toBe(true)
  })
})

describe('rule change', () => {
  let proposalId = ''

  it('should recompute the numeric answer from the new rule value', async () => {
    const rule = await ruleByKey('program-partnerski')
    const before = (await loadQuestionPool(db, ['architekci'])).find((question) => question.prompt.includes('12 000 zł netto'))
    const result = await updateRule(db, rule.id, { value: 12, changeNote: 'Prowizja 12%' }, admin)
    const after = (await loadQuestionPool(db, ['architekci'])).find((question) => question.prompt.includes('12 000 zł netto'))
    expect([before?.expected, after?.expected, result.autoUpdatedQuestions]).toEqual([1200, 1440, 1])
    proposalId = result.proposalIds[0]
  })

  it('should take the descriptive question out of the quizzes and send it to review', async () => {
    expect(await questionByKey('ar-05')).toMatchObject({ status: 'review', reviewReason: 'rule_changed' })
    expect((await loadQuestionPool(db, ['architekci'])).some((question) => question.prompt.startsWith('Biuro prosi o 10% rabatu'))).toBe(false)
  })

  it('should keep the history of the rule with author and previous value', async () => {
    const rule = await ruleByKey('program-partnerski')
    const versions = await db.knowledgeRuleVersion.findMany({ where: { ruleId: rule.id }, orderBy: { version: 'asc' } })
    expect(versions.map((version) => [version.version, version.value, version.authorName])).toEqual([
      [1, 10, 'Admin'],
      [2, 12, 'Admin'],
    ])
  })

  it('should tell the person who passed the topic and give them the recomputed question as a control question', async () => {
    const rule = await ruleByKey('program-partnerski')
    const notices = await db.knowledgeChangeNotice.findMany({ where: { ruleId: rule.id } })
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ userId: trainee.id, ruleVersion: 2, status: 'pending', questionId: (await questionByKey('ar-01')).id })
  })

  it('should not notify a person who has not passed the topic', async () => {
    expect(await db.knowledgeChangeNotice.count({ where: { userId: colleague.id } })).toBe(0)
  })

  it('should leave questions and people alone after a typo-level correction', async () => {
    const rule = await ruleByKey('szt-zapas')
    const result = await updateRule(db, rule.id, { body: `${rule.body} `.trimEnd() + '.', minor: true }, admin)
    expect(result).toMatchObject({ contentChanged: true, questionsSentToReview: 0, noticedUsers: 0 })
    expect(await db.quizQuestion.count({ where: { ruleId: rule.id, status: 'review' } })).toBe(0)
  })

  it('should not call the model when the API key is missing', async () => {
    const previous = process.env.ANTHROPIC_API_KEY
    delete process.env.ANTHROPIC_API_KEY
    try {
      expect(await generateProposal(db, proposalId)).toBe('disabled')
    } finally {
      if (previous !== undefined) process.env.ANTHROPIC_API_KEY = previous
    }
  })

  it('should store a suggestion without changing the question', async () => {
    const original = await questionByKey('ar-05')
    const fake: ProposalModelCall = async () => ({
      model: 'fake-model',
      refused: false,
      output: {
        prompt: 'Biuro prosi o 12% rabatu i prowizję jednocześnie. Co odpowiadasz?',
        options: contentOfQuestion(original).options,
        correct: contentOfQuestion(original).correct,
        answerExpr: null,
        answerUnit: null,
        explanation: 'Program partnerski to prowizja albo rabat.',
        changeSummary: 'Zmieniono 10% na 12%.',
      },
    })
    expect(await generateProposal(db, proposalId, fake)).toBe('ready')
    const proposal = await db.quizQuestionProposal.findUniqueOrThrow({ where: { id: proposalId } })
    expect(parseStoredProposal(proposal.proposedJson)?.content.prompt).toContain('12%')
    expect(await questionByKey('ar-05')).toMatchObject({ status: 'review', prompt: original.prompt, version: original.version })
  })

  it('should replace the question only when a person approves the suggestion', async () => {
    const original = await questionByKey('ar-05')
    const proposal = await db.quizQuestionProposal.findUniqueOrThrow({ where: { id: proposalId } })
    await approveQuestion(db, { questionId: original.id, content: parseStoredProposal(proposal.proposedJson)!.content, proposalId }, admin)
    expect(await questionByKey('ar-05')).toMatchObject({ status: 'active', version: original.version + 1, approvedByName: 'Admin' })
    expect((await questionByKey('ar-05')).prompt).toContain('12%')
    expect((await db.quizQuestionProposal.findUniqueOrThrow({ where: { id: proposalId } })).status).toBe('approved')
  })

  it('should mark a refused suggestion as failed and keep the question in review', async () => {
    const rule = await ruleByKey('program-partnerski')
    const result = await updateRule(db, rule.id, { value: 10, changeNote: 'Powrót do 10%' }, admin)
    const refused: ProposalModelCall = async () => ({ model: 'fake-model', refused: true, output: null })
    expect(await generateProposal(db, result.proposalIds[0], refused)).toBe('failed')
    expect((await questionByKey('ar-05')).status).toBe('review')
  })

  it('should reject a suggested numeric formula that cannot be computed', async () => {
    const rule = await ruleByKey('szt-zapas')
    // A new unit changes what the numeric questions ask, so they go to review too.
    const result = await updateRule(db, rule.id, { unit: 'proc.', changeNote: 'test jednostki' }, admin)
    const numeric = await db.quizQuestionProposal.findFirstOrThrow({ where: { id: { in: result.proposalIds }, question: { kind: 'numeric' } } })
    const broken: ProposalModelCall = async () => ({
      model: 'fake-model',
      refused: false,
      output: { prompt: 'Ile metrów zamawiasz?', options: [], correct: [], answerExpr: '32 * (1 + nieznana / 100)', answerUnit: 'm', explanation: 'x', changeSummary: 'x' },
    })
    expect(await generateProposal(db, numeric.id, broken)).toBe('failed')
  })
})

describe('procedure change', () => {
  it('should keep the previous wording and send the question about the changed step to review', async () => {
    const question = await db.quizQuestion.findFirstOrThrow({ where: { articleId: { not: null }, stepNo: { not: null }, status: 'active' }, include: { article: true } })
    const article = question.article!
    const marker = `${question.stepNo}. `
    const index = article.content.indexOf(`\n${marker}`)
    expect(index).toBeGreaterThan(-1)
    const changed = article.content.slice(0, index + 1 + marker.length) + 'ZMIENIONY KROK: ' + article.content.slice(index + 1 + marker.length)
    await db.article.update({ where: { id: article.id }, data: { content: changed } })
    const proposalIds = await recordArticleChange(db, { id: article.id, title: article.title, content: article.content }, { id: article.id, title: article.title, content: changed }, admin)

    expect(proposalIds.length).toBeGreaterThan(0)
    expect(await db.quizQuestion.findUniqueOrThrow({ where: { id: question.id } })).toMatchObject({ status: 'review', reviewReason: 'step_changed' })
    expect(await db.articleVersion.findFirst({ where: { articleId: article.id } })).toMatchObject({ content: article.content, authorName: 'Admin' })
  })

  it('should record nothing when a procedure is saved without changes', async () => {
    const article = await db.article.findFirstOrThrow({ where: { category: 'customer-service' }, orderBy: { slug: 'desc' } })
    const state = { id: article.id, title: article.title, content: article.content }
    expect(await recordArticleChange(db, state, state, admin)).toEqual([])
    expect(await db.articleVersion.count({ where: { articleId: article.id } })).toBe(0)
  })
})
