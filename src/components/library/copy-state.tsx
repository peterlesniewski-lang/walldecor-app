'use client'
import { useState } from 'react'
import { Form } from './forms'
import { salons } from '@/lib/loans/model'
import css from './library.module.css'

export const states = {
  pending: 'Do sprawdzenia',
  ready: 'Potwierdzony',
  repair: 'W naprawie',
  retired: 'Wycofany',
}
type Copy = { id: number; code: string; centerId: string; status: string }
type Props = { row: { id: number; updatedAt: Date }; copy: Copy }

export function StateForm({ row, copy, move = false }: Props & { move?: boolean }) {
  return (
    <Form kind="copy" row={row} button="Zapisz stan">
      <input type="hidden" name="copy" value={copy.id} />
      <label>
        Stan egzemplarza
        <select name="status" defaultValue={copy.status}>
          {Object.entries(states).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {move ? (
        <label>
          Salon
          <select name="center" defaultValue={copy.centerId}>
            {Object.entries(salons).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input name="center" type="hidden" value={copy.centerId} />
      )}
    </Form>
  )
}

export function QuickState({
  row,
  copies,
  review,
}: Pick<Props, 'row'> & { copies: Copy[]; review: boolean }) {
  const [open, expand] = useState(false)
  if (!copies.length) return null
  return (
    <div className={css.quick}>
      {!review &&
        copies
          .filter((c) => c.status === 'pending')
          .map((c) => (
            <Form key={c.id} kind="copy" row={row} button={'Potwierdź ' + c.code}>
              <input type="hidden" name="copy" value={c.id} />
              <input type="hidden" name="center" value={c.centerId} />
              <input type="hidden" name="status" value="ready" />
            </Form>
          ))}
      <details onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>Zmień stan</summary>
        {open &&
          copies.map((c) => (
            <div key={c.id + '-' + c.status}>
              <code>{c.code}</code> · {states[c.status as keyof typeof states]}
              <StateForm row={row} copy={c} />
            </div>
          ))}
      </details>
    </div>
  )
}
