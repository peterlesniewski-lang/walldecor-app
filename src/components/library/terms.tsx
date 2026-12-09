import { date, money } from '@/lib/loans/model'
import css from './library.module.css'

type Terms = { validUntil?: string | null; costCents?: number | null }

export function TermsFields({ validUntil, costCents }: Terms) {
  return (
    <>
      <label>
        Ważność kolekcji do
        <input type="date" name="validUntil" defaultValue={validUntil ?? ''} max="9999-12-31" />
      </label>
      <label>
        Koszt wzornika (zł za sztukę)
        <input
          name="cost"
          inputMode="decimal"
          placeholder="np. 125,50"
          pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
          title="Podaj kwotę w złotych, np. 125,50"
          defaultValue={costCents == null ? '' : (costCents / 100).toFixed(2).replace('.', ',')}
        />
      </label>
    </>
  )
}

export function TermsSummary({
  validUntil,
  costCents,
  day,
  full = false,
}: Terms & { day: string; full?: boolean }) {
  const expired = !!validUntil && validUntil < day
  return (
    <>
      {(validUntil || full) && (
        <small className={expired ? css.expired : undefined}>
          {validUntil
            ? (expired ? 'Ważność minęła · ' : 'Ważna do ') + date(validUntil)
            : 'Ważność kolekcji niepodana'}
        </small>
      )}
      {(costCents != null || full) && (
        <small>
          {costCents == null ? 'Koszt wzornika niepodany' : 'Koszt · ' + money(costCents) + ' / szt.'}
        </small>
      )}
    </>
  )
}
