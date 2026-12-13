/** Only these explicit choices may go from the salon to the assigned installer.
 * Notes, other resolutions, contact details and evidence stay with the salon. */
export const technicalDecisions = {
  primed: ['Gruntowanie potwierdzone', 'Gruntowanie przed montażem po stronie klienta', 'Gruntowanie po stronie ekipy'],
  paperDoor: ['Tapetujemy skrzydło', 'Nie tapetujemy skrzydła'],
  door: ['Drzwi standardowe', 'Drzwi ukryte'],
  recess: ['Tapetujemy wnęki', 'Bez tapetowania wnęk'],
} as const

export function decisionOptions(questionKey?: string) {
  const match = /^wd_r\d+_(primed|paperDoor|door|recess)$/.exec(questionKey ?? '')
  return match ? technicalDecisions[match[1] as keyof typeof technicalDecisions] : []
}
