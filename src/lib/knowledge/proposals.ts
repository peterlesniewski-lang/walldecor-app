import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import type { PrismaClient } from '@/generated/prisma'
import { evaluateExpr, formatRuleValue } from '@/lib/knowledge/expr'
import { contentOfQuestion, questionContentSchema, type QuestionContent } from '@/lib/knowledge/questions'

// Suggestions for questions taken out of quizzes after a rule or a procedure step changed.
// A suggestion is only ever stored on QuizQuestionProposal; it reaches a quiz when a person
// approves it (approveQuestion). Without ANTHROPIC_API_KEY nothing is called and the question
// simply waits for a hand-written correction.

export const PROPOSAL_MODEL = process.env.KNOWLEDGE_AI_MODEL?.trim() || 'claude-opus-5-5'

export const proposalsEnabled = () => !!process.env.ANTHROPIC_API_KEY?.trim()

/** The shape requested from the model. Kind and the scenario flag stay as in the original question. */
const proposalOutputSchema = z.object({
  prompt: z.string(),
  options: z.array(z.object({ id: z.string(), text: z.string() })),
  correct: z.array(z.string()),
  answerExpr: z.string().nullable(),
  answerUnit: z.string().nullable(),
  explanation: z.string(),
  changeSummary: z.string(),
})
export type ProposalOutput = z.infer<typeof proposalOutputSchema>

export interface StoredProposal {
  content: QuestionContent
  changeSummary: string
}

export function parseStoredProposal(json: string | null | undefined): StoredProposal | null {
  if (!json) return null
  try {
    const raw = JSON.parse(json) as { content?: unknown; changeSummary?: unknown }
    const content = questionContentSchema.safeParse(raw.content)
    if (!content.success) return null
    return { content: content.data, changeSummary: typeof raw.changeSummary === 'string' ? raw.changeSummary : '' }
  } catch {
    return null
  }
}

export type ProposalModelCall = (request: { system: string; user: string }) => Promise<{
  output: ProposalOutput | null
  model: string
  refused: boolean
}>

const SYSTEM_PROMPT = `Pomagasz opiekunowi szkolenia w WallDecor, sieci salonów z dekoracją ścian (tapety, sztukateria, farby, tynki dekoracyjne, tkaniny). Nowi doradcy uczą się zasad obsługi klienta i zdają z nich quizy.

Zasada albo krok procedury, do którego odnosi się pytanie quizowe, właśnie się zmienił. Pytanie zostało wyłączone z quizów. Twoim zadaniem jest przygotować propozycję nowej wersji pytania, zgodną z aktualnym brzmieniem. Propozycję przeczyta i zatwierdzi albo odrzuci człowiek, więc ma być gotowa do użycia bez poprawek, ale nie musisz niczego uzasadniać poza krótkim opisem zmiany.

Jak pisać:
- Po polsku, prostym językiem, tak jak mówi się w salonie. Zwracaj się do doradcy per „Ty”.
- Zachowaj typ pytania i to, co ono sprawdza. Zmieniaj tylko to, co przestało być prawdą albo stało się mylące po zmianie. Jeżeli pytanie nadal jest poprawne, oddaj je bez zmian i napisz to w opisie zmiany.
- Opieraj się wyłącznie na treści zasady lub kroku podanej poniżej. Nie dopisuj cen, terminów ani wyjątków, których tam nie ma.
- Pytanie wyboru: zachowaj liczbę odpowiedzi i ich identyfikatory (a, b, c…). Błędne odpowiedzi mają być wiarygodne, ale jednoznacznie błędne według aktualnej zasady. Stara wartość zasady dobrze nadaje się na błędną odpowiedź.
- Pytanie liczbowe: poprawna odpowiedź jest liczona wzorem z wartości zasady, żeby sama podążała za kolejnymi zmianami. We wzorze używaj zmiennych value (wartość zasady) i valueTo (górna granica zakresu), działań + - * / z nawiasami oraz funkcji ceil, floor, round, min, max. Nie wpisuj wartości zasady jako liczby na sztywno. Pola options i correct zostaw puste.
- Dla pytań wyboru answerExpr i answerUnit ustaw na null.
- explanation: jedno lub dwa zdania, które doradca zobaczy po odpowiedzi; mają mówić, jak jest według zasady.
- changeSummary: jedno zdanie dla opiekuna o tym, co zmieniłeś w pytaniu i dlaczego.`

function describeRule(rule: { title: string; body: string; value: number | null; valueTo: number | null; unit: string | null }) {
  const value = formatRuleValue(rule)
  return [`Temat: ${rule.title}`, `Treść: ${rule.body}`, value ? `Wartość: ${value}` : null].filter(Boolean).join('\n')
}

type RuleSnapshot = { title: string; body: string; value: number | null; valueTo: number | null; unit: string | null }

