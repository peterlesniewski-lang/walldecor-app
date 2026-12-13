import { describe, expect, it } from 'vitest'
import { evaluateVisibleFormQuestions } from '@/lib/installations/form-visibility'
import { validateInstallationQuestionDefinitions } from '@/lib/installations/question-schema'
import { buildTileQuestions, defaultTileTemplate, parseTileQuestions } from '@/lib/installations/tile-template'

describe('kreator tapetowania', () => {
  it('creates a validated, reversible, single-room pattern with the fixed questions', () => {
    const questions = validateInstallationQuestionDefinitions('draft', buildTileQuestions())
    expect(parseTileQuestions(questions)).toEqual(defaultTileTemplate())
    const visible = (items: string[]) => evaluateVisibleFormQuestions(questions, { wd_r0_items: items }).map(q => q.key)
    expect(visible(['Żadne z powyższych'])).toEqual([
      'wd_confirm', 'wd_r0_surface', 'wd_r0_primed', 'wd_r0_items', 'wd_photos', 'wd_note',
    ])
    expect(visible(['Drzwi'])).toContain('wd_r0_paperDoor')
    expect(visible(['Kinkiety', 'Telewizor'])).toEqual(expect.arrayContaining(['wd_r0_remove']))
    expect(visible(['Grzejnik'])).toContain('wd_r0_remove')
    expect(questions.filter(q => q.key === 'wd_r0_remove')).toHaveLength(1)
    expect(questions.filter(q => !q.required).map(q => q.key)).toEqual(['wd_r0_height', 'wd_photos', 'wd_note'])
  })

  it('tracks renamed tiles, conditional depth and custom alerts across draft versions', () => {
    const draft = defaultTileTemplate()
    draft.tiles = draft.tiles.reverse().map(tile => tile.kind === 'window'
      ? { ...tile, name: 'Okna balkonowe', depth: true, suggest: true, highlight: false }
      : tile.kind === 'door' ? { ...tile, type: false } : tile)
    draft.custom = [
      { id: 'a', kind: 'custom', name: 'Czy okna się otwierają?', when: 'window', alert: 'NO' },
      { id: 'b', kind: 'custom', name: 'Czy jest winda?', alert: 'NONE' },
    ]
    const questions = validateInstallationQuestionDefinitions('draft', buildTileQuestions(draft))
    expect(parseTileQuestions(questions)).toEqual(draft)
    const keys = (items: string[], recess: string) => evaluateVisibleFormQuestions(questions, {
      wd_r0_items: items, wd_r0_recess: recess,
    }).map(q => q.key)
    expect(keys(['Drzwi'], 'YES')).not.toContain('wd_r0_depth')
    expect(keys(['Drzwi'], 'YES')).not.toContain('wd_r0_door')
    expect(keys(['Drzwi'], 'YES')).toContain('wd_r0_paperDoor')
    expect(keys(['Okna balkonowe'], 'NO')).not.toContain('wd_r0_depth')
    expect(keys(['Okna balkonowe'], 'YES')).toEqual(expect.arrayContaining([
      'wd_r0_depth', 'wd_r0_custom_NO_a', 'wd_r0_custom_NONE_b',
    ]))
    expect(keys([], 'YES')).not.toContain('wd_r0_custom_NO_a')
    expect(keys([], 'YES')).toContain('wd_r0_custom_NONE_b')
  })

  it('preserves minimal templates while refusing to rewrite unrelated questions', () => {
    const draft = { ...defaultTileTemplate(), tiles: [], photos: false, note: false, surface: false }
    const questions = buildTileQuestions(draft)
    expect(questions.map(q => q.key)).toEqual(['wd_confirm', 'wd_correction', 'wd_r0_primed'])
    expect(parseTileQuestions(questions)).toEqual(draft)
    expect(parseTileQuestions([...questions, { key: 'other', type: 'TEXT', label: 'Inne' }])).toBeNull()
    expect(parseTileQuestions([{ key: 'x', type: 'TEXT', label: 'Dowolne pytanie' }])).toBeNull()
  })
})
