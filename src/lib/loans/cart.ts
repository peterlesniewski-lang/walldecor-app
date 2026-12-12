import { normalize, type CatalogName, type LoanCopy } from './model'

// Positive IDs identify copies. Negative IDs identify cards issued by name during the transition.
export type Basket = { copies: LoanCopy[]; names: string[] }
export const basketKey = (actorId: string, center: string) => 'wd:loan:' + actorId + ':' + center
export function parseIds(value: string) {
  if (!value || value.length > 1200) return []
  const ids = value.split(',').map(Number)
  return ids.length <= 100 &&
    ids.join(',') === value &&
    ids.every((v) => Number.isSafeInteger(v) && v !== 0 && Math.abs(v) <= 2147483647) &&
    new Set(ids).size === ids.length
    ? ids
    : []
}

export function checkout(
  value: string,
  center: string,
  copies: LoanCopy[],
  catalog: CatalogName[],
  strict: boolean,
  open: Set<string>,
): Basket | null {
  const ids = parseIds(value)
  if (!ids.length) return null
  const result: Basket = { copies: [], names: [] }
  const active = copies.filter((c) => c.centerId === center)
  for (const id of ids) {
    if (id > 0) {
      const copy = active.find((c) => c.id === id)
      if (!copy || copy.busy || copy.manualConflict) return null
      result.copies.push(copy)
    } else {
      const card = catalog.find((c) => c.id === -id)
      if (
        strict ||
        !card ||
        card.blocked ||
        open.has(normalize(card.name)) ||
        active.some((c) => normalize(c.name) === normalize(card.name))
      )
        return null
      result.names.push(card.name)
    }
  }
  return result
}
