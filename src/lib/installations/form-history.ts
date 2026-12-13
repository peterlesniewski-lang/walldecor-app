import { roomQuestionLabel } from './tile-rules'
import { displayFormAnswer } from './form-answer-display'
import { validateInstallationQuestionDefinitions } from './question-schema'
import { evaluateVisibleFormQuestions, type FormAnswerValue, type FormQuestion } from './form-visibility'

export type HistoricalAnswerInput = {
  questionKey: string
  questionType: string
  valueJson: string
  normalizedValue: string
  isUnknown: boolean
}

export type HistoricalAnswerView = {
  /** Kept only to match a historical answer to its immutable question. */
  questionKey: string
  label: string
  type: FormQuestion['type'] | 'ARCHIVED'
  value: FormAnswerValue | undefined
  displayValue: string
  isUnknown: boolean
}

const questionTypes = new Set<FormQuestion['type']>([
  'YES_NO_UNKNOWN', 'NUMBER', 'DIMENSION', 'TEXT', 'SINGLE', 'MULTI', 'FILE',
])

function knownQuestionType(value: string): FormQuestion['type'] | undefined {
  return questionTypes.has(value as FormQuestion['type']) ? value as FormQuestion['type'] : undefined
}

function fallbackValue(normalizedValue: string, questionType: FormQuestion['type'] | undefined): FormAnswerValue | undefined {
  if (!normalizedValue) return undefined
  if (questionType === 'MULTI') {
    const choices = normalizedValue.split('|').map((choice) => choice.trim()).filter(Boolean)
    return choices.length > 0 ? choices : undefined
  }
  return normalizedValue
}

function storedValue(answer: HistoricalAnswerInput, questionType?: FormQuestion['type']): FormAnswerValue | undefined {
  try {
    const parsed = JSON.parse(answer.valueJson) as { value?: unknown }
    if (typeof parsed.value === 'string') return parsed.value
    if (Array.isArray(parsed.value) && parsed.value.every((item) => typeof item === 'string')) return parsed.value
  } catch {
    // History remains readable when an old persisted row is malformed.
  }
  return fallbackValue(answer.normalizedValue, questionType)
}

/** A malformed old snapshot is not a reason to hide the whole revision. */
export function parseHistoricalSnapshotQuestions(schemaJson: string): FormQuestion[] {
  try {
    const parsed = JSON.parse(schemaJson) as { templateId?: unknown; questions?: unknown; tileRooms?: { name: string }[] }
    if (typeof parsed.templateId !== 'string' || !Array.isArray(parsed.questions)) return []
    return validateInstallationQuestionDefinitions(parsed.templateId, parsed.questions).map((question) => ({
      ...question,
      label: roomQuestionLabel(question.label, question.key, parsed.tileRooms),
      required: question.required === true,
    }))
  } catch {
    return []
  }
}

export function formatHistoricalAnswer(
  question: FormQuestion | undefined,
  answer: HistoricalAnswerInput,
): HistoricalAnswerView {
  const effectiveQuestionType = question?.type ?? knownQuestionType(answer.questionType) ?? 'TEXT'
  const value = storedValue(answer, effectiveQuestionType)
  return {
    questionKey: answer.questionKey,
    label: question?.label ?? 'Pytanie archiwalne',
    type: question?.type ?? 'ARCHIVED',
    value,
    displayValue: displayFormAnswer(value, effectiveQuestionType),
    isUnknown: answer.isUnknown,
  }
}

export function formatHistoricalRevisionContent(
  schemaJson: string,
  persistedAnswers: readonly HistoricalAnswerInput[],
) {
  const snapshotQuestions = parseHistoricalSnapshotQuestions(schemaJson)
  const questionsByKey = new Map(snapshotQuestions.map((question) => [question.key, question]))
  const answersByKey = new Map(persistedAnswers.map((answer) => [answer.questionKey, answer]))
  const values = Object.fromEntries(
    persistedAnswers.map((answer) => [
      answer.questionKey,
      storedValue(answer, questionsByKey.get(answer.questionKey)?.type ?? knownQuestionType(answer.questionType)),
    ]),
  ) as Record<string, FormAnswerValue | undefined>
  const visibleQuestions = evaluateVisibleFormQuestions(snapshotQuestions, values)
  const knownQuestionKeys = new Set(snapshotQuestions.map((question) => question.key))
  const readableAnswers = visibleQuestions.flatMap((question) => {
    const answer = answersByKey.get(question.key)
    return answer ? [formatHistoricalAnswer(question, answer)] : []
  })
  const archivedAnswers = persistedAnswers
    .filter((answer) => !knownQuestionKeys.has(answer.questionKey))
    .map((answer) => formatHistoricalAnswer(undefined, answer))

  return {
    questions: visibleQuestions,
    answers: [...readableAnswers, ...archivedAnswers],
  }
}
