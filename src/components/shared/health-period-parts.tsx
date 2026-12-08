import Link from 'next/link'
import { HEALTH_PERIODS, type HealthPeriodId, type MonthPercent, type PeriodMonth } from '@/lib/finance/health-periods'

const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']
/** The bar runs to 150%, so a surplus above the threshold stays visible. */
const SCALE = 150

function monthName({ year, month }: PeriodMonth, withYear: boolean) {
  return withYear ? `${MONTHS[month - 1]} ${year}` : MONTHS[month - 1]
}

export function periodRangeLabel(months: PeriodMonth[]) {
  const first = months[0]
  const last = months[months.length - 1]
  const label = months.length === 1
    ? monthName(last, true)
    : `${monthName(first, first.year !== last.year)} – ${monthName(last, true)}`
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function PeriodNav({ year, period }: { year: number; period: HealthPeriodId }) {
  const href = (nextYear: number, nextPeriod: HealthPeriodId) =>
    `/finance?year=${nextYear}${nextPeriod === 'month' ? '' : `&period=${nextPeriod}`}`
  return (
    <div className="flex flex-wrap items-center gap-3">
      <nav aria-label="Okres" className="flex flex-wrap gap-1 rounded-lg border border-[var(--wd-border)] bg-white p-1">
        {HEALTH_PERIODS.map((option) => (
          <Link
            key={option.id}
            href={href(year, option.id)}
            aria-current={option.id === period ? 'page' : undefined}
            className={`rounded-md px-3 py-1 text-xs font-semibold ${option.id === period ? 'bg-[#EDE5D9]' : 'hover:bg-gray-100'}`}
          >
            {option.label}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-1">
        <Link href={href(year - 1, period)} aria-label="Poprzedni rok" className="rounded p-1.5 text-sm hover:bg-gray-100">‹</Link>
        <span className="px-2 text-sm font-semibold">{year}</span>
        <Link href={href(year + 1, period)} aria-label="Następny rok" className="rounded p-1.5 text-sm hover:bg-gray-100">›</Link>
      </div>
    </div>
  )
}

export function ThresholdBar({ label, percent, pace }: { label: string; percent: number; pace?: number | null }) {
  const position = (value: number) => `${(Math.min(value, SCALE) / SCALE) * 100}%`
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={SCALE}
      aria-valuenow={Math.min(percent, SCALE)}
      aria-valuetext={`${percent}% progu`}
      className="relative my-2 h-3.5 rounded-full bg-gray-100"
    >
      <div className={`h-full rounded-full ${percent >= 100 ? 'bg-green-600' : 'bg-amber-500'}`} style={{ width: position(percent) }} />
      <div className="absolute -top-1 h-[22px] w-0.5 bg-gray-900" style={{ left: position(100) }} title="Próg 100%" />
      {pace != null && (
        <div className="absolute -top-1 h-[22px] border-l-2 border-dashed border-gray-800" style={{ left: position(pace) }} title="Tempo na dziś" />
      )}
    </div>
  )
}

export function MonthChips({ months }: { months: MonthPercent[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-1">
      {months.map(({ year, month, percent }) => (
        <li
          key={`${year}-${month}`}
          className={`rounded px-1.5 py-0.5 text-[11px] ${percent === null ? 'bg-gray-100 text-gray-500' : percent >= 100 ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}
        >
          {MONTHS[month - 1].slice(0, 3)} {percent === null ? '—' : `${percent}%`}
        </li>
      ))}
    </ul>
  )
}
