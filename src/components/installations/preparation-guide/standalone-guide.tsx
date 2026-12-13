'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { PreparationGuide, stepIds } from './preparation-guide'

const key = 'walldecor-instrukcja-v1'
function subscribe(sync: () => void) {
  const receive = (event: StorageEvent) => {
    if (event.key === key || event.key === null) sync()
  }
  window.addEventListener('storage', receive)
  return () => window.removeEventListener('storage', receive)
}
function read() {
  try {
    return localStorage.getItem(key) ?? '[]'
  } catch {
    return null
  }
}
function parse(raw: string | null) {
  try {
    const ids: unknown = JSON.parse(raw ?? '[]')
    if (Array.isArray(ids)) return stepIds.filter((id) => ids.includes(id))
  } catch {
    // Invalid local state must not prevent use of the checklist.
  }
  return []
}

function PrintCopy({ marks }: { marks: string }) {
  const [ids, setIds] = useState(() => stepIds.filter((_, i) => marks[i] === '1'))
  useEffect(() => {
    let cancelled = false
    // The print copy owns no storage and does not inherit the public checklist.
    void document.fonts.ready.then(() => {
      if (!cancelled) window.print()
    })
    return () => { cancelled = true }
  }, [])
  return <PreparationGuide progress={ids} onProgress={setIds} printCopy />
}

function subscribeToHash(sync: () => void) {
  window.addEventListener('hashchange', sync)
  return () => window.removeEventListener('hashchange', sync)
}

export function StandaloneGuide() {
  const hash = useSyncExternalStore(subscribeToHash, () => location.hash, () => '')
  const marks = /^#druk=([01]{7})$/.exec(hash)?.[1]
  return marks ? <PrintCopy key={marks} marks={marks} /> : <PublicChecklist />
}

function PublicChecklist() {
  const raw = useSyncExternalStore(subscribe, read, () => '[]')
  const [local, setLocal] = useState<string[] | null>(null)
  function save(ids: string[]) {
    try {
      localStorage.setItem(key, JSON.stringify(ids))
      window.dispatchEvent(new StorageEvent('storage', { key }))
      setLocal(null)
    } catch {
      setLocal(ids)
    }
  }
  return (
    <PreparationGuide
      progress={local ?? parse(raw)}
      onProgress={save}
      saved={local === null && raw !== null}
    />
  )
}
