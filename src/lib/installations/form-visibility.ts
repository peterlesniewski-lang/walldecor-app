export type FormAnswerValue = string | string[]

export type FormQuestion = {
  key: string
  type: 'YES_NO_UNKNOWN' | 'NUMBER' | 'DIMENSION' | 'TEXT' | 'SINGLE' | 'MULTI' | 'FILE'
  label: string
  help?: string
  required?: boolean
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH'
  options?: readonly string[]
  tileMeta?: { kind: string; suggest: boolean; highlight: boolean }[]
  condition?: { templateId?: string; questionKey: string; equals: string }
}

/** A single tile or one of a configured set (e.g. removable fixtures). */
export function tileTargets(parent: FormQuestion, equals: string): string[] {
  if (parent.type !== 'MULTI' || !/^wd_r\d+_items$/.test(parent.key)) return []
  if (parent.options?.includes(equals)) return [equals]
  if (!equals.startsWith('any:')) return []
  try {
    const choices: unknown = JSON.parse(equals.slice(4))
    if (Array.isArray(choices) && choices.every(item => typeof item === 'string' && parent.options?.includes(item))) {
      return choices
    }
  } catch { /* An invalid target cannot expose a child question. */ }
  return []
}

type FormAnswers = Record<string, FormAnswerValue | undefined>

/**
 * Evaluates every condition through its complete ancestor chain. This means a
 * stale value on an invisible parent can never reveal a descendant.
 */
export function evaluateVisibleFormQuestions(
  questions: readonly FormQuestion[],
  answers: FormAnswers,
): FormQuestion[] {
  const questionsByKey = new Map(questions.map((question) => [question.key, question]))
  const visibility = new Map<string, boolean>()
  const evaluating = new Set<string>()

  function isVisible(question: FormQuestion): boolean {
    const cached = visibility.get(question.key)
    if (cached !== undefined) return cached
    if (evaluating.has(question.key)) return false
    evaluating.add(question.key)

    const condition = question.condition
    const parent = condition ? questionsByKey.get(condition.questionKey) : undefined
    const value = condition ? answers[condition.questionKey] : undefined
    const result = !condition || (
      parent !== undefined &&
      isVisible(parent) &&
      (Array.isArray(value)
        ? tileTargets(parent, condition.equals).some(option => value.includes(option))
        : value === condition.equals && parent.type !== 'MULTI')
    )

    evaluating.delete(question.key)
    visibility.set(question.key, result)
    return result
  }

  return questions.filter(isVisible)
}

/** Returns only answers whose questions are visible in the current form path. */
export function filterVisibleAnswerValues(
  questions: readonly FormQuestion[],
  answers: FormAnswers,
): Record<string, FormAnswerValue> {
  const visibleKeys = new Set(evaluateVisibleFormQuestions(questions, answers).map((question) => question.key))
  return Object.fromEntries(
    Object.entries(answers).flatMap(([key, value]) => visibleKeys.has(key) && value !== undefined ? [[key, value]] : []),
  )
}
