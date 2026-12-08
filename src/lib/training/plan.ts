// Pure plan logic: what is done, what is locked, where the person is. No database access.

export const STEP_KINDS = ['learn', 'practice', 'task', 'quiz', 'assessment', 'meeting'] as const
export type StepKind = (typeof STEP_KINDS)[number]

export const STEP_KIND_LABELS: Record<string, string> = {
  learn: 'Nauka',
  practice: 'Ćwiczenie',
  task: 'Zadanie',
  quiz: 'Quiz',
  assessment: 'Ocena opiekuna',
  meeting: 'Rozmowa',
}

/** Steps the mentor confirms; the trainee cannot tick them. */
export const MENTOR_ONLY_KINDS = new Set(['quiz', 'assessment', 'meeting'])

export const FINAL_QUIZ_KEY = 'FINAL'

/**
 * Two steps are never settled by hand, also not when backfilling a person who started earlier:
 * the final quiz is taken in the app, and the simulation is settled by its recorded form.
 */
export function isAppOnlyStep(step: { kind: string; key: string; quizKey: string | null }): boolean {
  return step.quizKey === FINAL_QUIZ_KEY || (step.kind === 'assessment' && step.key.endsWith('-symulacja'))
}

export interface PlanStepLike {
  id: string
  key: string
  week: number
  day: number
  order: number
  kind: string
  title: string
  description: string | null
  linksJson: string
  quizKey: string | null
  gateQuizKeys: string
}

export interface StepProgressLike {
  stepId: string
  status: string
  completedAt: Date
  outsideApp: boolean
  note: string | null
  recordedByName: string
}

export interface StepLink {
  label: string
  href: string
}

export interface PlanStepState {
  step: PlanStepLike
  links: StepLink[]
  progress: StepProgressLike | null
  done: boolean
  /** A quiz step the mentor left "to be taken in the app": open, but it no longer blocks later days. */
  waived: boolean
}

export interface PlanDayState {
  day: number
  week: number
  locked: boolean
  missingQuizKeys: string[]
  steps: PlanStepState[]
  done: number
  total: number
}

export interface PlanState {
  days: PlanDayState[]
  done: number
  total: number
  percent: number
  /** First day with an open step (waived quizzes aside); null when the plan is finished. */
  currentDay: number | null
}

function parseJsonArray<T>(json: string, guard: (item: unknown) => item is T): T[] {
  try {
    const parsed: unknown = JSON.parse(json)
    return Array.isArray(parsed) ? parsed.filter(guard) : []
  } catch {
    return []
  }
}

const isString = (item: unknown): item is string => typeof item === 'string'
const isLink = (item: unknown): item is StepLink =>
  !!item && typeof item === 'object' && typeof (item as StepLink).label === 'string' && typeof (item as StepLink).href === 'string'

export function buildPlanState(steps: PlanStepLike[], progress: StepProgressLike[], passedQuizKeys: ReadonlySet<string>): PlanState {
  const progressByStep = new Map(progress.map((row) => [row.stepId, row]))
  // A gate opens when the quiz is passed, or when the mentor settled its step (done outside the app, or waived).
  const settledQuizKeys = new Set(passedQuizKeys)
  for (const step of steps) {
    if (step.quizKey && progressByStep.has(step.id)) settledQuizKeys.add(step.quizKey)
  }

  const byDay = new Map<number, PlanStepLike[]>()
  for (const step of [...steps].sort((a, b) => a.day - b.day || a.order - b.order)) {
    byDay.set(step.day, [...(byDay.get(step.day) ?? []), step])
  }

  const days: PlanDayState[] = [...byDay.entries()].map(([day, daySteps]) => {
    const gates = new Set(daySteps.flatMap((step) => parseJsonArray(step.gateQuizKeys, isString)))
    const missingQuizKeys = [...gates].filter((key) => !settledQuizKeys.has(key))
    const states = daySteps.map((step): PlanStepState => {
      const row = progressByStep.get(step.id) ?? null
      const quizPassed = !!step.quizKey && passedQuizKeys.has(step.quizKey)
      const done = quizPassed || row?.status === 'done'
      return { step, links: parseJsonArray(step.linksJson, isLink), progress: row, done, waived: !done && row?.status === 'waived' }
    })
    return {
      day,
      week: daySteps[0].week,
      locked: missingQuizKeys.length > 0,
      missingQuizKeys,
      steps: states,
      done: states.filter((state) => state.done).length,
      total: states.length,
    }
  })

  const total = steps.length
  const done = days.reduce((sum, day) => sum + day.done, 0)
  return {
    days,
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done * 100) / total),
    // Quizzes left "to be taken in the app" do not hold the person on an old day; they count only when nothing else is open.
    currentDay:
      days.find((day) => day.steps.some((state) => !state.done && !state.waived))?.day ?? days.find((day) => day.done < day.total)?.day ?? null,
  }
}

