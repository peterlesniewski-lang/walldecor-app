'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleCheck, CloudCheck, Copy, MapPinOff, PenLine, Phone, Send, TriangleAlert } from 'lucide-react'
import { evaluateVisibleFormQuestions, filterVisibleAnswerValues, type FormQuestion } from '@/lib/installations/form-visibility'
import type { ClientFormProjection } from './client-installation-form'
import { useGuide } from './preparation-links'
import { WallpaperQuestion, displayValue, selectedKinds, issue, type Answers, type Patch } from './wallpaper-questions'
import { Header, Hero, Modal, RoomList, Scene, sceneIndex, type Room } from './wallpaper-rooms'
import s from './wallpaper.module.css'

type Props = {
  projection: ClientFormProjection
  answers: Answers
  update: (patch: Patch) => void
  submit: () => void
  preview?: boolean
  error?: string
  saveState?: 'saved' | 'saving' | 'error'
  retry?: () => void
  startCorrection?: () => void
  fee?: ReactNode
  busy?: boolean
  needsAcceptance?: boolean
  controls?: (question: FormQuestion) => ReactNode
  fieldErrors?: Record<string, string>
  validationAttempt?: number
  requestContact?: () => Promise<boolean>
}
const yes = 'Tak, zgadza się'
const change = 'Chcę coś poprawić'
const prefix = (index: number) => 'wd_r' + index + '_'
const placeholder: Room = { name: 'Ściana', scopes: [] }

function guideData(rooms: Room[], questions: FormQuestion[], answers: Answers) {
  return rooms.map((room, i) => {
    const key = prefix(i)
    const primed = answers[key + 'primed']
    const products = room.scopes.flatMap(scope => scope.products)
    return {
      index: i,
      name: room.name,
      product: products.length === 1 ? products[0].name : undefined,
      primed: primed ? displayValue(primed) : undefined,
      surface: displayValue(answers[key + 'surface']),
      remove: displayValue(answers[key + 'remove']),
      items: selectedKinds(questions.find(q => q.key === key + 'items'), answers[key + 'items']).map(t => t.kind),
    }
  })
}

function Review({ projection, rooms, visible, answers }: {
  projection: ClientFormProjection; rooms: Room[]; visible: FormQuestion[]; answers: Answers
}) {
  const submitted = projection.submission.status === 'SUBMITTED'
  function rows(questions: FormQuestion[]) {
    return <dl>{questions.map(question => {
      const file = question.type === 'FILE'
      if (file && !submitted) return null
      const names = projection.files?.filter(f => f.questionKey === question.key).map(f => f.originalFilename) ?? []
      return <div key={question.key}>
        <dt>{question.label}</dt>
        <dd>{file ? (names.join(', ') || 'Brak plików') : displayValue(answers[question.key])}</dd>
      </div>
    })}</dl>
  }
  return <details>
    <summary>{submitted ? 'Przejrzyj odpowiedzi' : 'Sprawdź odpowiedzi'}</summary>
    <RoomList rooms={rooms} />
    {rooms.map((room, i) => <section key={i}>
      <h3>{room.name}</h3>
      {rows(visible.filter(q => q.key.startsWith(prefix(i))))}
    </section>)}
    {rows(visible.filter(q => !/^wd_r\d+_/.test(q.key)))}
  </details>
}

