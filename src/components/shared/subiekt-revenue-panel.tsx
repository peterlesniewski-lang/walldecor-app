'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import type { SubiektRevenueView } from '@/lib/finance/subiekt-revenue'
import styles from './revenue-ui.module.css'

interface SubiektRevenuePanelProps {
  view: SubiektRevenueView
  year: number
  canRefresh: boolean
}

const money = (value: number) => value.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })
const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']

export function formatReadAt(iso: string | null) {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(date)
}

/** Slot key `2026-12-04T09:00` → "04.12.2026, 9:00". */
function formatSlot(slot: string | null) {
  const match = slot?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/)
  return match ? `${match[3]}.${match[2]}.${match[1]}, ${Number(match[4])}:${match[5]}` : null
}

/** Status of the Subiekt bridge read for the revenue page: last read, automatic runs, errors, unmapped warehouses, manual refresh. */
export function SubiektRevenuePanel({ view, year, canRefresh }: SubiektRevenuePanelProps) {
  const router = useRouter()
  const [refreshing, setRefreshing] = useState(false)
  const [message, setMessage] = useState<{ tone: 'status' | 'error'; text: string } | null>(null)

  if (!view.configured) {
    return <p className={styles.notice} data-testid="subiekt-not-configured">Mostek Subiekt nie jest skonfigurowany.</p>
  }

  const readAt = formatReadAt(view.fetchedAt)
  const errorAt = formatReadAt(view.lastErrorAt)
  const unmappedForYear = view.unmapped.filter((row) => row.year === year)
  const autoSlot = formatSlot(view.autoSync.slot)

  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    setMessage(null)
    try {
      const response = await fetch('/api/finance/subiekt-revenue/refresh', { method: 'POST' })
      const result = await response.json().catch(() => null) as { ok?: boolean; error?: string; rows?: number; unmappedWarehouses?: string[] } | null
      if (!response.ok || !result?.ok) {
        setMessage({ tone: 'error', text: typeof result?.error === 'string' ? result.error : 'Nie udało się odczytać danych z Subiekta.' })
      } else {
        const unmapped = result.unmappedWarehouses?.length ? ` Nieprzypisane magazyny: ${result.unmappedWarehouses.join(', ')}.` : ''
        setMessage({ tone: 'status', text: `Odczytano ${result.rows ?? 0} wierszy z Subiekta.${unmapped}` })
      }
      router.refresh()
    } catch {
      setMessage({ tone: 'error', text: 'Błąd połączenia z aplikacją. Spróbuj ponownie.' })
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <section aria-label="Dane z Subiekta" className={styles.compactStack} data-testid="subiekt-panel">
      <div className={styles.toolbar}>
        <p className={styles.help} data-testid="subiekt-status">
          <span className={styles.strong}>Subiekt GT</span>
          {' · '}
          {view.lastError
            ? (readAt ? `Mostek niedostępny — dane z ${readAt}` : 'Mostek niedostępny — brak danych z Subiekta')
            : readAt ? `Ostatni odczyt: ${readAt}` : 'Brak odczytu z Subiekta'}
          {view.lastError && errorAt ? ` (błąd ${errorAt}: ${view.lastError})` : view.lastError ? ` (${view.lastError})` : ''}
        </p>
        {canRefresh && (
          <Button type="button" onClick={refresh} disabled={refreshing} className={styles.button} data-testid="subiekt-refresh">
            {refreshing ? 'Odczytywanie…' : 'Odczytaj teraz'}
          </Button>
        )}
      </div>
      {view.autoSync.enabled && (
        <div data-testid="subiekt-auto">
          <p className={styles.help}>
            <span className={styles.strong}>Automat: codziennie o 9:00 i 20:00</span> pobiera sprzedaż i sam zapisuje przychody obu salonów za bieżący i poprzedni miesiąc.
            {' '}Starszy miesiąc poprawia tylko wtedy, gdy jego kwoty pochodziły z Subiekta; kwot wpisanych ręcznie nie zmienia. „Odczytaj teraz” tylko pobiera dane — zapisuje je „Zastosuj” albo najbliższy przebieg automatu.
          </p>
          {autoSlot && view.autoSync.message && (
            <p role={view.autoSync.status === 'ERROR' ? 'alert' : undefined} className={view.autoSync.status === 'ERROR' ? styles.error : styles.help}>
              Ostatni przebieg ({autoSlot}): {view.autoSync.message}
            </p>
          )}
        </div>
      )}
      <p className={styles.help}>
        Gdy pozycje zaliczki lub faktury końcowej nie określają jej podziału, kwota jest rozdzielana proporcjonalnie do towaru i montażu w powiązanym zamówieniu.
        {' '}Odczyt korzysta z bieżących wartości zamówienia. Nierozdzielone kwoty i różnice zaokrągleń są pokazane osobno.
      </p>
      {message && <p role={message.tone === 'error' ? 'alert' : 'status'} className={styles[message.tone]} data-testid="subiekt-refresh-result">{message.text}</p>}
      {view.mapProblems.length > 0 && (
        <p role="alert" className={styles.error}>Mapa magazynów (SUBIEKT_BRIDGE_WAREHOUSE_MAP): {view.mapProblems.join('; ')}.</p>
      )}
      {unmappedForYear.length > 0 && (
        <div className={styles.warning} data-testid="subiekt-unmapped">
          <p className={styles.strong}>Kwoty z Subiekta bez przypisania do salonu — poniższe pozycje nie trafiają do żadnej komórki:</p>
          <ul className={styles.resultList}>
            {unmappedForYear.map((row) => (
              <li key={`${row.year}-${row.month}-${row.warehouseSymbol}-${row.kind}`}>
                {row.kind === 'INNE'
                  ? <>rodzaj INNE: pozostałe pozycje, nieustalony podział lub zaokrąglenia (magazyn {row.warehouseSymbol}, {MONTHS_SHORT[row.month - 1]} {row.year}): {money(row.grossAmount)} · dokumentów: {row.documentCount}</>
                  : <>nieprzypisany magazyn {row.warehouseSymbol} ({row.kind === 'TOWAR' ? 'towar' : 'usługa'}, {MONTHS_SHORT[row.month - 1]} {row.year}): {money(row.grossAmount)} · dokumentów: {row.documentCount}</>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
