import { describe, it, expect } from 'vitest'
import { buildTileQuestions, defaultTileTemplate } from '@/lib/installations/tile-template'
import { evaluateVisibleFormQuestions } from '@/lib/installations/form-visibility'
import { normalizeClientAnswer, validateVisibleSubmission } from '@/lib/installations/form-service'
import { expandTileQuestions, tileConcerns } from '@/lib/installations/tile-rules'
import { parseHistoricalSnapshotQuestions } from '@/lib/installations/form-history'
import { validateInstallationQuestionDefinitions } from '@/lib/installations/question-schema'

const questions = validateInstallationQuestionDefinitions('v1', expandTileQuestions(buildTileQuestions(), 2))
const answer = { wd_confirm: 'Tak, zgadza się', wd_r0_primed: 'YES', wd_r0_surface: 'Gładka, pomalowana', wd_r0_items: ['Żadne z powyższych'],
  wd_r1_primed: 'NO', wd_r1_surface: 'Nowa po remoncie', wd_r1_items: ['Drzwi', 'Grzejnik', 'Uszkodzenia'], wd_r1_door: 'Ukryte',
  wd_r1_paperDoor: 'UNKNOWN', wd_r1_remove: 'Część', wd_r1_damage: 'Pęknięcie' }
describe('wallpaper snapshots', () => {
  it('keeps global questions once and binds conditions to the right room', () => {
    const visible = evaluateVisibleFormQuestions(questions, answer)
    expect(visible.filter(q => q.key === 'wd_photos')).toHaveLength(1)
    expect(visible.filter(q => q.key.endsWith('paperDoor')).map(q => q.key)).toEqual(['wd_r1_paperDoor'])
    expect(visible.filter(q => q.key.endsWith('remove')).map(q => q.key)).toEqual(['wd_r1_remove'])
    expect(validateVisibleSubmission(questions, answer)).toEqual([])
    expect(tileConcerns(visible, answer).map(c => c.reasonCode).sort()).toEqual(['CLIENT_UNKNOWN', 'PRIMER_REQUIRED', 'WALL_DAMAGE'])
    expect(() => validateVisibleSubmission(questions, { ...answer, wd_r1_paperDoor: undefined })).toThrow()
    expect(() => validateVisibleSubmission(questions, { ...answer, wd_confirm: 'Chcę coś poprawić' })).toThrow()
    expect(() => validateVisibleSubmission(questions, { ...answer, wd_r0_items: ['Nie wiem', 'Drzwi'] })).toThrow()
    expect(() => validateVisibleSubmission(questions, { ...answer, wd_r1_primed: undefined })).toThrow()
    const changed = { ...answer, wd_r1_items: ['Żadne z powyższych'], wd_r1_primed: 'YES' }
    expect(tileConcerns(evaluateVisibleFormQuestions(questions, changed), changed)).toEqual([])
  })
  it('includes the room in the historical label and rejects invalid dimensions', () => {
    const snapshot = JSON.stringify({ templateId: 'v1', questions, tileRooms: [{ name: 'Salon' }, { name: 'Pokój' }] })
    expect(parseHistoricalSnapshotQuestions(snapshot).find(q => q.key === 'wd_r1_paperDoor')?.label).toMatch(/^Pokój · Czy tapetujemy/)
    const height = questions.find(q => q.key === 'wd_r0_height')!
    expect(() => normalizeClientAnswer(height, '280')).toThrow()
    expect(() => normalizeClientAnswer(height, '280.5')).toThrow()
    expect(normalizeClientAnswer(height, '320').normalizedValue).toBe('320')
  })
  it('checks nested and shared questions against declared options only', () => {
    const pattern = defaultTileTemplate()
    pattern.tiles[0].depth = true
    pattern.custom = [{ id: 'check', when: 'window', name: 'Wymagany kontakt?', kind: 'custom', alert: 'YES' }]
    const single = buildTileQuestions(pattern)
    const hidden = { wd_r0_items: ['Nie wiem'], wd_r0_recess: 'YES', wd_r0_custom_YES_check: 'YES' }
    const keys = evaluateVisibleFormQuestions(single, hidden).map(q => q.key)
    expect(keys).not.toContain('wd_r0_depth')
    expect(keys).not.toContain('wd_r0_custom_YES_check')
    const visible = { ...hidden, wd_r0_items: ['Okna', 'Telewizor'] }
    expect(tileConcerns(evaluateVisibleFormQuestions(single, visible), visible).map(c => c.reasonCode).sort()).toEqual(['CHECK_MEASUREMENT', 'CUSTOM_ANSWER'])
    const remove = single.find(q => q.key === 'wd_r0_remove')!
    remove.condition!.equals = 'any:["Drzwi","Brak"]'
    expect(() => validateInstallationQuestionDefinitions('v1', single)).toThrow()
  })
})