export function WallpaperForm({
  projection, answers, update, submit, startCorrection, busy, needsAcceptance, fee, controls, fieldErrors = {},
  validationAttempt = 0, saveState = 'saved', retry, error, requestContact, preview = false,
}: Props) {
  const { questions } = projection.form
  const submitted = projection.submission.status === 'SUBMITTED'
  const rooms = projection.rooms.length ? projection.rooms : [placeholder]
  const visible = evaluateVisibleFormQuestions(questions, answers)
  const [step, setStep] = useState(0)
  const [room, setRoom] = useState(0)
  const [scene, setScene] = useState(() => sceneIndex(rooms[0], 0))
  const [selected, setSelected] = useState<number | undefined>()
  const [copied, setCopied] = useState<Patch | null>(null)
  const [modal, setModal] = useState<'scene' | 'edit' | 'away' | null>(null)
  const [correction, setCorrection] = useState('')
  const [invalid, setInvalid] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [contact, setContact] = useState(Boolean(projection.contactRequested && !submitted))
  const [requested, setRequested] = useState(Boolean(projection.contactRequested))
  const form = useRef<HTMLFormElement>(null)
  const focus = useRef<string | null>(null)
  const latestAttempt = useRef(validationAttempt)
  const info = guideData(rooms, questions, answers)
  const guide = useGuide(preview ? null : { primerKeys: [], rooms: info }, projection.number, submitted, info)
  const byRoom = rooms.map((_, i) => visible.filter(q => q.key.startsWith(prefix(i))))
  const current = byRoom[room] ?? []
  const incomplete = byRoom.map(list => list.find(q => issue(q, answers[q.key]) || fieldErrors[q.key]))
  const next = incomplete.findIndex((q, i) => i !== room && q)
  const photos = visible.find(q => q.key === 'wd_photos')
  const note = visible.find(q => q.key === 'wd_note')
  const suggest = visible.some(q => q.key.endsWith('_items') && selectedKinds(q, answers[q.key]).some(tile => tile.suggest))
  const correctionText = String(answers.wd_correction ?? '')
  const hasCorrection = answers.wd_confirm === change && correctionText.trim().length > 0

  function move(to: number, index = room, first = '') {
    setStep(to)
    setRoom(index)
    setCopied(null)
    setInvalid(first)
    setScene(sceneIndex(rooms[index] ?? placeholder, index))
    setSelected(index)
    focus.current = first
  }

  useLayoutEffect(() => {
    if (validationAttempt !== latestAttempt.current) {
      const key = Object.keys(fieldErrors)[0]
      if (key) {
        const match = key.match(/^wd_r(\d+)_/)
        const frame = requestAnimationFrame(() => {
          latestAttempt.current = validationAttempt
          move(match ? 1 : key === 'wd_confirm' || key === 'wd_correction' ? 0 : 2, match ? Number(match[1]) : room, key)
        })
        return () => cancelAnimationFrame(frame)
      }
      latestAttempt.current = validationAttempt
    }
    const key = focus.current
    if (key === null || !form.current) return
    focus.current = null
    if (!key) {
      if (preview) form.current.scrollIntoView?.({ block: 'nearest' })
      else window.scrollTo(0, 0)
      form.current.querySelector('h1')?.focus({ preventScroll: true })
      return
    }
    const block = Array.from(form.current.querySelectorAll<HTMLElement>('[data-question]')).find(el => el.dataset.question === key)
    block?.scrollIntoView?.({ block: 'center' })
    const control = block?.matches('button') ? block : block?.querySelector<HTMLElement>('select, input, textarea, button:not([aria-expanded])')
    control?.focus({ preventScroll: true })
  })

  function edit(patch: Patch) {
    setInvalid('')
    update(patch)
  }
  function duplicate() {
    const source = prefix(0)
    const target = prefix(room)
    const restore: Patch = {}
    const patch: Patch = {}
    for (const q of questions.filter(q => q.key.startsWith(target))) {
      const suffix = q.key.slice(target.length)
      if (suffix === 'primed' || q.type === 'FILE') continue
      restore[q.key] = answers[q.key] ?? null
      patch[q.key] = answers[source + suffix] ?? null
    }
    setCopied(restore)
    edit(patch)
  }
  function advance() {
    const missing = incomplete[room]
    if (missing) move(1, room, missing.key)
    else if (next >= 0) move(1, next)
    else move(2)
  }
  function finish() {
    if (step !== 2 || busy || needsAcceptance) return
    if (answers.wd_confirm !== yes && !hasCorrection) return move(0, 0, 'wd_confirm')
    const index = incomplete.findIndex(Boolean)
    if (index >= 0) return move(1, index, incomplete[index]?.key)
    submit()
  }
  function question(q: FormQuestion) {
    return <WallpaperQuestion key={q.key} question={q} value={answers[q.key]}
      error={fieldErrors[q.key] || (invalid === q.key ? issue(q, answers[q.key]) : undefined)}
      onChange={value => edit({ [q.key]: value })}>
      {q.key.endsWith('_primed') && guide?.linkFor(room)}
    </WallpaperQuestion>
  }
  const close = () => setModal(null)
  const back = <button type="button" className={s.back} aria-label="Wstecz"
    onClick={() => step === 2 ? move(1) : room ? move(1, room - 1) : move(0)} disabled={busy}><ArrowLeft /></button>
  const messages = <>
    {error && <p role="alert">{error}</p>}
    {!preview && !submitted && <div role="status" className={s.save}>
      {saveState === 'error' ? <><TriangleAlert /> Nie udało się zapisać.
        <button type="button" className={s.link} onClick={retry}>Spróbuj ponownie</button></>
        : <><CloudCheck /> {saveState === 'saving' ? 'Zapisywanie…' : 'Wszystko zapisane'}</>}
    </div>}
  </>
  return <main className={[s.wall, preview && s.preview].filter(Boolean).join(' ')} hidden={guide?.open}>
    {guide?.page}
    {!preview && <Header projection={projection} />}
    <div className={s.customer}>
      {!preview && <Hero index={scene} setIndex={index => { setScene(index); setSelected(undefined) }} />}
      <section className={s.wrap}>
        {submitted ? <article className={s.content}>
          <div className={s.seal}><CircleCheck /></div>
          <h1>{preview ? 'Podgląd zakończony' : 'Dziękujemy!'}</h1>
          {!preview && <p className={s.intro} role="status">Formularz został wysłany. Salon sprawdzi odpowiedzi i potwierdzi szczegóły montażu.</p>}
          {fee}
          {guide && <section className={s.after}>{guide.links}</section>}
          <Review projection={projection} rooms={rooms} visible={visible} answers={answers} />
          {(projection.canStartCorrection || preview) && <button type="button" className={s.link} onClick={startCorrection} disabled={busy}>
            <PenLine />{preview ? 'Powtórz podgląd' : 'Zgłoś korektę'}
          </button>}
          {messages}
        </article> : contact ? <article className={s.content}>
          <div className={s.seal}><Phone /></div>
          <h1>Poproszono o telefon</h1>
          <p className={s.intro} role="status">Prośba o kontakt trafiła do salonu. Możesz też wrócić do pytań.</p>
          <button type="button" className={s.link} onClick={() => setContact(false)}>Wróć do wypełniania</button>
          {messages}
        </article> : <form className={s.content} ref={form} onSubmit={event => { event.preventDefault(); finish() }}>
          <div className={s.progress}>
            <div className={s.eyebrow}>Krok {step + 1} z 3 · {['Zakres prac', 'Miejsce montażu', 'Na koniec'][step]}</div>
            <div className={s.meter}>{[0, 1, 2].map(i => <i key={i} className={i <= step ? s.on : undefined} />)}</div>
          </div>
          {step === 0 && <>
            <h1 tabIndex={-1}>Dzień dobry!</h1>
            <p className={s.intro}>Przygotujmy się do montażu. Sprawdź, czy zgadzają się pomieszczenia{rooms.some(r => r.measurements?.length) ? ', zakres prac i wymiary ścian.' : ' i zakres prac.'}</p>
            <RoomList rooms={rooms} active={selected} select={index => {
              setScene(sceneIndex(rooms[index], index))
              setSelected(index)
              if (preview || window.matchMedia?.('(max-width: 820px)').matches) setModal('scene')
            }} />
            {hasCorrection && <p className={s.notice}>Twoja korekta · {correctionText}</p>}
            {fieldErrors.wd_correction && <p role="alert">{fieldErrors.wd_correction}</p>}
            <div data-question="wd_confirm" className={s.actions + ' ' + s.stacked}>
              <button type="button" className={s.primary} onClick={() => {
                if (!hasCorrection) edit({ wd_confirm: yes })
                move(1, 0)
              }}>{hasCorrection ? 'Dalej z korektą' : yes}<ArrowRight /></button>
              <button type="button" data-question="wd_correction" className={s.link} onClick={() => {
                setCorrection(correctionText)
                setModal('edit')
              }}><PenLine />{hasCorrection ? 'Zmień korektę' : change}</button>
            </div>
          </>}
          {step === 1 && <>
            <h1 tabIndex={-1}>Jak wygląda ściana?</h1>
            <div className={s.tabs}>{rooms.map((r, i) => <button type="button" key={i}
              aria-pressed={i === room} onClick={() => move(1, i)}>
              <Scene index={sceneIndex(r, i)} thumb />{r.name}{!incomplete[i] && <Check aria-label="Uzupełniono" />}
            </button>)}</div>
            {room > 0 && !incomplete[0] && (copied ? <div className={s.copyNotice}>
              <span>Skopiowano odpowiedzi oprócz gruntowania</span>
              <button type="button" className={s.link} onClick={() => { edit(copied); setCopied(null) }}>Cofnij</button>
            </div> : <button type="button" className={s.link} onClick={duplicate}>
              <Copy />{rooms[0].name.toLocaleLowerCase('pl') === 'salon' ? 'Tak samo jak w salonie' : 'Skopiuj odpowiedzi · ' + rooms[0].name}
            </button>)}
            {current.map(question)}
            <div className={s.actions}>
              {back}
              <button type="button" className={s.primary} onClick={advance}>{next >= 0 ? 'Dalej · ' + rooms[next].name : 'Dalej'} <ArrowRight /></button>
            </div>
            {requestContact && <button type="button" className={s.link} onClick={() => setModal('away')}>
              <MapPinOff /> Nie ma mnie teraz na miejscu
            </button>}
          </>}
          {step === 2 && <>
            <h1 tabIndex={-1}>{photos ? 'Pokaż nam ścianę' : 'Ostatni krok'}</h1>
            {photos && <>
              <p className={s.intro}>{suggest && 'Przy tych warunkach zdjęcie szczególnie pomoże ekipie. '}Jeśli możesz, sfotografuj całą ścianę, od podłogi po sufit. {!photos.required && 'Zdjęcia są opcjonalne.'}</p>
              <div data-question={photos.key} className={s.question}>
                {preview ? <small>W podglądzie dodawanie zdjęć jest wyłączone.</small> : controls?.(photos)}
                {fieldErrors[photos.key] && <p id={'question-error-' + photos.key} role="alert">{fieldErrors[photos.key]}</p>}
              </div>
            </>}
            {note && question(note)}
            <Review projection={projection} rooms={rooms} visible={visible} answers={answers} />
            {fee}
            <div className={s.actions}>
              {back}
              <button type="submit" className={s.primary} disabled={busy || needsAcceptance}>
                {preview ? 'Testuj wysyłkę' : busy ? 'Proszę czekać…' : 'Wyślij formularz'} <Send />
              </button>
            </div>
          </>}
          {messages}
        </form>}
      </section>
    </div>
    {modal === 'scene' && <Modal title="Inspiracja" close={close}>
      <Scene index={scene} />
      <small>Przykładowa aranżacja. Wybrany wzór tapety znajdziesz w zamówieniu.</small>
    </Modal>}
    {modal === 'edit' && <Modal title="Co mamy poprawić?" close={close}>
      <p className={s.intro}>Opisz zmianę. Salon sprawdzi ją przed potwierdzeniem montażu.</p>
      <textarea className={s.field} aria-label="Korekta zakresu" maxLength={600} value={correction}
        onChange={e => setCorrection(e.target.value)} placeholder="Np. ściana w salonie ma 380 cm szerokości" />
      <button type="button" className={s.primary} disabled={!correction.trim() && !hasCorrection}
        onClick={() => {
          edit(correction.trim() ? { wd_confirm: change, wd_correction: correction.trim() } : { wd_confirm: yes })
          close()
        }}>{correction.trim() ? 'Zapisz korektę' : 'Usuń korektę'}</button>
    </Modal>}
    {modal === 'away' && requestContact && <Modal title="Wróć, kiedy Ci wygodnie" close={close}>
      <p className={s.intro}>{requested ? 'Prośba o kontakt trafiła już do salonu.' : 'Możesz wrócić do zapisanych odpowiedzi przez ten sam link lub poprosić salon o telefon.'}</p>
      {!requested && <button type="button" className={s.primary} disabled={waiting} onClick={async () => {
        setWaiting(true)
        if (await requestContact()) { setContact(true); setRequested(true); close() }
        setWaiting(false)
      }}><Phone /> Poproś o telefon z salonu</button>}
      {error && <p role="alert">{error}</p>}
      <button type="button" className={s.link} onClick={close}>Wróć do pytań</button>
    </Modal>}
  </main>
}

export function WallpaperPreview({ questions }: { questions: FormQuestion[] }) {
  const [answers, setAnswers] = useState<Answers>({})
  const [submitted, setSubmitted] = useState(false)
  const projection: ClientFormProjection = {
    brand: 'WallDecor', number: '', contact: { label: 'WallDecor', email: '' },
    rooms: [{ name: 'Salon', scopes: [{ name: 'Tapetowanie', products: [] }], measurements: ['Ściana 1 · 400 × 250 cm'] }],
    form: { templateVersion: 1, questions },
    submission: { status: submitted ? 'SUBMITTED' : 'DRAFT', revisionNumber: 1, draftVersion: 0, submittedAt: null, answers: [] },
    canStartCorrection: false, visitFee: null, files: [],
  }
  return <WallpaperForm preview key={String(submitted)} projection={projection} answers={answers}
    update={patch => setAnswers(current => {
      const next = { ...current }
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) delete next[key]
        else next[key] = value
      }
      return filterVisibleAnswerValues(questions, next)
    })}
    submit={() => setSubmitted(true)}
    startCorrection={() => { setSubmitted(false); setAnswers({}) }} />
}
