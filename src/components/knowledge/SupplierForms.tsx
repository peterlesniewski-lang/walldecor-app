'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil } from 'lucide-react'
import { createSupplierAction, saveSupplierFieldAction } from '@/app/(dashboard)/knowledge/actions'
import { parseNumericAnswer } from '@/lib/knowledge/expr'
import { inputClass, labelClass, Notice, primaryButton, quietButton } from './ui'

const text = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))

export function SupplierFieldForm({
  supplierId,
  field,
  body,
  value,
  valueTo,
  unit,
  withValue,
}: {
  supplierId: string
  field: string
  body: string
  value: number | null
  valueTo: number | null
  unit: string | null
  /** Only the delivery time carries a number that quizzes can ask about. */
  withValue: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ body, value: text(value), valueTo: text(valueTo), unit: unit ?? '' })

  if (!open) {
    return (
      <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wd-text-muted)] hover:text-gray-900" onClick={() => setOpen(true)}>
        <Pencil className="h-3.5 w-3.5" /> {body ? 'Popraw' : 'Uzupełnij'}
      </button>
    )
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const parse = (raw: string) => (raw.trim() ? parseNumericAnswer(raw) : null)
    const parsedValue = parse(form.value)
    const parsedTo = parse(form.valueTo)
    if ((form.value.trim() && parsedValue === null) || (form.valueTo.trim() && parsedTo === null)) {
      setError('Termin wpisz liczbą, na przykład 5 albo 2,5.')
      return
    }
    startTransition(async () => {
      const result = await saveSupplierFieldAction({
        supplierId,
        field,
        body: form.body,
        value: withValue ? parsedValue : null,
        valueTo: withValue ? parsedTo : null,
        unit: withValue ? form.unit.trim() || null : null,
      })
      if ('error' in result) {
        setError(result.error)
        return
      }
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="mt-2 space-y-3">
      <textarea
        className={`${inputClass} min-h-24 leading-relaxed`}
        value={form.body}
        onChange={(event) => setForm({ ...form, body: event.target.value })}
        maxLength={4000}
        autoFocus
        aria-label="Treść"
      />
      {withValue && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={labelClass}>Termin od</label>
            <input inputMode="decimal" className={`${inputClass} font-[family-name:var(--font-mono)]`} value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} />
          </div>
          <div>
            <label className={labelClass}>do</label>
            <input inputMode="decimal" className={`${inputClass} font-[family-name:var(--font-mono)]`} value={form.valueTo} onChange={(event) => setForm({ ...form, valueTo: event.target.value })} />
          </div>
          <div>
            <label className={labelClass}>Jednostka</label>
            <input className={inputClass} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="dni robocze, tygodnie" />
          </div>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-2">
        <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Zapisuję…' : 'Zapisz'}</button>
        <button type="button" className={quietButton} onClick={() => setOpen(false)} disabled={pending}>Anuluj</button>
      </div>
    </form>
  )
}

export function AddSupplierForm() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', category: '' })

  if (!open) {
    return <button type="button" className={primaryButton} onClick={() => setOpen(true)}>Dodaj dostawcę</button>
  }
  return (
    <form
      className="flex w-full flex-wrap items-end gap-3 rounded-xl border border-[var(--wd-border)] bg-white p-4"
      onSubmit={(event) => {
        event.preventDefault()
        setError(null)
        startTransition(async () => {
          const result = await createSupplierAction(form)
          if ('error' in result) setError(result.error)
          else router.push(`/knowledge/suppliers/${result.supplierId}`)
        })
      }}
    >
      <div className="min-w-48 flex-1">
        <label className={labelClass}>Nazwa</label>
        <input className={inputClass} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required minLength={2} autoFocus />
      </div>
      <div className="min-w-48 flex-1">
        <label className={labelClass}>Co od niego mamy</label>
        <input className={inputClass} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} placeholder="np. tapety, fototapety" />
      </div>
      <button type="submit" className={primaryButton} disabled={pending}>{pending ? 'Dodaję…' : 'Dodaj'}</button>
      <button type="button" className={quietButton} onClick={() => setOpen(false)}>Anuluj</button>
      {error && <div className="w-full"><Notice tone="error">{error}</Notice></div>}
    </form>
  )
}
