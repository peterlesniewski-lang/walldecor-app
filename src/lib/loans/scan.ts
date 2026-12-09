import { numberOf, registerLabel, salons, type Loan, type LoanCopy } from './model'

export type Source =
  | {
      kind: 'issue'
      copies: LoanCopy[]
      selected: LoanCopy[]
      manualCount?: number
      center: string
      accept: (copies: LoanCopy[]) => void
    }
  | {
      kind: 'return'
      loans: Loan[]
      checked?: number[]
      center: string
      accept: (loan: Loan, ids: number[]) => void
    }

export type Read = { copyId: number; label: string; loan?: Loan; itemId?: number }
export function labelId(raw: string, origin: string) {
  const prefix = origin + '/biblioteka?scan='
  if (!raw.startsWith(prefix)) return null
  const digits = raw.slice(prefix.length)
  const id = Number(digits)
  return Number.isInteger(id) && id > 0 && id <= 2147483647 && String(id) === digits ? id : null
}

export function resolveScan(source: Source, batch: Read[], id: number): Read | string {
  if (batch.some((x) => x.copyId === id)) return 'Ten egzemplarz jest już na liście.'
  if (source.kind === 'issue') {
    const copy = source.copies.find((c) => c.id === id)
    if (!copy || copy.centerId !== source.center)
      return 'Egzemplarz niedostępny w tym salonie. Sprawdź salon i stan w Bibliotece.'
    if (copy.manualConflict) return 'Otwarty wpis bez kodu o tej nazwie. Sprawdź rejestr.'
    if (copy.busy) return 'Ten egzemplarz jest już wypożyczony.'
    if (source.selected.some((c) => c.id === id)) return 'Już dodano do formularza.'
    if (source.selected.length + batch.length + (source.manualCount ?? 0) >= 100)
      return 'Maksymalnie 100 egzemplarzy.'
    return { copyId: id, label: copy.name + ' · ' + copy.code }
  }
  for (const loan of source.loans) {
    if (source.center && loan.centerId !== source.center) continue
    const item = loan.items.find((i) => i.copyId === id && i.returnedAtVersion === null)
    if (!item) continue
    if (batch.length && loan.id !== batch[0].loan?.id) return 'Inne wypożyczenie. Przyjmij je osobno.'
    if (source.checked?.includes(item.id)) return 'Już zaznaczono w formularzu.'
    return { copyId: id, label: registerLabel(item), loan, itemId: item.id }
  }
  return 'Brak tego egzemplarza do zwrotu w wybranym zakresie. Sprawdź salon i dokument.'
}

export function documentLabel(loan: Loan) {
  return [numberOf(loan), loan.customer, salons[loan.centerId]].join(' · ')
}

// The register can refresh while the camera is open. Never silently move a scan to a newer loan.
export function transfer(source: Source, batch: Read[]) {
  if (!batch.length) return false
  const fresh: Read[] = []
  for (const old of batch) {
    const next = resolveScan(source, fresh, old.copyId)
    if (typeof next === 'string' || next.itemId !== old.itemId || next.loan?.id !== old.loan?.id) return false
    fresh.push(next)
  }
  if (source.kind === 'issue') source.accept(fresh.map((x) => source.copies.find((c) => c.id === x.copyId)!))
  else
    source.accept(
      fresh[0].loan!,
      fresh.map((x) => x.itemId!),
    )
  return true
}
