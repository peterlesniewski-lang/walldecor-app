'use client'

import Image from 'next/image'
import styles from './guide.module.css'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  Printer,
  RotateCcw,
  BookOpen,
  CheckCircle2,
  Info,
} from 'lucide-react'
function Logo() {
  return (
    <div className={styles.brand}>
      <svg viewBox="0 0 42 36" aria-hidden="true">
        <path
          d="M2 5 13 32 24 5M18 5 29 32 40 5M10 5 17 22M26 5 33 22"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      </svg>
      WallDecor
    </div>
  )
}

const hero = '/przygotowanie-sciany/przygotowanie.webp'
const original = '/przygotowanie-sciany/przygotowanie-scian-pod-tapetowanie-walldecor.pdf'
const smooth = '/przygotowanie-sciany/poradnik/1.webp'
const colour = '/przygotowanie-sciany/poradnik/2.webp'
const primer = '/przygotowanie-sciany/poradnik/3.webp'
const edges = '/przygotowanie-sciany/poradnik/4.webp'
const trim = '/przygotowanie-sciany/poradnik/5.webp'
const sockets = '/przygotowanie-sciany/poradnik/6.webp'
const access = '/przygotowanie-sciany/poradnik/7.webp'

const steps = [
  {
    id: 'smooth',
    image: smooth,
    title: 'Gładka powierzchnia',
    text: 'Wyrównaj ścianę tak starannie jak przed malowaniem. Tapeta może uwydatnić ubytki i nierówności. Przed tapetowaniem nie maluj tej ściany wałkiem.',
  },
  {
    id: 'colour',
    image: colour,
    title: 'Jednolity kolor',
    text: 'Jeśli ściana wymaga malowania, zachowaj kolejność podaną poniżej. Unikaj farb gruntujących i nie dodawaj gruntu do farby.',
    sequence: ['Grunt', 'Farba', 'Grunt'],
  },
  {
    id: 'primer',
    image: primer,
    title: 'Gruntowanie pod tapetę',
    text: 'Użyj gruntu penetrującego, np. Ceresit CT 17. Dotyczy to ścian z płyt gipsowo-kartonowych, tynkowanych, w stanie deweloperskim, malowanych i cementowo-wapiennych.',
    sequence: [
      'Wcieraj grunt obficie w ścianę za pomocą pędzla.',
      'Następnego dnia zagruntuj ścianę ponownie.',
      'Po wyschnięciu lekko zwilż fragment ściany. Sprawdź, czy zachowuje kolor. Jeśli ciemnieje, skontaktuj się z salonem.',
    ],
  },
  {
    id: 'edges',
    image: edges,
    title: 'Sąsiednie ściany',
    text: 'Pomaluj sąsiednie ściany na gotowo. W narożnikach przeciągnij farbę kilka milimetrów na ścianę przeznaczoną pod tapetę.',
  },
  {
    id: 'trim',
    image: trim,
    title: 'Listwy, futryny i ramy okienne',
    text: 'Uszczelnij akrylem połączenia przy listwach, futrynach, ramach okiennych i innych elementach przylegających do tapety. Dokładnie umyj te elementy.',
  },
  {
    id: 'sockets',
    image: sockets,
    title: 'Gniazdka, włączniki i otwory',
    text: 'Ustal z elektrykiem przygotowanie gniazdek i włączników bez ramek ozdobnych. Otwory pod oświetlenie i obrazy przygotuj przed wizytą ekipy.',
  },
  {
    id: 'access',
    image: access,
    title: 'Grzejniki i dostęp do ściany',
    text: 'Zleć instalatorowi zdjęcie grzejników ze ściany przeznaczonej do tapetowania. Odsuń meble od tej ściany na co najmniej 1 metr.',
  },
]
export const stepIds = steps.map((s) => s.id)
export type PreparationGuideProps = {
  room?: { name: string; product?: string }
  answer?: { primed?: string; items?: string[]; surface?: string; remove?: string }
  progress: string[]
  onProgress: (ids: string[]) => void
  saved?: boolean
  printCopy?: boolean
  back?: () => void
  summary?: boolean
}

