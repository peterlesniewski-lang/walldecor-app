import type { FormQuestion } from './form-visibility'
import type { InstallationQuestionDefinition } from './question-schema'

export const tileSettings = {
  count: 'Pytaj o liczbę okien',
  recess: 'Pytaj o tapetowanie wnęk',
  depth: 'Pytaj o głębokość wnęk',
  detail: 'Pytaj o rodzaj uszkodzenia',
  height: 'Pytaj o wysokość ściany',
  type: 'Pytaj o rodzaj drzwi',
  remove: 'Dołącz do wspólnego pytania o demontaż',
  suggest: 'Zachęć do dodania zdjęcia',
  highlight: 'Wyróżnij w karcie ekipy',
}

const catalog = {
  window: { name: 'Okna', count: true, recess: true, depth: false, highlight: true },
  door: { name: 'Drzwi', type: true },
  radiator: { name: 'Grzejnik', remove: true },
  cabinet: { name: 'Zabudowa', highlight: true },
  slope: { name: 'Skosy i wnęki', highlight: true, suggest: true },
  ac: { name: 'Klimatyzacja', highlight: true },
  tv: { name: 'Telewizor', remove: true },
  lamp: { name: 'Kinkiety', remove: true },
  tall: { name: 'Ponad 280 cm', height: true },
  damage: { name: 'Uszkodzenia', detail: true, suggest: true },
  stairs: { name: 'Schody', highlight: true, suggest: true },
  outlet: { name: 'Gniazdka', highlight: true },
  moisture: { name: 'Wilgoć', suggest: true },
}

export type TileKind = keyof typeof catalog
export type Tile = { kind: TileKind; name: string } & Partial<Record<keyof typeof tileSettings, boolean>>
export type CustomTileQuestion = {
  kind: 'custom'
  id: string
  name: string
  when?: TileKind
  alert: 'YES' | 'NO' | 'NONE'
}
export type TileTemplate = {
  surface: boolean
  tiles: Tile[]
  custom: CustomTileQuestion[]
  photos: boolean
  note: boolean
}

export const tileLibrary: Tile[] = (Object.keys(catalog) as TileKind[]).map(kind => ({
  kind, suggest: false, highlight: false, ...catalog[kind],
}))
export const specialTileNames = ['Żadne z powyższych', 'Nie wiem']
export const doorQuestion = 'Czy tapetujemy też skrzydło drzwi?'

export function defaultTileTemplate(): TileTemplate {
  return {
    surface: true, photos: true, note: true, custom: [],
    tiles: tileLibrary.filter(t => !['stairs', 'outlet', 'moisture'].includes(t.kind)).map(t => ({ ...t })),
  }
}

/** Only one room pattern is stored in the template. The order snapshot expands it. */
export function buildTileQuestions(draft = defaultTileTemplate()): InstallationQuestionDefinition[] {
  const change = 'Chcę coś poprawić'
  const result: InstallationQuestionDefinition[] = [
    { key: 'wd_confirm', label: 'Czy zakres zlecenia się zgadza?', type: 'SINGLE', required: true,
      options: ['Tak, zgadza się', change] },
    { key: 'wd_correction', label: 'Co mamy poprawić?', type: 'TEXT', required: true,
      condition: { questionKey: 'wd_confirm', equals: change } },
  ]
  const room = 'wd_r0_'
  const items = room + 'items'
  if (draft.surface) result.push({
    key: room + 'surface', label: 'Jaka jest teraz ściana?', type: 'SINGLE', required: true,
    options: ['Gładka, pomalowana', 'Nowa po remoncie', 'Stara tapeta', 'Surowa', 'Inna', 'Nie wiem'],
  })
  result.push({
    key: room + 'primed', label: 'Czy ściana została zagruntowana pod tapetę?', type: 'YES_NO_UNKNOWN', required: true,
  })
  if (draft.tiles.length) result.push({
    key: items, label: 'Co znajduje się na ścianie?', type: 'MULTI', required: true,
    options: [...draft.tiles.map(tile => tile.name), ...specialTileNames],
    tileMeta: draft.tiles.map(({ kind, suggest, highlight }) => ({ kind, suggest: !!suggest, highlight: !!highlight })),
  })

  const selected = (equals: string) => ({ questionKey: items, equals })
  for (const tile of draft.tiles) {
    const condition = selected(tile.name)
    if (tile.count) result.push({
      key: room + 'count', label: 'Ile jest okien?', type: 'SINGLE', required: true, condition,
      options: ['1', '2', '3', '4 lub więcej', 'Nie wiem'],
    })
    if (tile.recess) result.push({
      key: room + 'recess', label: 'Czy tapetujemy wnęki okienne?', type: 'YES_NO_UNKNOWN', required: true, condition,
    })
    if (tile.depth) result.push({
      key: room + 'depth', label: 'Głębokość wnęk w cm, jeśli wiesz', type: 'DIMENSION',
      condition: tile.recess ? { questionKey: room + 'recess', equals: 'YES' } : condition,
    })
    if (tile.type) result.push({
      key: room + 'door', label: 'Jakie to drzwi?', type: 'SINGLE', required: true, condition,
      options: ['Standardowe', 'Ukryte', 'Nie wiem'],
    })
    if (tile.kind === 'door') result.push({
      key: room + 'paperDoor', label: doorQuestion, type: 'YES_NO_UNKNOWN', required: true, condition,
    })
    if (tile.height) result.push({
      key: room + 'height', label: 'Wysokość w cm, jeśli wiesz', type: 'DIMENSION', condition,
    })
    if (tile.detail) result.push({
      key: room + 'damage', label: 'Jakie uszkodzenie widzisz?', type: 'SINGLE', required: true, condition,
      options: ['Pęknięcie', 'Ubytek', 'Inne', 'Nie wiem'],
    })
  }
  const removable = draft.tiles.filter(tile => tile.remove).map(tile => tile.name)
  if (removable.length) result.push({
    key: room + 'remove', label: 'Czy te elementy zostaną zdjęte przed montażem?', type: 'SINGLE', required: true,
    options: ['Wszystkie', 'Część', 'Nie', 'Nie wiem'], condition: selected('any:' + JSON.stringify(removable)),
  })
  for (const custom of draft.custom) {
    const target = draft.tiles.find(tile => tile.kind === custom.when)
    if (custom.when && !target) throw new Error('Zmień warunek w pytaniu „' + custom.name + '”.')
    result.push({
      key: room + 'custom_' + custom.alert + '_' + custom.id, label: custom.name, type: 'YES_NO_UNKNOWN', required: true,
      ...(target ? { condition: selected(target.name) } : {}),
    })
  }
  if (draft.photos) result.push({ key: 'wd_photos', label: 'Zdjęcia miejsca montażu', type: 'FILE' })
  if (draft.note) result.push({ key: 'wd_note', label: 'Wiadomość dla salonu', type: 'TEXT' })
  return result
}