/** Exported for tests: the user message built from what changed and the question as it was. */
export function buildProposalRequest(input: {
  reason: string
  contextJson: string
  question: QuestionContent
  currentRule: RuleSnapshot | null
}) {
  let context: Record<string, unknown> = {}
  try {
    context = JSON.parse(input.contextJson) as Record<string, unknown>
  } catch {
    // An unreadable context still leaves the current rule and the question to work from.
  }
  const parts: string[] = []
  if (input.reason === 'step_changed') {
    parts.push(
      `<zmiana rodzaj="krok procedury">\nProcedura: ${String(context.procedure ?? '')}\nKrok: ${context.stepNo ?? 'cała procedura'}\n\nByło:\n${String(context.before ?? '(brak)')}\n\nJest:\n${String(context.after ?? '(krok usunięty)')}\n</zmiana>`,
    )
  } else {
    const before = context.before as RuleSnapshot | undefined
    const after = input.currentRule ?? (context.after as RuleSnapshot | undefined)
    parts.push(
      `<zmiana rodzaj="zasada">\nByło:\n${before ? describeRule(before) : '(brak)'}\n\nJest:\n${after ? describeRule(after) : '(brak)'}\n</zmiana>`,
    )
  }
  const { question } = input
  parts.push(
    `<pytanie typ="${question.kind}"${question.scenario ? ' scenka="tak"' : ''}>\n${JSON.stringify(
      {
        prompt: question.prompt,
        options: question.options,
        correct: question.correct,
        answerExpr: question.answerExpr ?? null,
        answerUnit: question.answerUnit ?? null,
        explanation: question.explanation ?? null,
      },
      null,
      2,
    )}\n</pytanie>`,
  )
  parts.push('Przygotuj propozycję nowej wersji tego pytania.')
  return parts.join('\n\n')
}

const callClaude: ProposalModelCall = async ({ system, user }) => {
  // Credentials come from ANTHROPIC_API_KEY in the environment.
  const client = new Anthropic()
  const response = await client.beta.messages.parse({
    model: PROPOSAL_MODEL,
    max_tokens: 16000,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort: 'medium', format: betaZodOutputFormat(proposalOutputSchema) },
    // If the model declines for policy reasons, the API retries on its default substitute model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  })
  return { output: response.parsed_output ?? null, model: response.model, refused: response.stop_reason === 'refusal' }
}

function describeFailure(error: unknown) {
  if (error instanceof Anthropic.AuthenticationError) return 'Klucz API został odrzucony. Sprawdź ANTHROPIC_API_KEY.'
  if (error instanceof Anthropic.PermissionDeniedError) return 'Klucz API nie ma dostępu do tego modelu.'
  if (error instanceof Anthropic.RateLimitError) return 'Limit zapytań do API został przekroczony. Spróbuj ponownie za chwilę.'
  if (error instanceof Anthropic.APIConnectionError) return 'Brak połączenia z API. Spróbuj ponownie.'
  if (error instanceof Anthropic.APIError) return `API zwróciło błąd ${error.status ?? ''}`.trim() + '.'
  return 'Nie udało się przygotować propozycji.'
}

export type ProposalOutcome = 'ready' | 'failed' | 'skipped' | 'disabled'

/**
 * Prepares the suggestion for one proposal row. Never touches the question itself.
 * `call` is injectable so the flow can be tested without the network.
 */
export async function generateProposal(db: PrismaClient, proposalId: string, call: ProposalModelCall = callClaude): Promise<ProposalOutcome> {
  const proposal = await db.quizQuestionProposal.findUnique({
    where: { id: proposalId },
    include: { question: { include: { rule: true } } },
  })
  if (!proposal || !['pending', 'failed'].includes(proposal.status)) return 'skipped'
  if (call === callClaude && !proposalsEnabled()) return 'disabled'

  const original = contentOfQuestion(proposal.question)
  const rule = proposal.question.rule
  const fail = async (aiError: string) => {
    await db.quizQuestionProposal.update({ where: { id: proposal.id }, data: { status: 'failed', aiError } })
    return 'failed' as const
  }

  try {
    const result = await call({
      system: SYSTEM_PROMPT,
      user: buildProposalRequest({ reason: proposal.reason, contextJson: proposal.contextJson, question: original, currentRule: rule }),
    })
    if (result.refused || !result.output) return fail('Model nie przygotował propozycji. Popraw pytanie ręcznie.')

    const numeric = original.kind === 'numeric'
    const content = questionContentSchema.safeParse({
      kind: original.kind,
      scenario: original.scenario,
      prompt: result.output.prompt,
      options: numeric ? [] : result.output.options,
      correct: numeric ? [] : result.output.correct,
      answerExpr: numeric ? result.output.answerExpr : null,
      answerUnit: numeric ? result.output.answerUnit : null,
      tolerance: original.tolerance,
      explanation: result.output.explanation,
    })
    if (!content.success) return fail('Propozycja nie spełnia wymagań pytania. Popraw pytanie ręcznie.')
    if (numeric) {
      try {
        evaluateExpr(content.data.answerExpr ?? '', rule ?? { value: null, valueTo: null })
      } catch {
        return fail('Zaproponowany wzór odpowiedzi nie daje się policzyć. Popraw pytanie ręcznie.')
      }
    }

    const stored: StoredProposal = { content: content.data, changeSummary: result.output.changeSummary.trim() }
    await db.quizQuestionProposal.update({
      where: { id: proposal.id },
      data: { status: 'ready', proposedJson: JSON.stringify(stored), aiModel: result.model, aiError: null },
    })
    return 'ready'
  } catch (error) {
    console.error('[knowledge] proposal generation failed', error instanceof Error ? error.message : error)
    return fail(describeFailure(error))
  }
}

export async function generateProposals(db: PrismaClient, proposalIds: string[]) {
  const outcomes: ProposalOutcome[] = []
  // One at a time: a rule rarely has more than a few questions, and this keeps within rate limits.
  for (const proposalId of proposalIds) outcomes.push(await generateProposal(db, proposalId))
  return outcomes
}
