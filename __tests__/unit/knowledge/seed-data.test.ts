// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { evaluateExpr } from '@/lib/knowledge/expr'
import {
  CASE_TYPES,
  SHEET_SUPPLIERS,
  caseTypeMarkdown,
  caseTypeSlug,
  extractReplyTemplate,
  parseQuestionLink,
  seedQuestionContent,
  seedQuestionIsActive,
  supplierIdentity,
} from '@/lib/knowledge/import'
import { parseProcedureSteps } from '@/lib/knowledge/questions'
import { supplierRuleKey } from '@/lib/knowledge/rules'
import { SEED_QUESTIONS } from '@/lib/knowledge/seed-data/questions'
import { SEED_QUIZZES, SEED_STEPS } from '@/lib/knowledge/seed-data/plan'
import { SEED_RULES, SUPPLIER_LEAD_TIMES } from '@/lib/knowledge/seed-data/rules'
import { TOPIC_KEYS } from '@/lib/knowledge/topics'

const ruleByKey = new Map(SEED_RULES.map((rule) => [rule.key, { value: rule.value ?? null, valueTo: rule.valueTo ?? null }]))
for (const supplier of SHEET_SUPPLIERS) {
  const { name } = supplierIdentity(supplier)
  const leadTime = SUPPLIER_LEAD_TIMES[name]
  if (supplier.leadTime.trim()) {
    ruleByKey.set(supplierRuleKey(name, 'leadTime'), { value: leadTime?.value ?? null, valueTo: leadTime?.valueTo ?? null })
  }
}
const stepsByCase = new Map(CASE_TYPES.map((caseType) => [caseType.no, parseProcedureSteps(caseTypeMarkdown(caseType))]))

describe('customer-service seed data', () => {
  it('should hold the 30 case types of the sheet with unique slugs', () => {
    expect(CASE_TYPES).toHaveLength(30)
    expect(new Set(CASE_TYPES.map(caseTypeSlug)).size).toBe(30)
  })

  it('should keep every numbered step of a case type readable as a procedure step', () => {
    for (const caseType of CASE_TYPES) {
      const numbered = caseType.steps.split('\n').filter((line) => /^\d+\.\s/.test(line.trim())).length
      expect(stepsByCase.get(caseType.no)?.size, `typ ${caseType.no}`).toBe(numbered)
    }
  })

  it('should return the reply template as the plain text of the sheet', () => {
    for (const caseType of CASE_TYPES) {
      const expected = caseType.template.split('\n').map((line) => line.trim()).join('\n').trim()
      expect(extractReplyTemplate(caseTypeMarkdown(caseType)), `typ ${caseType.no}`).toBe(expected)
    }
  })

  it('should not import the columns describing what was seen in e-mails', () => {
    expect(Object.keys(CASE_TYPES[0]).sort()).toEqual(['before', 'escalation', 'no', 'steps', 'template', 'title'])
  })

  it('should have unique rule keys on known topics', () => {
    expect(new Set(SEED_RULES.map((rule) => rule.key)).size).toBe(SEED_RULES.length)
    for (const rule of SEED_RULES) expect(TOPIC_KEYS, rule.key).toContain(rule.topic)
  })

  it('should link every rule only to existing case types', () => {
    for (const rule of SEED_RULES) {
      for (const no of rule.cases ?? []) expect(stepsByCase.has(no), `${rule.key} → typ ${no}`).toBe(true)
    }
  })

  it('should give a numeric lead time only to suppliers present in the sheet', () => {
    const names = new Set(SHEET_SUPPLIERS.map((supplier) => supplierIdentity(supplier).name))
    for (const name of Object.keys(SUPPLIER_LEAD_TIMES)) expect(names, name).toContain(name)
  })

  it('should have unique question keys and valid content', () => {
    expect(new Set(SEED_QUESTIONS.map((question) => question.key)).size).toBe(SEED_QUESTIONS.length)
    for (const question of SEED_QUESTIONS) expect(() => seedQuestionContent(question), question.key).not.toThrow()
  })

  it('should point every question at an existing rule or procedure step', () => {
    for (const question of SEED_QUESTIONS) {
      const link = parseQuestionLink(question.link)
      if ('ruleKey' in link) expect(ruleByKey.has(link.ruleKey), `${question.key} → ${link.ruleKey}`).toBe(true)
      else expect(stepsByCase.get(link.caseNo)?.has(link.stepNo), `${question.key} → ${question.link}`).toBe(true)
    }
  })

  it('should compute every numeric answer from its rule', () => {
    for (const question of SEED_QUESTIONS.filter((candidate) => candidate.kind === 'numeric')) {
      const link = parseQuestionLink(question.link)
      const rule = 'ruleKey' in link ? ruleByKey.get(link.ruleKey) : undefined
      expect(() => evaluateExpr(question.answerExpr!, rule ?? { value: null, valueTo: null }), question.key).not.toThrow()
    }
  })

  it('should compute the roll examples of the onboarding materials', () => {
    const rolls = (key: string) => evaluateExpr(SEED_QUESTIONS.find((question) => question.key === key)!.answerExpr!, { value: null, valueTo: null })
    expect([rolls('tap-05'), rolls('tap-06')]).toEqual([4, 3])
  })

  it('should give every quiz at least as many questions as it asks', () => {
    for (const quiz of SEED_QUIZZES) {
      const pool = SEED_QUESTIONS.filter((question) => quiz.topics.includes(question.topic))
      expect(pool.length, quiz.key).toBeGreaterThanOrEqual(quiz.questionCount)
    }
  })

  it('should give the final quiz at least ten scenario questions', () => {
    expect(SEED_QUESTIONS.filter((question) => question.scenario).length).toBeGreaterThanOrEqual(10)
  })

  it('should leave only rule-computed numeric questions active at import', () => {
    const active = SEED_QUESTIONS.filter(seedQuestionIsActive)
    expect(active.every((question) => question.kind === 'numeric' && question.link.startsWith('r:'))).toBe(true)
    expect(seedQuestionIsActive(SEED_QUESTIONS.find((question) => question.key === 'tap-05')!)).toBe(false)
  })

  it('should build a 30-day plan with unique step keys and known quizzes', () => {
    expect(new Set(SEED_STEPS.map((step) => step.key)).size).toBe(SEED_STEPS.length)
    expect(new Set(SEED_STEPS.map((step) => step.day)).size).toBe(30)
    const quizKeys = new Set(SEED_QUIZZES.map((quiz) => quiz.key))
    for (const step of SEED_STEPS) {
      if (step.quizKey) expect(quizKeys, step.key).toContain(step.quizKey)
      for (const gate of step.gateQuizKeys ?? []) expect(quizKeys, step.key).toContain(gate)
    }
    expect(SEED_STEPS.filter((step) => step.quizKey).map((step) => step.quizKey).sort()).toEqual([...quizKeys].sort())
  })

  it('should send the trainee to the template library in week 1 instead of listing collections', () => {
    const step = SEED_STEPS.find((candidate) => candidate.key === 'd05-biblioteka')
    expect(step?.week).toBe(1)
    expect(step?.links?.[0].href).toBe('/biblioteka')
  })
})
