import { useEffect, useRef, type ReactNode } from 'react'
import Image from 'next/image'
import { ArrowLeft, ArrowRight, ChevronRight, X } from 'lucide-react'
import type { ClientFormProjection } from './client-installation-form'
import salon from './salon.webp'
import bedroom from './sypialnia.webp'
import s from './wallpaper.module.css'

export type Room = ClientFormProjection['rooms'][number]
const scenes = [{ image: salon, title: 'Salon' }, { image: bedroom, title: 'Sypialnia' }]
export function sceneIndex(room: Room, i: number) {
  if (/sypial/i.test(room.name)) return 1
  if (/salon/i.test(room.name)) return 0
  return i % scenes.length
}

export function Header({ projection }: { projection: ClientFormProjection }) {
  return <header className={s.header}>
    <div className={s.brand}>
      <svg viewBox="0 0 42 36" aria-hidden="true">
        <path d="M2 5 13 32 24 5M18 5 29 32 40 5M10 5 17 22M26 5 33 22"
          fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
      </svg>{projection.brand}
    </div>
    <small>{projection.number}</small>
    <a href={'mailto:' + projection.contact.email}>Kontakt z salonem</a>
  </header>
}

export function Scene({ index, thumb = false }: { index: number; thumb?: boolean }) {
  const { image, title } = scenes[index]
  return <Image key={index} unoptimized width={1122} height={1402} src={image} className={thumb ? s.thumb : undefined}
    alt={thumb ? '' : 'Przykładowa aranżacja · ' + title} referrerPolicy="no-referrer" />
}

export function Hero({ index, setIndex }: { index: number; setIndex: (i: number) => void }) {
  return <aside className={s.hero}>
    <Scene index={index} />
    <div className={s.caption}>
      <div aria-live="polite">
        <div className={s.eyebrow}>Inspiracja · 0{index + 1} / 02</div>
        <h2>{scenes[index].title}</h2>
        <p>Przykładowa aranżacja</p>
      </div>
      <div className={s.row}>
        <button type="button" className={s.icon} aria-label="Poprzednia aranżacja" onClick={() => setIndex((index + scenes.length - 1) % scenes.length)}><ArrowLeft /></button>
        <button type="button" className={s.icon} aria-label="Następna aranżacja" onClick={() => setIndex((index + 1) % scenes.length)}><ArrowRight /></button>
      </div>
    </div>
  </aside>
}

export function RoomList({ rooms, select, active }: { rooms: Room[]; select?: (i: number) => void; active?: number }) {
  return <div className={s.rooms}>
    {rooms.map((room, i) => {
      const content = <>
        <Scene index={sceneIndex(room, i)} thumb />
        <span><strong>{room.name}</strong>
          {room.scopes.map((scope, j) => <small key={j}>
            {[scope.name, ...scope.products.map(p => [p.name, p.code].filter(Boolean).join(' '))].join(' · ')}
          </small>)}
          {room.measurements?.map((size, j) => <small key={j}>{size}</small>)}
        </span>
        {select && <ChevronRight />}
      </>
      return select ? <button type="button" className={s.room} key={i} aria-pressed={i === active}
        title={'Pokaż inspirację · ' + room.name} onClick={() => select(i)}>{content}</button>
        : <div className={s.room} key={i}>{content}</div>
    })}
  </div>
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog className={s.modal} ref={ref} aria-label={title} onCancel={close}>
    <div className={s.between}><h2>{title}</h2><button className={s.icon} type="button" aria-label="Zamknij" onClick={close}><X /></button></div>
    {children}
  </dialog>
}
