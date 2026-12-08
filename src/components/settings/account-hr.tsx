'use client'

import { useEffect, useState } from 'react'
import { EmployeeSelect } from '@/components/hr/employees/employee-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { salons, today } from '@/lib/loans/model'

type Mode = 'keep' | 'new' | 'existing' | 'none'
type Match = { id: string; firstName: string; lastName: string; costCenterId: string; active: boolean }

export function useAccountHR(email: string, name: string, installer: boolean, current?: string | null) {
  const editing = current !== undefined
  const [choice, setChoice] = useState<Mode>(current ? 'keep' : editing ? 'existing' : 'none')
  const mode = installer && choice === 'none' ? 'existing' : choice
  const [employeeId, setEmployeeId] = useState<string>()
  const [card, setCard] = useState(() => ({
    firstName: '',
    lastName: '',
    position: '',
    costCenterId: '',
    startDate: today(),
  }))
  const address = email.trim().toLowerCase()
  const [lookup, setLookup] = useState<{ address: string; matches: Match[] | null }>()
  useEffect(() => {
    if (!/^[^@\s]+@[^@\s]+\.\w+$/.test(address)) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/users/hr-match', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: address }),
          signal: controller.signal,
        })
        if (!res.ok) throw new Error()
        const matches = await res.json()
        if (!controller.signal.aborted) setLookup({ address, matches })
      } catch {
        if (!controller.signal.aborted) setLookup({ address, matches: null })
      }
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [address])
  const matches = lookup?.address === address ? lookup.matches : undefined
  function select(next: Mode) {
    if (next === 'new' && !card.firstName && !card.lastName) {
      const [firstName, ...rest] = name.trim().split(/\s+/)
      setCard({ ...card, firstName, lastName: rest.join(' '), startDate: today() })
    }
    setChoice(next)
  }
  const fullName = [card.firstName.trim(), card.lastName.trim()].join(' ').trim()
  const valid =
    mode === 'new'
      ? !matches?.length && Object.values(card).every((v) => v.trim())
      : mode === 'existing'
        ? !!employeeId
        : !editing || !!current
  const payload =
    mode === 'new'
      ? { newEmployee: card, ...(editing ? { expectedEmail: email } : {}) }
      : mode === 'existing'
        ? { employeeId }
        : editing
          ? { employeeId: mode === 'keep' ? current : null }
          : {}
  return {
    mode,
    select,
    employeeId,
    setEmployeeId,
    card,
    setCard,
    matches,
    current,
    installer,
    fullName,
    valid,
    payload,
  }
}