function hint(id: string, a: PreparationGuideProps['answer']) {
  if (!a) return ''
  if (id === 'primer') {
    if (a.primed === 'Nie wiem')
      return 'Zapytaj osobę, która przygotowała ścianę, czy i czym ją zagruntowała. Jeśli nie masz potwierdzenia, pozostaw „Nie wiem” w formularzu.'
    if (a.primed === 'Nie')
      return 'Ściana jest jeszcze bez gruntu. Ustal z salonem, kto zajmie się gruntowaniem przed montażem.'
    if (a.primed === 'Tak')
      return 'W formularzu zaznaczono „Tak”. Sprawdź z wykonawcą, jak przygotował ścianę, zanim zdecydujesz o ponownym gruntowaniu.'
  }
  if (id === 'smooth') {
    if (a.items?.includes('moisture'))
      return 'Zgłoszono wilgoć. Przed dalszymi pracami omów stan ściany z salonem.'
    if (a.surface === 'Stara tapeta')
      return 'Na ścianie jest już tapeta. Najpierw ustal z salonem, kto usunie starą okładzinę i oceni podłoże.'
    if (a.items?.includes('damage'))
      return 'Zgłoszono uszkodzenia ściany. Ustal z salonem, kto je naprawi przed gruntowaniem.'
  }
  if (id === 'access' && a.items?.includes('radiator') && a.remove !== 'Wszystkie')
    return 'W formularzu zaznaczono grzejnik. Jeśli zostaje na miejscu, ustal z salonem, jak ekipa uzyska dostęp do ściany.'
  return ''
}