const isWeekday = (date: Date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6
const utcDate = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))

/** Calendar date of plan day N (Monday–Friday; day 1 is the start date or the next weekday). */
export function plannedDate(startDate: Date, day: number): Date {
  const cursor = utcDate(startDate)
  while (!isWeekday(cursor)) cursor.setUTCDate(cursor.getUTCDate() + 1)
  for (let passed = 1; passed < day; ) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    if (isWeekday(cursor)) passed += 1
  }
  return cursor
}

/** Which working day of the training `today` is (1-based); 0 before the start. */
export function workingDayNumber(startDate: Date, today: Date): number {
  const end = utcDate(today)
  const cursor = utcDate(startDate)
  let count = 0
  while (cursor <= end) {
    if (isWeekday(cursor)) count += 1
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return count
}

// ─── Mentor assessments ──────────────────────────────────────────────────────

export const SIMULATION_CHECKLIST = [
  { key: 'needs', label: 'Dopytał(a) o pomieszczenie, wymiary, użytkowanie, styl i budżet', required: false },
  { key: 'products', label: 'Dobrał(a) produkty z właściwych kategorii i uzasadnił(a) wybór', required: false },
  { key: 'differences', label: 'Poprawnie wyjaśnił(a) różnice między co najmniej dwoma produktami', required: false },
  { key: 'calculations', label: 'Poprawnie wyliczył(a) ilości: rolki, litry, metry, metraż tkanin', required: true },
  { key: 'accessories', label: 'Dodał(a) akcesoria: grunt, klej, akryl, narzędzia', required: false },
  { key: 'order', label: 'Podał(a) kolejność prac', required: false },
  { key: 'parameters', label: 'Nie podał(a) parametrów „na oko”: sprawdził(a) w karcie technicznej', required: true },
  { key: 'nextStep', label: 'Zakończył(a) rozmowę konkretnym kolejnym krokiem', required: false },
] as const

export const SIMULATION_PASS_SCORE = 7

/** 7 of 8, and both obligatory points (calculations, checking parameters) must be among them. */
export function scoreSimulation(checkedKeys: readonly string[]) {
  const checked = new Set(checkedKeys)
  const items = SIMULATION_CHECKLIST.map((item) => ({ ...item, checked: checked.has(item.key) }))
  const score = items.filter((item) => item.checked).length
  const missingRequired = items.filter((item) => item.required && !item.checked).map((item) => item.label)
  return {
    items,
    score,
    maxScore: SIMULATION_CHECKLIST.length,
    missingRequired,
    passed: score >= SIMULATION_PASS_SCORE && missingRequired.length === 0,
  }
}

export const ASSESSMENT_TARGETS = { email_reply: 10, offer: 3 } as const

export const GOAL_TEMPLATES: { milestoneDay: number; goals: string[] }[] = [
  {
    milestoneDay: 30,
    goals: [
      'Quizy produktowe Q1–Q7 zaliczone na 80%',
      'Bezbłędnie liczy rolki, listwy i farbę',
      'Obsługuje klientów w salonie z opiekunem',
      'Odpowiada na typowe maile po sprawdzeniu przez opiekuna',
    ],
  },
  {
    milestoneDay: 40,
    goals: [
      'Quiz końcowy na 85% i symulacja rozmowy 7 z 8',
      'Samodzielna obsługa klienta w salonie',
      'Maile z info@ i pulawska@ bez sprawdzania',
      'Oferta w Subiekcie GT bez poprawek',
    ],
  },
  {
    milestoneDay: 60,
    goals: [
      'Odpowiedzi na maile do końca dnia roboczego (wyjątkowo następnego)',
      'Po każdej próbce telefon w ciągu 5–7 dni',
      'Żadnej oferty z błędem ilości',
    ],
  },
  {
    milestoneDay: 90,
    goals: [
      'Samodzielnie prowadzi reklamację do zamknięcia w 7–10 dni',
      'Rabaty tylko w ramach zasad (do 10%, od 3000 zł)',
      'Pierwsze cele sprzedażowe ustalone na podstawie danych z tych 3 miesięcy',
    ],
  },
]
