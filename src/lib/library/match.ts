import { parts } from './names'
import type { NodeInfo } from './shop-api'

// Preserve edition numbers, word boundaries and significant punctuation.
const folded = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('ł', 'l')
    .replaceAll('&amp;', '&')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .trim()
    .replace(/\s+/g, ' ')
export const maker = (s: string) =>
  folded(s)
    .replace(/\s*&\s*/g, '&')
    .replace(/\.$/, '')
const key = (brand: string, title: string) => JSON.stringify([maker(brand), folded(title)])
export type Card = {
  id: number
  name: string
  brand: string
  menuHint: string
  review: string
  archived: boolean
  linked: number[]
  touched: boolean
}
export type Match = { id: number; brand: string; node?: NodeInfo; reason: string }
export function plan(cards: Card[], menu: NodeInfo[]): Match[] {
  const index = new Map<string, NodeInfo[]>()
  for (const node of menu) {
    const path = node.path.split('\\')
    if (
      path.length !== 4 ||
      path[0] !== 'Tapety' ||
      !['Producenci', 'Marki które kochamy'].includes(path[1]) ||
      folded(path[3]) !== folded(node.name)
    )
      continue
    const k = key(path[2], node.name)
    index.set(k, [...(index.get(k) || []), node])
  }
  const labels = cards.map((c) => ({ ...c, ...parts(c.name, c.brand) }))
  const counts = new Map<string, number>()
  const owners = new Map<number, Set<number>>()
  for (const c of labels) {
    const k = key(c.brand, c.title)
    counts.set(k, (counts.get(k) || 0) + 1)
    for (const n of [...c.linked, Number(c.menuHint)]) {
      if (!n) continue
      if (!owners.has(n)) owners.set(n, new Set())
      owners.get(n)!.add(c.id)
    }
  }
  return labels
    .filter((c) => !c.archived && !c.linked.length)
    .map((c) => {
      const k = key(c.brand, c.title),
        options = index.get(k) || [],
        node = options[0]
      let reason = ''
      if (c.touched) reason = 'Wcześniejsza decyzja lub odpięcie. Sprawdź ręcznie.'
      else if (c.review) reason = 'Najpierw wyjaśnij uwagę do importu.'
      else if (!c.brand) reason = 'Ustal producenta.'
      else if (counts.get(k) !== 1) reason = 'Kilka kart ma tę samą markę i nazwę.'
      else if (!options.length)
        reason = c.menuHint
          ? 'Numer z arkusza nie potwierdza marki i pełnej nazwy wydania.'
          : 'Brak dokładnej nazwy wydania w menu producenta.'
      else if (options.length > 1) reason = 'Kilka pozycji menu pasuje do nazwy.'
      else if (c.menuHint && c.menuHint.trim() !== String(node.id))
        reason = 'Inny numer w arkuszu. Sprawdź pozycję #' + node.id + '.'
      else if ([...(owners.get(node.id) || [])].some((id) => id !== c.id))
        reason = 'Numer #' + node.id + ' występuje też przy innej karcie.'
      return { id: c.id, brand: c.brand, node: reason ? undefined : node, reason }
    })
}
