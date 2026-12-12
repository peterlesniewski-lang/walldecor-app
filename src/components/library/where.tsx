import { date, today } from '@/lib/loans/model'
import css from './library.module.css'

export function Where({ code, shelf, due }: { code?: string; shelf?: string; due?: string }) {
  if (!shelf && !due) return null
  const late = !!due && due < today()
  return (
    <small className={late ? css.expired : undefined}>
      {code && (
        <>
          <code>{code}</code> ·{' '}
        </>
      )}
      {shelf && <>Regał {shelf}</>}
      {shelf && due && ' · '}
      {due && (late ? 'Po terminie · ' : 'Zwrot do ')}
      {due && date(due)}
    </small>
  )
}
