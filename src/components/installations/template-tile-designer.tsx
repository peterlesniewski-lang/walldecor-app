'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from 'react'
import {
  Bookmark, Check, ChevronDown, ChevronUp, CircleHelp, Copy, Eye, GripVertical, LayoutGrid,
  Lock, MessageSquarePlus, Plus, Save, Settings2, Smartphone, Trash2, Undo2,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  buildTileQuestions, defaultTileTemplate, doorQuestion, specialTileNames, tileLibrary, tileSettings,
  type CustomTileQuestion, type Tile, type TileKind, type TileTemplate,
} from '@/lib/installations/tile-template'
import { tileIcons } from './client-form/tile-icons'
import { WallpaperPreview } from './client-form/wallpaper-form'
import type { TemplatePathDesignerProps } from './template-path-designer'
import styles from './template-tile-designer.module.css'

type Block = Tile | CustomTileQuestion
type Props = Omit<TemplatePathDesignerProps, 'questions'> & { initial: TileTemplate; userId?: string }
const blockId = (block: Block) => block.kind === 'custom' ? block.id : block.kind
const groupOf = (block: Block) => block.kind === 'custom' ? 'custom' : 'tiles'
const newQuestion = (): CustomTileQuestion => ({ kind: 'custom', id: crypto.randomUUID(), name: '', alert: 'NONE' })
const settings = Object.keys(tileSettings) as (keyof typeof tileSettings)[]

function place<T extends Block>(list: T[], block: T, index?: number) {
  const other = (item: Block) => blockId(item) !== blockId(block)
  const current = list.findIndex(item => !other(item))
  const next = list.filter(other)
  next.splice(index ?? (current < 0 ? next.length : current), 0, block)
  return next
}

function nameProblem(item: Block, tiles: Tile[]) {
  const name = item.name.trim()
  if (!name) return 'Wpisz treść.'
  if (item.kind === 'custom') return ''
  const used = [...specialTileNames, ...tiles.filter(t => t.kind !== item.kind).map(t => t.name)]
  return name.startsWith('any:') || used.some(n => n.toLowerCase() === name.toLowerCase())
    ? 'Ten podpis jest już używany lub zarezerwowany. Wybierz inny.' : ''
}

// Only restore presentation settings from this account's browser. Client answers never enter this store.
function restoreLibrary(raw: string | null): Block[] {
  try {
    const data: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(data)) return []
    const result: Block[] = []
    for (const block of data) {
      if (!block || typeof block.name !== 'string' || !block.name.trim()) continue
      const { name, kind, when, alert } = block
      if (kind === 'custom' && name.length <= 110 && ['YES', 'NO', 'NONE'].includes(alert)
        && (!when || tileLibrary.some(t => t.kind === when))) {
        result.push({ kind, name, alert, id: 'copy-' + result.length, ...(when ? { when } : {}) })
      } else {
        const original = tileLibrary.find(t => t.kind === kind)
        if (!original || name.length > 26) continue
        const tile = { ...original, name }
        for (const key of settings) if (key in tile && typeof block[key] === 'boolean') tile[key] = block[key]
        result.push(tile)
      }
    }
    return result
  } catch { return [] }
}

function listen(update: () => void) {
  window.addEventListener('storage', update)
  return () => window.removeEventListener('storage', update)
}

function useLibrary(userId?: string) {
  const key = userId ? 'wd.installations.tile-library.v1.' + userId : null
  const [session, setSession] = useState<Block[] | null>(null)
  const stored = useSyncExternalStore(listen, () => {
    try { return key && window.localStorage.getItem(key) } catch { return null }
  }, () => null)
  const library = useMemo(() => session ?? restoreLibrary(stored), [session, stored])
  function save(list: Block[]) {
    if (key) {
      try {
        window.localStorage.setItem(key, JSON.stringify(list))
        window.dispatchEvent(new StorageEvent('storage', { key }))
        setSession(null)
        return true
      } catch { /* Keep a usable library in memory when the browser denies storage. */ }
    }
    setSession(list)
    return false
  }
  return { library, save }
}

function Toggle({ checked, onChange, children }: { checked?: boolean; onChange: (value: boolean) => void; children: ReactNode }) {
  return <label className={styles.toggle}>
    <input type="checkbox" checked={!!checked} onChange={event => onChange(event.target.checked)} />
    {children}
  </label>
}

