// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { evaluateExpr, formatRuleValue, inflectUnit, numericAnswerMatches, parseNumericAnswer } from '@/lib/knowledge/expr'
import {
  buildPlanState,
  isAppOnlyStep,
  plannedDate,
  scoreSimulation,
  workingDayNumber,
  type PlanStepLike,
  type StepProgressLike,
} from '@/lib/training/plan'
import { gradeAnswer, gradeAttempt, pickQuestions, warsawDay, type ServedQuestion } from '@/lib/training/quiz'

function step(id: string, day: number, extra: Partial<PlanStepLike> = {}): PlanStepLike {
  return {
    id,
    key: id,
    week: Math.ceil(day / 5),
    day,
    order: 1,
    kind: 'learn',
    title: id,
    description: null,
    linksJson: '[]',
    quizKey: null,
    gateQuizKeys: '[]',
    ...extra,
  }
}

function progress(stepId: string, status = 'done'): StepProgressLike {
  return { stepId, status, completedAt: new Date('2026-12-01T12:00:00Z'), outsideApp: false, note: null, recordedByName: 'Test' }
}

const PLAN = [
  step('d1-learn', 1),
  step('d1-quiz', 1, { kind: 'quiz', quizKey: 'Q1', order: 2 }),
  step('d2-learn', 2, { gateQuizKeys: '["Q1"]' }),
  step('d3-learn', 3, { gateQuizKeys: '["Q1"]' }),
]

describe('training plan state', () => {
  it('should lock a day whose gate quiz is not passed', () => {
    const state = buildPlanState(PLAN, [], new Set())
    expect(state.days.find((day) => day.day === 2)?.locked).toBe(true)
  })

  it('should open the day once the gate quiz is passed', () => {
    const state = buildPlanState(PLAN, [], new Set(['Q1']))
    expect(state.days.find((day) => day.day === 2)?.locked).toBe(false)
  })

  it('should open later days when the mentor leaves the quiz to be taken in the app', () => {
    const state = buildPlanState(PLAN, [progress('d1-quiz', 'waived')], new Set())
    expect(state.days.find((day) => day.day === 2)?.locked).toBe(false)
  })

  it('should not count a waived quiz as done', () => {
    const state = buildPlanState(PLAN, [progress('d1-learn'), progress('d1-quiz', 'waived')], new Set())
    expect(state.days[0]).toMatchObject({ done: 1, total: 2 })
  })

  it('should not hold the current day on a quiz that was left for later', () => {
    const state = buildPlanState(PLAN, [progress('d1-learn'), progress('d1-quiz', 'waived'), progress('d2-learn')], new Set())
    expect(state.currentDay).toBe(3)
  })

  it('should point back at the waived quiz when nothing else is open', () => {
    const state = buildPlanState(PLAN, [progress('d1-learn'), progress('d1-quiz', 'waived'), progress('d2-learn'), progress('d3-learn')], new Set())
    expect(state.currentDay).toBe(1)
  })

  it('should report a finished plan with no current day', () => {
    const state = buildPlanState(PLAN, [progress('d1-learn'), progress('d2-learn'), progress('d3-learn')], new Set(['Q1']))
    expect(state).toMatchObject({ currentDay: null, percent: 100 })
  })

  it('should treat the final quiz as settled only in the app', () => {
    expect(isAppOnlyStep({ kind: 'quiz', key: 'd29-quiz-final', quizKey: 'FINAL' })).toBe(true)
  })

  it('should treat the simulation as settled only by its form', () => {
    expect(isAppOnlyStep({ kind: 'assessment', key: 'd10-symulacja', quizKey: null })).toBe(true)
  })

  it('should let an ordinary quiz be settled by the mentor', () => {
    expect(isAppOnlyStep({ kind: 'quiz', key: 'd1-quiz-q1', quizKey: 'Q1' })).toBe(false)
  })
})

describe('training calendar', () => {
  it('should skip the weekend when counting plan days', () => {
    // 2026-11-23 is a Monday; plan day 6 is the next Monday.
    expect(plannedDate(new Date('2026-11-23T12:00:00Z'), 6).toISOString().slice(0, 10)).toBe('2026-11-30')
  })

  it('should move a Saturday start to Monday', () => {
    expect(plannedDate(new Date('2026-11-21T12:00:00Z'), 1).toISOString().slice(0, 10)).toBe('2026-11-23')
  })

  it('should count working days across the turn of the year', () => {
    // Mon 28 Dec 2026 … Mon 4 Jan 2027: six working days.
    expect(workingDayNumber(new Date('2026-12-28T12:00:00Z'), new Date('2027-01-04T12:00:00Z'))).toBe(6)
  })

  it('should return zero before the start date', () => {
    expect(workingDayNumber(new Date('2026-12-28T12:00:00Z'), new Date('2026-12-24T12:00:00Z'))).toBe(0)
  })

  it('should use the Polish calendar day for the daily attempt limit', () => {
    // 23:30 UTC is already the next day in Warsaw.
    expect(warsawDay(new Date('2026-12-08T23:30:00Z'))).toBe('2026-12-09')
  })
})

describe('simulation scoring', () => {
  const all = ['needs', 'products', 'differences', 'calculations', 'accessories', 'order', 'parameters', 'nextStep']

  it('should pass with 7 of 8 when both obligatory points are met', () => {
    expect(scoreSimulation(all.filter((key) => key !== 'nextStep'))).toMatchObject({ score: 7, passed: true })
  })

  it('should fail with 7 of 8 when the calculations point is missing', () => {
    expect(scoreSimulation(all.filter((key) => key !== 'calculations'))).toMatchObject({ score: 7, passed: false })
  })

  it('should fail with 7 of 8 when the parameters point is missing', () => {
    expect(scoreSimulation(all.filter((key) => key !== 'parameters')).passed).toBe(false)
  })

  it('should fail with 6 of 8', () => {
    expect(scoreSimulation(all.slice(2)).passed).toBe(false)
  })

  it('should ignore unknown checklist keys', () => {
    expect(scoreSimulation(['bogus']).score).toBe(0)
  })
})

