import type { FormAnswerValue, FormQuestion } from './form-visibility'

type Scope = { name: string; products: readonly { name: string }[] }
type Room = { name: string; scopes: readonly Scope[] }

export type PreparationContext = {
  primerKeys: string[]
  rooms: Array<{ index: number; name: string; product?: string }>
  primed?: 'Tak' | 'Nie' | 'Nie wiem'
}

// The public snapshot has no category ID or semantic question IDs. These
// hints control a help link only, never submission, readiness or validation.
function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, ' ').trim()
}

function wallpaper(text: string) {
  return /\b(?:(?:foto)?tapet(?:a|y|e|ami|om|ach|owanie|owania|owaniu|owac|ujemy)|wallpapers?)\b/.test(text)
}

function wallpaperScope(scope: Scope) {
  const name = normalize(scope.name)
  if (wallpaper(name)) return true
  return scope.products.some((product) => /^(?:foto)?tapet[ay] |^wallpaper /.test(normalize(product.name) + ' '))
}

function isPrimer(question: FormQuestion) {
  if (question.type !== 'YES_NO_UNKNOWN' && question.type !== 'SINGLE') return false
  const label = normalize(question.label)
  if (/\b(?:podlog\w*|sufit\w*|drzwi\w*|listw\w*|sztukater\w*)\b/.test(label)) return false
  return /\b(?:za)?grunt(?:owan\w*|uj\w*)?\b/.test(label) ||
    /^(?:(?:wall|surface|sciana|tapeta|wallpaper) )?(?:primed|primer|grunt|gruntowanie)$/.test(normalize(question.key))
}

function confirmedAnswer(question: FormQuestion, answer: FormAnswerValue | undefined): PreparationContext['primed'] {
  // A question about a planned service ("czy zlecić gruntowanie?") is not
  // confirmation that the surface was primed, even when its key is "grunt".
  const text = normalize(question.label)
  if (!/\bzagruntowan[aye]\b/.test(text) || /\b(nie|bedzie|beda|ma|maja|powinna|powinny)\b/.test(text)) return
  if (question.type === 'YES_NO_UNKNOWN') {
    if (answer === 'YES') return 'Tak'
    if (answer === 'NO') return 'Nie'
    if (answer === 'UNKNOWN') return 'Nie wiem'
  }
  if (question.type === 'SINGLE' && typeof answer === 'string' && question.options?.includes(answer)) {
    if (answer === 'Tak' || answer === 'Nie' || answer === 'Nie wiem') return answer
  }
}

/** Pass the currently visible path, not all questions in the snapshot. */
export function getPreparationContext(
  rooms: readonly Room[],
  visible: readonly FormQuestion[],
  answers: Readonly<Record<string, FormAnswerValue | undefined>>,
): PreparationContext | null {
  const targets: PreparationContext['rooms'] = []
  rooms.forEach((room, index) => {
    const scopes = room.scopes.filter(wallpaperScope)
    if (!scopes.length) return
    const products = scopes.flatMap((scope) => scope.products)
    targets.push({ index, name: room.name, product: products.length === 1 ? products[0].name : undefined })
  })
  const primers = visible.filter(isPrimer)
  if (!targets.length) {
    // Older orders can have a wallpaper questionnaire but no catalogue scopes.
    if (!primers.some((q) => wallpaper(normalize(q.label)))) return null
    if (rooms.length === 1 && !rooms[0].scopes.length) targets.push({ index: 0, name: rooms[0].name })
    else targets.push({ index: -1, name: 'Przygotowanie ściany' })
  }
  const single = primers.length === 1 && rooms.length <= 1 && targets.length === 1
  return {
    primerKeys: primers.map((q) => q.key),
    rooms: targets,
    primed: single ? confirmedAnswer(primers[0], answers[primers[0].key]) : undefined,
  }
}
