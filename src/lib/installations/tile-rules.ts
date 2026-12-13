import type { FormQuestion, FormAnswerValue } from './form-visibility'

type Values = Record<string, FormAnswerValue | undefined>

export function expandTileQuestions<T extends FormQuestion>(questions: T[], roomCount: number): T[] {
  const room = questions.filter(q => q.key.startsWith('wd_r0_'))
  const first = room[0]
  return questions.flatMap(q => {
    if (!q.key.startsWith('wd_r0_')) return [q]
    if (q !== first) return []
    return Array.from({ length: roomCount }, (_, index) => {
      const roomKey = (key: string) => key.replace(/^wd_r0_/, 'wd_r' + index + '_')
      return room.map(item => ({
        ...item, key: roomKey(item.key),
        ...(item.condition ? { condition: { ...item.condition, questionKey: roomKey(item.condition.questionKey) } } : {}),
      }))
    }).flat()
  })
}

export function roomQuestionLabel(label: string, key: string, rooms?: { name: string }[]) {
  const index = /^wd_r(\d+)_/.exec(key)?.[1]
  const room = index !== undefined && rooms?.[Number(index)]
  return room ? room.name + ' · ' + label : label
}

/** Only actual problems enter the blocking clarification workflow. */
export function tileConcerns(questions: FormQuestion[], values: Values) {
  const concerns: { questionKey: string; reasonCode: string; reason: string }[] = []
  const keys = new Set(questions.map(q => q.key))
  for (const q of questions) {
    const value = values[q.key]
    function ask(reasonCode: string, reason: string) {
      concerns.push({ questionKey: q.key, reasonCode, reason })
    }
    if (q.key === 'wd_correction' && value) ask('SCOPE_CORRECTION', 'Klient zgłosił zmianę zakresu prac.')
    const match = /^(wd_r\d+_)(.+)$/.exec(q.key)
    if (!match) continue
    const [, prefix, field] = match
    if (field === 'primed' && (!keys.has(prefix + 'surface') || !keys.has(prefix + 'items'))) {
      ask('PARTIAL_CHECK', 'Formularz pomija część danych o ścianie. Potwierdź warunki z klientem.')
    }
    if (value === 'UNKNOWN' || value === 'Nie wiem' || (Array.isArray(value) && value.includes('Nie wiem'))) {
      ask('CLIENT_UNKNOWN', 'Klient wskazał odpowiedź „Nie wiem”.')
    } else if (field === 'primed' && value === 'NO') {
      ask('PRIMER_REQUIRED', 'Ściana nie została zagruntowana pod tapetę.')
    } else if (field === 'surface' && value && !q.options?.slice(0, 2).includes(String(value))) {
      ask('CHECK_SURFACE', 'Sprawdź przygotowanie podłoża.')
    } else if (field === 'items' && Array.isArray(value)) {
      for (const item of value) {
        const kind = q.tileMeta?.[q.options?.indexOf(item) ?? -1]?.kind
        if (kind === 'damage' || (!kind && item === 'Uszkodzenia')) ask('WALL_DAMAGE', 'Ustal sposób naprawy uszkodzeń ściany.')
        if (kind === 'moisture' || (!kind && item === 'Wilgoć')) ask('WALL_MOISTURE', 'Ustal przyczynę zawilgocenia ściany.')
      }
    } else if ((field === 'depth' || field === 'height') && !value) {
      ask('CHECK_MEASUREMENT', 'Potwierdź brakujący wymiar przed montażem.')
    } else if (value && field.startsWith('custom_' + value + '_')) {
      ask('CUSTOM_ANSWER', 'Odpowiedź wymaga ustalenia zgodnie z regułą formularza.')
    }
  }
  return concerns
}