function EditBlock({ block, tiles, save, bookmark }: {
  block: Block; tiles: Tile[]; save: (item: Block) => void; bookmark: (item: Block) => void
}) {
  const [value, setValue] = useState(block)
  const custom = value.kind === 'custom'
  const clean = { ...value, name: value.name.trim() }
  const problem = nameProblem(value, tiles)
  return <>
    <DialogTitle>{custom ? 'Własne pytanie' : block.name}</DialogTitle>
    <DialogDescription>{custom ? 'Klient wybierze „Tak”, „Nie” albo „Nie wiem”.' : 'Ustaw pytania i informacje dla tego kafelka.'}</DialogDescription>
    <form className={styles.config} onSubmit={event => { event.preventDefault(); if (!problem) save(clean) }}>
      <label>{custom ? 'Treść pytania' : 'Podpis kafelka'}
        <input value={value.name} maxLength={custom ? 110 : 26} placeholder={custom ? 'Czy można odsunąć meble?' : 'Nazwa'}
          onChange={event => setValue({ ...value, name: event.target.value })} />
      </label>
      {problem && value.name.length > 0 && <p role="alert">{problem}</p>}
      {value.kind === 'custom' ? <>
        <label>Kiedy pokazać pytanie?
          <select value={value.when ?? ''} onChange={event => setValue({ ...value, when: event.target.value as TileKind || undefined })}>
            <option value="">W każdym pomieszczeniu</option>
            {tiles.map(t => <option key={t.kind} value={t.kind}>Po zaznaczeniu kafelka „{t.name}”</option>)}
          </select>
        </label>
        <label>Którą odpowiedź wyjaśnić w salonie?
          <select value={value.alert} onChange={event => setValue({ ...value, alert: event.target.value as CustomTileQuestion['alert'] })}>
            <option value="NONE">Tylko „Nie wiem”</option>
            <option value="YES">Tak</option>
            <option value="NO">Nie</option>
          </select>
        </label>
        <small>„Nie wiem” zawsze trafia do wyjaśnienia.</small>
      </> : <div>
        {value.kind === 'door' && <div className={styles.fixed}><Lock /><span>{doorQuestion}<small>Zawsze po zaznaczeniu drzwi</small></span></div>}
        {settings.filter(key => key in value && !(value.kind === 'door' && key === 'highlight')).map(key =>
          <Toggle key={key} checked={value[key]} onChange={enabled => setValue({ ...value, [key]: enabled })}>{tileSettings[key]}</Toggle>)}
      </div>}
      <button type="submit" className={styles.primary} disabled={!!problem}><Check />Zapisz zmiany</button>
      <button type="button" className={styles.action} disabled={!!problem} onClick={() => bookmark(clean)}><Bookmark />Zapisz kopię w bibliotece</button>
    </form>
  </>
}

