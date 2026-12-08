import type { PeriodProgress } from '@/lib/finance/health-periods'
import { MonthChips, PeriodNav, ThresholdBar, periodRangeLabel } from '@/components/shared/health-period-parts'

const CARDS = [
  { id: 'COMPANY', title: 'Firma', subtitle: 'Całość biznesu' },
  { id: 'JAG', title: 'JAG', subtitle: 'Salon Jagiellońska' },
  { id: 'PUL', title: 'PUL', subtitle: 'Salon Puławska + eCommerce' },
] as const

interface CompanyProgressViewProps {
  year: number
  progress: PeriodProgress
  /** Share of working days passed; only for the running month shown on its own. */
  pace: number | null
  /** The period ends with the month that is still running. */
  inProgress: boolean
}

export function CompanyProgressView({ year, progress, pace, inProgress }: CompanyProgressViewProps) {
  const single = progress.months.length === 1
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="data-label mb-1">Kondycja firmy</p>
          <h1 className="text-2xl font-semibold" style={{ color: 'var(--wd-dark)' }}>Wynik teraz</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--wd-text-muted)' }}>
            Jaką część kosztów pokryła sprzedaż. 100% to próg, od którego zarabiamy.
          </p>
        </div>
        <PeriodNav year={year} period={progress.period} />
      </header>

      <p className="text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>
        {periodRangeLabel(progress.months)}
        {inProgress && <span className="font-normal text-[var(--wd-text-muted)]"> · bieżący miesiąc w toku</span>}
      </p>

      <section className="grid max-w-3xl grid-cols-1 gap-4">
        {CARDS.map(({ id, title, subtitle }) => {
          const { percent, monthly } = progress.cards[id]
          return (
            <article key={id} className="rounded-lg border border-[var(--wd-border)] bg-white p-5" style={{ boxShadow: 'var(--card-shadow)' }}>
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold" style={{ color: 'var(--wd-dark)' }}>{title}</h2>
                  <p className="text-xs" style={{ color: 'var(--wd-text-muted)' }}>{subtitle}</p>
                </div>
                <p className="num text-3xl font-bold">{percent === null ? '—' : `${percent}%`}</p>
              </div>
              {percent === null ? (
                <p className="mt-2 text-xs" style={{ color: 'var(--wd-text-muted)' }}>Brak danych o kosztach w tym okresie.</p>
              ) : (
                <>
                  <ThresholdBar label={`${title}: pokrycie kosztów`} percent={percent} pace={pace} />
                  <p className="text-xs" style={{ color: 'var(--wd-text-muted)' }}>
                    {percent >= 100 ? 'Próg przekroczony' : `Do progu brakuje ${100 - percent}%`}
                    {pace !== null && percent < 100 && ` · ${percent >= pace ? 'przed tempem' : 'poniżej tempa'} (dziś ok. ${pace}%)`}
                  </p>
                </>
              )}
              {!single && <MonthChips months={monthly} />}
            </article>
          )
        })}
      </section>
    </div>
  )
}
