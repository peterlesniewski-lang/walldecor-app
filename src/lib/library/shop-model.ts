import type { Product } from './shop-api'
export const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('ł', 'l')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
type Decision = {
  state: 'accept' | 'reject'
  tag: string
  at: string
  by: string
  automatic?: { correct: number; total: number; version: 1 }
}
type Stock = { pulVerified: boolean; jagVerified: boolean; copies: { centerId: string; status: string }[] }
export type Mapping = { nodes: number[]; exclude: number[]; expected: string[] }
export type ShopData = Mapping & {
  awaitingVisibility?: boolean
  checked: string
  error: string
  products: Product[]
  decisions: Record<string, Decision>
  manualOnly: string[]
  approved: string[]
  pending: number
  mismatch: boolean
  missing: string[]
  differences: string[]
}
export function readShop(raw: string): ShopData {
  return {
    nodes: [],
    exclude: [],
    expected: [],
    checked: '',
    error: '',
    products: [],
    decisions: {},
    manualOnly: [],
    approved: [],
    pending: 0,
    mismatch: false,
    missing: [],
    differences: [],
    ...JSON.parse(raw || '{}'),
  }
}
function category(label: string) {
  const l = clean(label)
  if (/^styl(e|izacja)?( |$)/.test(l)) return 'Styl'
  if (/^motyw(y)?( |$)/.test(l)) return 'Motyw'
  if (/^(efekt|efekty|faktura|struktura)( |$)/.test(l)) return 'Efekt lub faktura'
  return ''
}
// Keep the evidence used by the library, including showroom availability.
export function libraryProducts(list: Product[]) {
  return list.map((p) => ({
    ...p,
    parameters: p.parameters.filter(
      (e) => category(e.label) || clean(e.label) === 'wzornik dostepny w salonie',
    ),
  }))
}
export function suggestions(data: ShopData) {
  return data.products
    .filter((p) => !data.exclude.includes(p.id))
    .flatMap((p) =>
      p.parameters.flatMap((e) => {
        const group = category(e.label)
        if (!group) return []
        const key = JSON.stringify([p.id, e.parameter, e.value, clean(e.label), clean(e.text)])
        return [{ key, group, product: p.id, name: p.name, source: e, decision: data.decisions[key] ?? null }]
      }),
    )
}
export function derive(data: ShopData, stock: Stock, tagging = true) {
  const active = data.products.filter((p) => !data.exclude.includes(p.id))
  const evidence = suggestions(data)
  const tags = new Map<number, Set<string>>()
  for (const e of evidence) {
    if (e.decision?.state !== 'accept') continue
    const set = tags.get(e.product) ?? new Set<string>()
    set.add(e.decision.tag)
    tags.set(e.product, set)
  }
  for (const p of data.products) p.tags = [...(tags.get(p.id) || [])]
  data.approved = [...new Set(active.flatMap((p) => p.tags))]
  const keys = new Set(evidence.map((e) => e.key))
  data.pending =
    (tagging ? evidence.filter((e) => !e.decision).length : 0) +
    Object.entries(data.decisions).filter(([key, d]) => !keys.has(key) && d.state === 'accept').length
  data.differences = []
  for (const p of active) {
    const salons = p.parameters
      .filter((e) => clean(e.label) === 'wzornik dostepny w salonie')
      .map((e) => clean(e.text))
    for (const [centerId, label, verified] of [
      ['PUL', 'Puławska', stock.pulVerified],
      ['JAG', 'Jagiellońska', stock.jagVerified],
    ] as const) {
      const copies = stock.copies.filter((c) => c.centerId === centerId)
      const present = copies.some((c) => ['ready', 'repair'].includes(c.status))
      if (!present && (!verified || copies.some((c) => c.status !== 'retired'))) continue
      const listed = salons.some((s) => s.includes(clean(label)))
      if (listed !== present)
        data.differences.push(
          `#${p.id} · ${label} · ${present ? 'jest egzemplarz, brak oznaczenia w sklepie' : 'sklep wskazuje egzemplarz, salon potwierdził brak'}`,
        )
    }
  }
  data.mismatch = !!data.differences.length
  const sku = (s: string) => s.trim().toUpperCase()
  const visible = active.filter((p) => p.visibility === 'public')
  data.missing = data.expected.filter((code) => !visible.some((p) => sku(p.code) === sku(code)))
  const absent =
    data.expected.length > 0 &&
    data.expected.every((code) => {
      const matches = active.filter((p) => sku(p.code) === sku(code))
      return matches.length > 0 && matches.every((p) => p.visibility === 'hidden')
    })
  const webStatus = visible.length
    ? data.missing.length
      ? 'PARTIAL'
      : 'VISIBLE'
    : absent
      ? 'ABSENT'
      : 'REVIEW'
  const searchText = active
    .map((p) => [p.name, p.brand, p.code, ...p.tags].join(' ').replace(/\s+/g, ' '))
    .join('\n')
  return { webStatus, searchText, shopData: JSON.stringify(data) }
}

// Never train a rule on its own predictions. One vote per distinct product,
// counting contradictory reviews of the same product conservatively.
type Suggestion = ReturnType<typeof suggestions>[number]
const rule = (e: Suggestion) =>
  JSON.stringify([e.source.parameter, e.source.value, clean(e.source.label), clean(e.source.text)])
export function validatedRules(rows: ShopData[], allow: string) {
  const enabled = new Set(allow.split(',').map((v) => v.trim()))
  const votes = new Map<string, Map<number, boolean>>()
  for (const data of rows)
    for (const e of suggestions(data)) {
      const d = e.decision
      if (!d || d.automatic || !enabled.has(e.source.parameter + '=' + e.source.value)) continue
      const samples = votes.get(rule(e)) ?? new Map<number, boolean>()
      samples.set(
        e.product,
        samples.get(e.product) !== false && d.state === 'accept' && clean(d.tag) === clean(e.source.text),
      )
      votes.set(rule(e), samples)
    }
  const rules = new Map<string, { correct: number; total: number; version: 1 }>()
  for (const [key, samples] of votes) {
    const total = samples.size,
      correct = [...samples.values()].filter(Boolean).length
    if (total >= 100 && correct * 100 >= 95 * total) rules.set(key, { correct, total, version: 1 })
  }
  return rules
}
export function applyRules(data: ShopData, rules: ReturnType<typeof validatedRules>) {
  const accepted = []
  for (const e of suggestions(data)) {
    const automatic = rules.get(rule(e))
    if (!automatic || e.decision || data.manualOnly.includes(e.key) || !e.source.text.trim()) continue
    data.decisions[e.key] = {
      state: 'accept',
      tag: e.source.text.toLowerCase(),
      at: data.checked,
      by: 'rule',
      automatic,
    }
    accepted.push({ key: e.key, automatic })
  }
  return accepted
}