export function TemplateTileDesigner({ initial, draftId, busy, onPersist, onDraftStatusChange, userId }: Props) {
  const [edits, setEdits] = useState<TileTemplate | null>(null)
  const draft = edits ?? initial
  const questions = useMemo(() => buildTileQuestions(draft), [draft])
  const dirty = Boolean(edits && JSON.stringify(questions) !== JSON.stringify(buildTileQuestions(initial)))
  const [modal, setModal] = useState<Block | 'reset' | null>(null)
  const [message, setMessage] = useState('')
  const [over, setOver] = useState('')
  const [trial, setTrial] = useState(0)
  const { library, save } = useLibrary(userId)
  const drag = useRef<Block | null>(null)
  const preview = useRef<HTMLElement>(null)

  useEffect(() => {
    if (draftId) onDraftStatusChange?.(draftId, { dirty, publishable: !dirty })
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, draftId, onDraftStatusChange])

  function change(patch: Partial<TileTemplate>) {
    if (busy) return
    setMessage('')
    setEdits({ ...draft, ...patch })
  }

  function put(item: Block, index?: number) {
    if (item.kind === 'custom') {
      if (item.when && !draft.tiles.some(tile => tile.kind === item.when)) {
        setMessage('Wybierz nowy warunek dla skopiowanego pytania.')
        setModal({ ...item, when: undefined })
        return
      }
      change({ custom: place(draft.custom, item, index) })
    } else {
      if (nameProblem(item, draft.tiles)) { setModal(item); return }
      change({ tiles: place(draft.tiles, item, index) })
    }
    setModal(null)
  }

  function remove(item: Block) {
    if (item.kind === 'custom') return change({ custom: draft.custom.filter(q => q.id !== item.id) })
    const child = draft.custom.find(q => q.when === item.kind)
    if (child) return setMessage('Najpierw zmień warunek w pytaniu „' + child.name + '”.')
    change({ tiles: draft.tiles.filter(tile => tile.kind !== item.kind) })
  }

  async function persist() {
    if (!dirty || busy) return
    try {
      await onPersist(questions)
      setEdits(null)
      setMessage('Zapisano szkic. Możesz go opublikować.')
    } catch { setMessage('Szkic pozostał w edytorze. Spróbuj zapisać go ponownie.') }
  }

  function draggable(item: Block, copy = false) {
    return {
      draggable: !busy,
      onDragStart(event: DragEvent) {
        drag.current = copy && item.kind === 'custom' ? { ...item, id: crypto.randomUUID() } : item
        event.dataTransfer.effectAllowed = 'copyMove'
        event.dataTransfer.setData('text/plain', blockId(item))
      },
      onDragEnd() { setOver(''); drag.current = null },
    }
  }

  function zone(group: 'tiles' | 'custom', index: number) {
    function accept(event: DragEvent) {
      if (busy || !drag.current || groupOf(drag.current) !== group) return false
      event.preventDefault()
      event.stopPropagation()
      return true
    }
    return {
      'data-over': over === group + index,
      onDragOver(event: DragEvent) { if (accept(event)) setOver(group + index) },
      onDrop(event: DragEvent) {
        if (!accept(event) || !drag.current) return
        put(drag.current, index)
        drag.current = null
        setOver('')
      },
    }
  }

  function libraryItem(item: Block, copy = false) {
    const Icon = tileIcons[item.kind] ?? CircleHelp
    const current = draft.tiles.find(tile => tile.kind === item.kind)
    const source = copy ? item : current ?? item
    const name = current && !copy ? 'Edytuj użyty kafelek' : 'Dodaj do formularza'
    return <button type="button" key={blockId(item)} className={styles.source} {...draggable(source, copy)}
      aria-label={name + ' · ' + source.name} title={name} data-used={!!current}
      onClick={() => current && !copy ? setModal(current) : put(source.kind === 'custom' ? { ...source, id: crypto.randomUUID() } : source)}>
      <Icon /><span>{source.name}</span>{current ? <Check /> : <Plus />}
    </button>
  }

  function row(item: Block, index: number, list: Block[]) {
    const Icon = tileIcons[item.kind] ?? CircleHelp
    return <div key={blockId(item)} className={styles.row} {...draggable(item)} {...zone(groupOf(item), index)}>
      <GripVertical className={styles.grip} />
      <button type="button" className={styles.label} onClick={() => setModal(item)}><Icon />{item.name}</button>
      <div className={styles.tools}>
        <button type="button" aria-label={'W górę · ' + item.name} disabled={!index} onClick={() => put(item, index - 1)}><ChevronUp /></button>
        <button type="button" aria-label={'W dół · ' + item.name} disabled={index === list.length - 1} onClick={() => put(item, index + 1)}><ChevronDown /></button>
        <button type="button" aria-label={'Konfiguruj · ' + item.name} onClick={() => setModal(item)}><Settings2 /></button>
        {item.kind === 'custom' && <button type="button" aria-label={'Powiel pytanie · ' + item.name} onClick={() => setModal({ ...item, id: crypto.randomUUID(), name: item.name.slice(0, 102) + ' (kopia)' })}><Copy /></button>}
        <button type="button" aria-label={'Usuń · ' + item.name} onClick={() => remove(item)}><Trash2 /></button>
      </div>
    </div>
  }

  return <div className={styles.wrapper}>
    <fieldset disabled={busy} className={styles.controls}>
      <div className={styles.toolbar}>
        <div>
          <strong>Tapetowanie</strong>
          <small role="status">{message || (dirty ? 'Masz niezapisane zmiany.' : 'Pytania o ściany powtórzą się dla każdego pomieszczenia.')}</small>
        </div>
        <button type="button" className={styles.action} onClick={() => setModal('reset')}><Undo2 />Domyślny</button>
        {dirty && <button type="button" className={styles.action} onClick={() => { setEdits(null); setMessage('') }}>Cofnij zmiany</button>}
        <button type="button" className={styles.primary} disabled={!dirty} onClick={() => void persist()}><Save />{busy && dirty ? 'Zapisywanie…' : 'Zapisz szkic'}</button>
      </div>

      <div className={styles.grid}>
        <aside className={styles.library} aria-label="Biblioteka kafelków">
          <h3 className={styles.heading}><LayoutGrid />Biblioteka</h3>
          <p>Przeciągnij kafelek lub kliknij, żeby go dodać. Znak ✓ oznacza użyty kafelek.</p>
          <div className={styles.sources}>{tileLibrary.map(t => libraryItem(t))}</div>
          <button type="button" className={styles.action} onClick={() => setModal(newQuestion())}><MessageSquarePlus />Własne pytanie</button>
          {library.length > 0 && <>
            <h4>Moje bloki</h4>
            {library.map((item, index) => <div key={index} className={styles.saved}>
              {libraryItem(item, true)}
              <button type="button" className={styles.icon} aria-label={'Usuń kopię · ' + item.name} onClick={() => save(library.filter((_, n) => n !== index))}><Trash2 /></button>
            </div>)}
          </>}
        </aside>

        <section className={styles.layout} aria-label="Układ pytań">
          <div className={styles.between}>
            <h3 className={styles.heading}>Układ pytań</h3>
            <button type="button" className={styles.jump} onClick={() => preview.current?.scrollIntoView()}><Eye />Podgląd</button>
          </div>
          <div className={styles.section}><b>01</b>Zakres zlecenia<small>z karty zlecenia</small></div>
          <div className={styles.section}><b>02</b>Miejsce montażu</div>
          <Toggle checked={draft.surface} onChange={surface => change({ surface })}>Stan powierzchni</Toggle>
          <div className={styles.fixed}><Lock /><span>Gruntowanie pod tapetę<small>Wymagane dla każdej ściany</small></span></div>
          <div className={styles.between}><h4>Elementy na ścianie</h4><small>{draft.tiles.length} z {tileLibrary.length}</small></div>
          <div className={styles.drop} {...zone('tiles', draft.tiles.length)}>
            {draft.tiles.map(row)}
            <div className={styles.hint}>Przeciągnij tu kafelek</div>
          </div>
          <h4>Dodatkowe pytania</h4>
          <div className={styles.drop} {...zone('custom', draft.custom.length)}>
            {draft.custom.map(row)}
            <button type="button" className={styles.action} onClick={() => setModal(newQuestion())}><Plus />Dodaj pytanie</button>
          </div>
          <div className={styles.section}><b>03</b>Na koniec</div>
          <Toggle checked={draft.photos} onChange={photos => change({ photos })}>Zdjęcia miejsca montażu</Toggle>
          <Toggle checked={draft.note} onChange={note => change({ note })}>Wiadomość klienta</Toggle>
        </section>

        <aside ref={preview} className={styles.preview} aria-label="Podgląd klienta">
          <div className={styles.between}>
            <h3 className={styles.heading}><Smartphone />Podgląd klienta</h3>
            <button type="button" className={styles.icon} aria-label="Od początku" onClick={() => setTrial(n => n + 1)}><Undo2 /></button>
          </div>
          <div className={styles.screen}><WallpaperPreview key={trial} questions={questions} /></div>
          <small>Odpowiedzi testowe pozostają w podglądzie. Wysłane formularze się nie zmienią.</small>
        </aside>
      </div>
    </fieldset>
    <Dialog open={!!modal} onOpenChange={open => { if (!open) setModal(null) }}>
      <DialogContent className={styles.dialog}>
        {modal === 'reset' ? <>
          <DialogTitle>Przywrócić szablon?</DialogTitle>
          <DialogDescription>Domyślne ustawienia zastąpią bieżące zmiany w edytorze. Zapisany szkic pozostanie bez zmian do kolejnego zapisu.</DialogDescription>
          <button type="button" className={styles.primary} onClick={() => { change(defaultTileTemplate()); setModal(null); setTrial(n => n + 1) }}>Przywróć ustawienia domyślne</button>
        </> : modal && <EditBlock block={modal} tiles={draft.tiles} save={item => put(item)}
          bookmark={item => {
            const saved = save([...library, item])
            setModal(null)
            setMessage(saved ? 'Dodano kopię do „Moich bloków” w tej przeglądarce.' : 'Kopia będzie dostępna do zamknięcia edytora. Przeglądarka nie zapisała jej na dysku.')
          }} />}
      </DialogContent>
    </Dialog>
  </div>
}