function question(id: string, extra: Partial<ServedQuestion> = {}): ServedQuestion {
  return {
    id,
    topic: 'cena-rabaty',
    kind: 'choice',
    scenario: false,
    prompt: id,
    options: [
      { id: 'a', text: 'A' },
      { id: 'b', text: 'B' },
    ],
    correct: ['a'],
    expected: null,
    unit: null,
    tolerance: 0,
    explanation: null,
    ruleId: null,
    ruleTitle: null,
    articleSlug: null,
    articleTitle: null,
    ...extra,
  }
}

describe('quiz grading', () => {
  it('should accept the correct option', () => {
    expect(gradeAnswer(question('q'), 'a')).toBe(true)
  })

  it('should reject a multi answer with one option missing', () => {
    expect(gradeAnswer(question('q', { kind: 'multi', correct: ['a', 'b'] }), ['a'])).toBe(false)
  })

  it('should accept a multi answer regardless of order', () => {
    expect(gradeAnswer(question('q', { kind: 'multi', correct: ['a', 'b'] }), ['b', 'a'])).toBe(true)
  })

  it('should accept a numeric answer typed with a comma', () => {
    expect(gradeAnswer(question('q', { kind: 'numeric', expected: 35.2, tolerance: 0.05 }), '35,2')).toBe(true)
  })

  it('should treat a missing answer as wrong', () => {
    expect(gradeAnswer(question('q'), undefined)).toBe(false)
  })

  it('should pass 12 of 15 at the 80% threshold', () => {
    const questions = Array.from({ length: 15 }, (_, index) => question(`q${index}`))
    const answers = Object.fromEntries(questions.slice(0, 12).map((item) => [item.id, 'a']))
    expect(gradeAttempt(questions, answers, 80)).toMatchObject({ correctCount: 12, scorePercent: 80, passed: true })
  })

  it('should fail 33 of 40 at the 85% threshold although it rounds to 83%', () => {
    const questions = Array.from({ length: 40 }, (_, index) => question(`q${index}`))
    const answers = Object.fromEntries(questions.slice(0, 33).map((item) => [item.id, 'a']))
    expect(gradeAttempt(questions, answers, 85).passed).toBe(false)
  })

  it('should pass 34 of 40 at the 85% threshold', () => {
    const questions = Array.from({ length: 40 }, (_, index) => question(`q${index}`))
    const answers = Object.fromEntries(questions.slice(0, 34).map((item) => [item.id, 'a']))
    expect(gradeAttempt(questions, answers, 85).passed).toBe(true)
  })

  it('should never pass an attempt without questions', () => {
    expect(gradeAttempt([], {}, 80).passed).toBe(false)
  })

  it('should reserve places for scenario questions in the final quiz', () => {
    const pool = [
      ...Array.from({ length: 30 }, (_, index) => ({ id: `plain-${index}`, scenario: false })),
      ...Array.from({ length: 12 }, (_, index) => ({ id: `scene-${index}`, scenario: true })),
    ]
    const picked = pickQuestions(pool, 20, Math.random, 10)
    expect(picked.filter((item) => item.scenario).length).toBeGreaterThanOrEqual(10)
  })

  it('should draw exactly the requested number of distinct questions', () => {
    const pool = Array.from({ length: 30 }, (_, index) => ({ id: `q-${index}`, scenario: index % 3 === 0 }))
    expect(new Set(pickQuestions(pool, 15, Math.random, 4).map((item) => item.id)).size).toBe(15)
  })
})

describe('rule values', () => {
  it('should compute a numeric answer from the rule value', () => {
    expect(evaluateExpr('12000 * value / 100', { value: 10, valueTo: null })).toBe(1200)
  })

  it('should follow the rule when its value changes', () => {
    expect(evaluateExpr('12000 * value / 100', { value: 12, valueTo: null })).toBe(1440)
  })

  it('should handle a zero value', () => {
    expect(evaluateExpr('value * 5', { value: 0, valueTo: null })).toBe(0)
  })

  it('should handle a negative value (correction)', () => {
    expect(evaluateExpr('value + 100', { value: -30, valueTo: null })).toBe(70)
  })

  it('should refuse a formula that needs a value the rule does not have', () => {
    expect(() => evaluateExpr('value * 2', { value: null, valueTo: null })).toThrow()
  })

  it('should not match when no answer was given', () => {
    expect(numericAnswerMatches(parseNumericAnswer(''), 10)).toBe(false)
  })

  it('should format a percentage without a space', () => {
    expect(formatRuleValue({ value: 10, valueTo: null, unit: '%' })).toBe('10%')
  })

  it('should use the genitive plural for a range ending above four', () => {
    expect(formatRuleValue({ value: 4, valueTo: 8, unit: 'tygodnie' })).toBe('4–8 tygodni')
  })

  it('should keep the stored form for counts of two to four', () => {
    expect(formatRuleValue({ value: 2, valueTo: 3, unit: 'dni robocze' })).toBe('2–3 dni robocze')
  })

  it('should use the 2–4 form for 24 months but not for 12', () => {
    expect([inflectUnit('miesiące', 24), inflectUnit('miesiące', 12)]).toEqual(['miesiące', 'miesięcy'])
  })

  it('should leave an unknown unit unchanged', () => {
    expect(inflectUnit('zł netto', 500)).toBe('zł netto')
  })
})