export function AccountHR({
  hr,
  taken,
  onName,
}: {
  hr: ReturnType<typeof useAccountHR>
  taken: string[]
  onName?: (name: string) => void
}) {
  const { mode, card, matches, current } = hr
  const selected = matches?.find((m) => m.id === hr.employeeId)
  const options = [
    ['keep', 'Pozostaw obecną kartę HR'],
    ['new', 'Dodaj pracownika do HR'],
    ['existing', 'Powiąż z istniejącym pracownikiem'],
    ['none', 'Konto bez przypisania do HR'],
  ] as const
  return (
    <fieldset className="space-y-3 rounded-xl border border-[var(--wd-border)] p-4">
      <legend className="px-1 text-sm font-semibold">Pracownik i salon</legend>
      {options.map(([value, label]) =>
        (value === 'none' && hr.installer) || (value === 'keep' && !current) ? null : (
          <label key={value} className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="radio"
              name="hr-mode"
              checked={mode === value}
              onChange={() => {
                if (mode === 'new') onName?.(hr.fullName)
                hr.select(value)
              }}
            />
            {label}
          </label>
        ),
      )}
      <div aria-live="polite" className="space-y-2 text-sm">
        {matches === null && <p>Nie udało się sprawdzić adresu. Sprawdzimy go przy zapisie karty.</p>}
        {matches?.map((m) => (
          <div key={m.id} className="rounded-lg bg-[var(--wd-surface-2)] p-3">
            Ten e-mail jest w HR · {m.firstName} {m.lastName} · {salons[m.costCenterId] ?? m.costCenterId}
            <div>
              {!m.active ? (
                'Karta nieaktywna. Sprawdź ją w HR.'
              ) : m.id === current ? (
                'Obecna karta tego konta.'
              ) : taken.includes(m.id) ? (
                'Karta jest już przypisana do innego konta.'
              ) : selected === m && mode === 'existing' ? (
                'Wybrano tę kartę.'
              ) : (
                <Button
                  type="button"
                  className="mt-2"
                  variant="outline"
                  onClick={() => {
                    hr.select('existing')
                    hr.setEmployeeId(m.id)
                    onName?.(m.firstName + ' ' + m.lastName)
                  }}
                >
                  Użyj tej karty
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      {mode === 'existing' &&
        (selected ? (
          <Button type="button" variant="outline" onClick={() => hr.setEmployeeId(undefined)}>
            Wybierz inną kartę
          </Button>
        ) : (
          <EmployeeSelect
            kind="all"
            showCenter
            excludeIds={taken}
            value={hr.employeeId}
            onChange={hr.setEmployeeId}
          />
        ))}
      {mode === 'new' && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['firstName', 'lastName'] as const).map((key) => (
              <label key={key} className="text-sm">
                {key === 'firstName' ? 'Imię' : 'Nazwisko'}
                <Input
                  required
                  maxLength={100}
                  value={card[key]}
                  onChange={(e) => hr.setCard({ ...card, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <Label htmlFor="hr-salon">Salon</Label>
          <p className="text-xs">Salon główny do rozliczeń HR.</p>
          <select
            id="hr-salon"
            required
            className="w-full rounded-lg border border-[var(--wd-border)] p-2 text-sm"
            value={card.costCenterId}
            onChange={(e) => hr.setCard({ ...card, costCenterId: e.target.value })}
          >
            <option value="">Wybierz salon…</option>
            {Object.entries(salons).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <Label htmlFor="hr-position">Stanowisko</Label>
          <Input
            id="hr-position"
            required
            maxLength={150}
            placeholder="np. Doradca klienta"
            value={card.position}
            onChange={(e) => hr.setCard({ ...card, position: e.target.value })}
          />
          <Label htmlFor="hr-start">Data rozpoczęcia pracy</Label>
          <Input
            id="hr-start"
            type="date"
            required
            value={card.startDate}
            onChange={(e) => hr.setCard({ ...card, startDate: e.target.value })}
          />
          <p className="text-xs">
            Karta będzie aktywna od razu. Użyjemy adresu e-mail konta. Pozostałe dane uzupełnisz w HR.
          </p>
        </>
      )}
      {mode === 'none' && (
        <p className="text-xs">
          {current && 'Odłączysz kartę od konta. Dane i historia pozostaną w HR. '}Pracownik i kierownik
          potrzebują karty salonu, aby korzystać z kasy.
        </p>
      )}
    </fieldset>
  )
}

export function SalonAccessField({ value, change }: { value: string; change: (value: string) => void }) {
  return (
    <div className="space-y-2 border-l-2 border-[#93431d] pl-4">
      <Label htmlFor="salon-access">Dostęp do salonów</Label>
      <select
        id="salon-access"
        className="w-full rounded-lg border border-[var(--wd-border)] p-2 text-sm"
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">Zgodnie z kartą HR</option>
        <option value="PUL">Tylko Puławska</option>
        <option value="JAG">Tylko Jagiellońska</option>
        <option value="BOTH">Oba salony</option>
      </select>
      <p className="text-xs">
        Dotyczy kasy, wypożyczeń i dodawania egzemplarzy. Rozliczenia HR pozostają w salonie głównym.
      </p>
    </div>
  )
}
