import { z } from 'zod'

export const salonAccessSchema = z.enum(['PUL', 'JAG', 'BOTH']).nullable()
export type Salon = 'PUL' | 'JAG'

// An explicit operational assignment never changes the payroll cost center.
export function staffSalons(override: string | null | undefined, home: string): Salon[] {
  if (override === 'BOTH') return ['PUL', 'JAG']
  const scope = override ?? home
  return scope === 'PUL' || scope === 'JAG' ? [scope] : []
}
