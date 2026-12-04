'use client'
import { useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { save } from '@/app/(dashboard)/biblioteka/actions'
import { reportCsv, type ReportRow } from '@/lib/library/import-report'

export function Form({
  kind,
  row,
  children,
  button,
  warning,
}: {
  kind: string
  row?: { id: number; updatedAt: Date }
  children?: ReactNode
  button: string
  warning?: string
}) {
  const router = useRouter()
  const [message, set] = useState('')
  const [busy, start] = useTransition()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (warning && !window.confirm(warning)) return
        const form = new FormData(e.currentTarget)
        set('')
        start(async () => {
          try {
            const r = await save(form)
            if (r.error) {
              set(r.error)
              return
            }
            set('Zapisano.')
            if (kind === 'new' || (kind === 'source' && r.selected))
              router.push('/biblioteka?id=' + r.selected)
            router.refresh()
          } catch {
            set('Brak potwierdzenia zapisu. Odśwież stronę.')
          }
        })
      }}
    >
      <input type="hidden" name="kind" value={kind} />
      {row && (
        <>
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="updated" value={row.updatedAt.toISOString()} />
        </>
      )}
      {children}
      <button disabled={busy}>{busy ? 'Zapisuję…' : button}</button>
      {message && <p role="status">{message}</p>}
    </form>
  )
}

type Result = {
  token?: string
  done?: boolean
  report: { counts: Record<string, number>; report: ReportRow[]; conflicts: ReportRow[] }
}
export function ImportPanel() {
  const [file, pick] = useState<File>(),
    [result, set] = useState<Result>(),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const router = useRouter()
  async function send(token?: string) {
    if (!file) return
    wait(true)
    fail('')
    try {
      const res = await fetch('/api/biblioteka/import', {
        method: 'POST',
        body: file,
        headers: { 'x-library-import': '1', ...(token ? { 'x-approve': token } : {}) },
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error)
      set(data)
      if (data.done) router.refresh()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Brak odpowiedzi.')
      set(undefined)
    } finally {
      wait(false)
    }
  }
  return (
    <section>
      <h2>Import z arkusza</h2>
      <p>
        Wybierz kopię JSON zakładek „Tapety” i „Wzorniki do dodania”. Podgląd nie zmienia bazy. Nowe sztuki
        trafią do spisu jako niepotwierdzone.
      </p>
      <input
        aria-label="Kopia arkusza"
        type="file"
        accept=".json"
        disabled={busy}
        onChange={(e) => {
          pick(e.target.files?.[0])
          set(undefined)
          fail('')
        }}
      />
      <button disabled={!file || busy} onClick={() => send()}>
        Sprawdź import
      </button>
      {busy && <p role="status">Przetwarzam kopię…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <h3>{result.done ? 'Zapisano import' : 'Podgląd zmian'}</h3>
          <p>
            Nowe kolekcje · {result.report.counts.createdCollections} / nowe sztuki ·{' '}
            {result.report.counts.createdCopies} / uwagi · {result.report.conflicts.length}
          </p>
          <button
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([reportCsv(result.report.report)], { type: 'text/csv;charset=utf-8' }),
              )
              const a = document.createElement('a')
              a.href = url
              a.download = 'raport-biblioteki.csv'
              a.click()
              setTimeout(() => URL.revokeObjectURL(url), 10000)
            }}
          >
            Pobierz raport CSV
          </button>
          {result.token && (
            <button disabled={busy} onClick={() => send(result.token)}>
              Zatwierdź import
            </button>
          )}
          {result.report.conflicts.map((r, i) => (
            <p key={i}>
              {r.sheet} · {r.row} · {r.name} — {r.reason}
            </p>
          ))}
        </>
      )}
    </section>
  )
}

// Reuse the team's spelling while allowing several labels in one field.
export function Tags({ initial, choices }: { initial: string; choices: string[] }) {
  const [value, set] = useState(initial)
  const parts = value.split(','),
    last = (parts.pop() || '').trim().toLocaleLowerCase('pl')
  const used = parts.map((t) => t.trim().toLocaleLowerCase('pl'))
  const matches = choices
    .filter((t) => t.toLocaleLowerCase('pl').startsWith(last) && !used.includes(t.toLocaleLowerCase('pl')))
    .slice(0, 8)
  return (
    <div>
      <label>
        Tagi całej kolekcji po przecinku
        <input name="tags" value={value} maxLength={2000} onChange={(e) => set(e.target.value)} />
      </label>
      {matches.map((t) => (
        <button
          type="button"
          key={t}
          onClick={() => set([...parts.map((v) => v.trim()).filter(Boolean), t, ''].join(', '))}
        >
          {t} ＋
        </button>
      ))}
    </div>
  )
}