// Match by semantics, independent of JSON property order and default values from Prisma.
function sameQuestion(a: FormQuestion, b: FormQuestion) {
  const format = (q: FormQuestion) => JSON.stringify([
    q.key, q.type, q.label, q.help, !!q.required, q.riskLevel ?? 'LOW', q.options,
    q.condition?.questionKey, q.condition?.equals,
    q.tileMeta?.map(m => [m.kind, m.highlight, m.suggest]),
  ])
  return format(a) === format(b)
}

/** Reopen only a losslessly editable tile pattern. Leave older forms in their original editor. */
export function parseTileQuestions(questions: readonly FormQuestion[]): TileTemplate | null {
  if (questions[0]?.key !== 'wd_confirm') return null
  const byKey = new Map(questions.map(q => [q.key, q]))
  const items = byKey.get('wd_r0_items')
  const remove = byKey.get('wd_r0_remove')?.condition?.equals
  let removable: unknown
  try { removable = remove ? JSON.parse(remove.slice(4)) : [] } catch { return null }
  if (!Array.isArray(removable)) return null
  const tiles: Tile[] = []
  const custom: CustomTileQuestion[] = []
  for (const [index, meta] of (items?.tileMeta ?? []).entries()) {
    const source = tileLibrary.find(tile => tile.kind === meta.kind)
    const name = items?.options?.[index]
    if (!source || !name || tiles.some(tile => tile.kind === meta.kind)) return null
    const tile: Tile = { ...source, ...meta, kind: source.kind, name }
    const followUps = { count: 'count', type: 'door', height: 'height', detail: 'damage', recess: 'recess', depth: 'depth' }
    for (const key of Object.keys(followUps) as Array<keyof typeof followUps>) {
      if (key in tile) tile[key] = byKey.has('wd_r0_' + followUps[key])
    }
    if ('remove' in tile) tile.remove = removable.includes(name)
    tiles.push(tile)
  }
  for (const q of questions) {
    const match = /^wd_r0_custom_(YES|NO|NONE)_([a-zA-Z0-9_-]+)$/.exec(q.key)
    if (!match) continue
    const when = tiles.find(tile => tile.name === q.condition?.equals)?.kind
    const alert = match[1] as CustomTileQuestion['alert']
    custom.push({ kind: 'custom', name: q.label, id: match[2], alert, ...(when ? { when } : {}) })
  }
  const draft = { tiles, custom, surface: byKey.has('wd_r0_surface'), photos: byKey.has('wd_photos'), note: byKey.has('wd_note') }
  const rebuilt = buildTileQuestions(draft)
  return rebuilt.length === questions.length && rebuilt.every((q, index) => sameQuestion(q, questions[index])) ? draft : null
}