export function PreparationGuide({
  room,
  answer,
  progress = [],
  onProgress,
  saved = true,
  printCopy = false,
  back,
  summary = false,
}: PreparationGuideProps) {
  const checked = steps.filter((step) => progress.includes(step.id)).map((step) => step.id)
  const [opened, setOpen] = useState<string[]>(() =>
    [back && !summary ? 'primer' : steps.find((step) => !checked.includes(step.id))?.id].filter(
      (id): id is string => !!id,
    ),
  )
  const [undo, setUndo] = useState<string[] | null>(null)
  const heading = useRef<HTMLButtonElement>(null)
  const all = opened.length === steps.length
  const total = checked.length
  const complete = total === steps.length
  function printList() {
    if (!back) return window.print()
    // Browser print headers may include the current URL. Never give a contractor
    // the private /m/ link, room details or form answers. Only copy seven ticks.
    const marks = stepIds.map(id => checked.includes(id) ? '1' : '0').join('')
    window.open('/przygotowanie-sciany#druk=' + marks, '_blank', 'noopener,noreferrer')
  }
  function toggle(id: string) {
    setUndo(null)
    onProgress(checked.includes(id) ? checked.filter((k) => k !== id) : [...checked, id])
  }
  function expand(id: string) {
    setOpen((old) => (old.includes(id) ? old.filter((k) => k !== id) : [...old, id]))
  }
  const focusPrimer = Boolean(back && !summary)
  useLayoutEffect(() => {
    if (!focusPrimer) return
    const target = heading.current
    target?.focus({ preventScroll: true })
    const frame = requestAnimationFrame(() => {
      if (
        target &&
        (target.getBoundingClientRect().bottom > window.innerHeight - 225 ||
          target.getBoundingClientRect().top < 74)
      )
        target.closest('li')?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [focusPrimer])
  return (
    <div className={styles.prepPage}>
      <header className={styles.prepBar}>
        <Logo />
        {back && (
          <button type="button" className={styles.prepBack} onClick={back}>
            <ArrowLeft />
            Wróć do formularza
          </button>
        )}
        <div className={styles.prepTools}>
          <button type="button" aria-label="Drukuj listę" title="Drukuj listę" onClick={printList}>
            <Printer />
            <span>Drukuj listę</span>
          </button>
          <a
            aria-label="Pobierz oryginalny PDF"
            title="Pobierz oryginalny PDF"
            download="przygotowanie-scian-pod-tapetowanie-walldecor.pdf"
            referrerPolicy="no-referrer"
            href={original}
          >
            <Download />
            <span>Pobierz PDF</span>
          </a>
        </div>
      </header>
      <main className={styles.prepMain}>
        <section className={styles.prepIntro}>
          <div className={styles.eyebrow}>
            {room ? [room.name, room.product].filter(Boolean).join(' · ') : 'Poradnik przed montażem'}
          </div>
          <h1>Jak przygotować ścianę przed tapetowaniem?</h1>
          <Image
            unoptimized
            width={1122}
            height={1402}
            referrerPolicy="no-referrer"
            className={styles.prepHero}
            src={hero}
            alt="Pędzel do gruntowania i rolka tapety z motywem botanicznym"
          />
          <div className={styles.prepBefore}>
            <h2>Zanim zaczniesz</h2>
            <p>Tapetowanie zaplanuj na koniec remontu. Dokładnie posprzątaj po pracach wykończeniowych.</p>
            <p>
              Nie pisz na ścianie. Wskazówki dla ekipy zapisz na kartce i przyklej ją delikatną taśmą
              malarską.
            </p>
          </div>
        </section>
        <section className={styles.prepList}>
          <div className={styles.prepListTitle}>
            <h2>Twoja lista</h2>
            <span role="status">
              {total} z {steps.length} <span>sprawdzonych</span>
            </span>
          </div>
          <div className={styles.prepMeter} aria-hidden="true">
            {steps.map((step) => (
              <i key={step.id} className={checked.includes(step.id) ? styles.marked : ''} />
            ))}
          </div>
          <div className={styles.prepMenu}>
            <small>Odhacz sprawdzone punkty.</small>
            <button type="button" onClick={() => setOpen(all ? [] : steps.map((s) => s.id))}>
              {all ? 'Zwiń wszystkie' : 'Rozwiń wszystkie'}
            </button>
          </div>
          <ol>
            {steps.map(({ id, image, title, text, sequence }, i) => {
              const open = opened.includes(id)
              const done = checked.includes(id)
              const extra = hint(id, answer)
              return (
                <li
                  key={id}
                  className={[open && styles.expanded, done && styles.checked].filter(Boolean).join(' ')}
                >
                  <div className={styles.prepRow}>
                    <label className={styles.prepCheck}>
                      <input type="checkbox" checked={done} aria-label={title} onChange={() => toggle(id)} />
                      <span>{done ? <Check /> : null}</span>
                    </label>
                    <button
                      type="button"
                      ref={id === 'primer' ? heading : null}
                      className={styles.prepTitle}
                      aria-controls={'prep-' + id}
                      aria-expanded={open}
                      onClick={() => expand(id)}
                    >
                      <Image
                        width={310}
                        height={112}
                        unoptimized
                        src={image}
                        alt=""
                        referrerPolicy="no-referrer"
                      />
                      <span>
                        <b>{i + 1}.</b> {title}
                      </span>
                      <ChevronDown />
                    </button>
                  </div>
                  <div
                    id={'prep-' + id}
                    className={[styles.prepBody, !open && styles.collapsed].filter(Boolean).join(' ')}
                  >
                    {extra && (
                      <div className={styles.prepHint}>
                        <Info />
                        <span>{extra}</span>
                      </div>
                    )}
                    <p>{text}</p>
                    {id === 'colour' && (
                      <div className={styles.coatOrder}>
                        {sequence?.map((s, n) => (
                          <span key={n}>{s}</span>
                        ))}
                      </div>
                    )}
                    {id === 'primer' && (
                      <>
                        <ol className={styles.primerSteps}>
                          {sequence?.map((line, n) => (
                            <li key={n}>
                              <b>{n + 1}</b>
                              <span>{line}</span>
                            </li>
                          ))}
                        </ol>
                        <small>
                          To zalecenia WallDecor. Przed rozpoczęciem sprawdź instrukcje wybranej tapety i
                          gruntu. W razie różnic skonsultuj się z salonem.
                        </small>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
          {complete && (
            <div className={styles.prepDone}>
              <CheckCircle2 />
              Wszystkie punkty na liście są zaznaczone.
            </div>
          )}
          <div className={styles.prepFoot}>
            <small>
              {printCopy
                ? 'To kopia do wydruku. Zmiany pozostaną tylko w tej karcie.'
                : saved
                  ? 'Lista zapisuje się na tym urządzeniu.'
                  : 'Lista jest dostępna do zamknięcia strony.'}{' '}
              {back
                ? 'Zaznaczenia nie zmieniają odpowiedzi w formularzu.'
                : 'Gotowość do montażu potwierdza salon.'}
            </small>
            {undo ? (
              <button
                type="button"
                onClick={() => {
                  onProgress(undo)
                  setUndo(null)
                }}
              >
                <RotateCcw />
                Cofnij
              </button>
            ) : (
              total > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setUndo(checked)
                    onProgress([])
                  }}
                >
                  <RotateCcw />
                  Wyczyść listę
                </button>
              )
            )}
          </div>
          {back && (
            <button type="button" className={styles.prepReturn} onClick={back}>
              <ArrowLeft />
              Wróć do formularza
            </button>
          )}
          <a
            className={styles.prepOriginal}
            download="przygotowanie-scian-pod-tapetowanie-walldecor.pdf"
            referrerPolicy="no-referrer"
            href={original}
          >
            <BookOpen />
            Oryginalna instrukcja WallDecor (PDF)
          </a>
        </section>
      </main>
    </div>
  )
}
