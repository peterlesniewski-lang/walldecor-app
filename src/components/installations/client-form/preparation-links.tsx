'use client'

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen } from 'lucide-react'
import { PreparationGuide, stepIds } from '@/components/installations/preparation-guide/preparation-guide'
import type { PreparationContext } from '@/lib/installations/preparation-context'
import styles from './client-installation-form.module.css'

type Room = PreparationContext['rooms'][number]
type Progress = { ids: string[]; saved: boolean }
const route = (room: Room) => '#przygotowanie-sciany-' + (room.index + 1)

function readProgress(key: string): Progress {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return { ids: Array.isArray(data) ? stepIds.filter(id => data.includes(id)) : [], saved: true }
  } catch {
    return { ids: [], saved: false }
  }
}

function useProgress(order: string, context: PreparationContext | null) {
  // Persist only opaque per-room keys and checklist IDs. The form token,
  // client answers, room names and order number never enter localStorage.
  const signature = context && JSON.stringify(context.rooms.map(room => [room.index, room.name]))
  const [rooms, setRooms] = useState<Record<number, Progress>>({})
  const keys = useRef(new Map<number, string>())
  useEffect(() => {
    keys.current.clear()
    if (!signature || !globalThis.crypto?.subtle) return
    let cancelled = false
    const entries: [number, string][] = JSON.parse(signature)
    for (const [index, name] of entries) {
      const bytes = new TextEncoder().encode(JSON.stringify(['wd:prep:v1', order, index, name]))
      void crypto.subtle.digest('SHA-256', bytes).then(hash => {
        if (cancelled) return
        const key = 'wd:prep:' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
        keys.current.set(index, key)
        const stored = readProgress(key)
        setRooms(current => current[index] && !current[index].saved ? current : { ...current, [index]: stored })
      }).catch(() => { /* Keep this room in memory when Web Crypto is unavailable. */ })
    }
    function sync(event: StorageEvent) {
      for (const [index, key] of keys.current) {
        if (event.key !== key && event.key !== null) continue
        const stored = readProgress(key)
        setRooms(current => ({ ...current, [index]: stored }))
      }
    }
    window.addEventListener('storage', sync)
    return () => {
      cancelled = true
      window.removeEventListener('storage', sync)
    }
  }, [order, signature])

  function save(index: number, ids: string[]) {
    const key = keys.current.get(index)
    let saved = false
    try {
      if (key) {
        localStorage.setItem(key, JSON.stringify(ids))
        saved = true
      }
    } catch { /* The guide remains usable in a restricted browser. */ }
    setRooms(current => ({ ...current, [index]: { ids, saved } }))
  }
  return { rooms, save }
}

type GuideAnswer = { primed?: string; surface?: string; items?: string[]; remove?: string }

export function useGuide(context: PreparationContext | null, number: string, summary: boolean, roomAnswers?: GuideAnswer[]) {
  const [active, setActive] = useState('')
  const { rooms, save } = useProgress(number, context)
  const origin = useRef<{ link: HTMLAnchorElement; scroll: number } | null>(null)
  const room = context?.rooms.find(item => route(item) === active)
  const open = Boolean(room)

  useEffect(() => {
    function navigate() { setActive(location.hash) }
    navigate()
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useLayoutEffect(() => {
    if (open) {
      window.scrollTo(0, 0)
      return
    }
    if (origin.current) {
      const { scroll, link } = origin.current
      origin.current = null
      window.scrollTo(0, scroll)
      link.focus({ preventScroll: true })
    }
  }, [open])

  if (!context) return null
  function remember(e: MouseEvent<HTMLAnchorElement>) {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      origin.current = { link: e.currentTarget, scroll: window.scrollY }
    }
  }
  function back() {
    if (origin.current) history.back()
    else {
      history.replaceState(history.state, '', location.pathname + location.search)
      setActive('')
    }
  }
  const byRoom = summary || context.rooms.length > 1
  const label = 'Jak przygotować ścianę pod tapetę?'
  const links = <div className={styles.guideLinks}>
    {byRoom && <strong>{label}</strong>}
    {context.rooms.map(item => <a key={item.index} onClick={remember} href={route(item)}>
      <BookOpen size={16} aria-hidden />
      {byRoom ? item.name : label}
      {summary && ' · ' + (rooms[item.index]?.ids.length ?? 0) + '/' + stepIds.length}
    </a>)}
  </div>
  const linkFor = (index: number) => {
    const item = context.rooms.find(candidate => candidate.index === index)
    return item && <div className={styles.guideLinks}>
      <a onClick={remember} href={route(item)}><BookOpen size={16} aria-hidden />{label}</a>
    </div>
  }
  const page = room && createPortal(<PreparationGuide
    key={room.index}
    room={room}
    progress={rooms[room.index]?.ids ?? []}
    saved={rooms[room.index]?.saved ?? false}
    onProgress={ids => save(room.index, ids)}
    answer={roomAnswers?.[room.index] ?? { primed: context.primed }}
    back={back}
    summary={summary}
  />, document.body)
  return { links, linkFor, page, open }
}
