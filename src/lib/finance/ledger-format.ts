/** Formatting shared by the supplier list (browser) and the supplier card (server). */

export const formatLedgerMoney = (value: number, currency = 'PLN') =>
  `${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`

/** Invoice dates are date-only values stored as UTC, so the ISO date part is the date. */
export const formatLedgerDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—')
