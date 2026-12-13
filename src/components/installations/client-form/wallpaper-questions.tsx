import { useState, type ReactNode } from 'react'
import { Check, ChevronDown, CircleHelp, Square } from 'lucide-react'
import type { FormQuestion, FormAnswerValue } from '@/lib/installations/form-visibility'
import { tileIcons } from './tile-icons'
import s from './wallpaper.module.css'

export type Answers = Record<string, FormAnswerValue>
export type Patch = Record<string, FormAnswerValue | null>
const special: Record<string, string> = { 'Żadne z powyższych': 'none', 'Nie wiem': 'unknown' }
const yesNo = { YES: 'Tak', NO: 'Nie', UNKNOWN: 'Nie wiem' }
export function displayValue(value: FormAnswerValue | undefined) {
  if (Array.isArray(value)) return value.join(', ')
  if (!value) return '—'
  return Object.hasOwn(yesNo, value) ? yesNo[value as keyof typeof yesNo] : value
}

export function issue(question: FormQuestion, value: FormAnswerValue | undefined) {
  if (question.type === 'FILE') return
  if (typeof value === 'string' ? !value.trim() : !value?.length) {
    if (question.required) return question.type === 'TEXT' ? 'Uzupełnij to pole.' : 'Wybierz odpowiedź.'
    return
  }
  if (question.key.endsWith('_height') && (!/^\d{1,4}$/.test(String(value)) || Number(value) < 281))
    return 'Podaj wysokość powyżej 280 cm lub zostaw puste pole.'
  if (question.key.endsWith('_depth') && (!/^\d{1,4}$/.test(String(value)) || Number(value) < 1))
    return 'Wpisz głębokość w cm lub zostaw puste pole.'
}

export function selectedKinds(question: FormQuestion | undefined, value: FormAnswerValue | undefined) {
  return question?.tileMeta?.filter((_, i) => Array.isArray(value) && value.includes(question.options?.[i] ?? '')) ?? []
}

function toggleItem(value: FormAnswerValue | undefined, option: string) {
  const values = Array.isArray(value) ? value : []
  const regular = values.filter(item => !Object.hasOwn(special, item) && item !== option)
  if (values.includes(option)) return regular
  return Object.hasOwn(special, option) ? [option] : [...regular, option]
}

export function WallpaperQuestion({ question, value, error, onChange, children }: {
  question: FormQuestion; value?: FormAnswerValue; error?: string
  onChange: (value: FormAnswerValue | null) => void; children?: ReactNode
}) {
  const [help, setHelp] = useState(false)
  const { key, label, type, options = [] } = question
  const primer = key.endsWith('_primed')
  const surface = key.endsWith('_surface')
  const tiles = type === 'MULTI'
  const choice = !surface && (type === 'SINGLE' || type === 'YES_NO_UNKNOWN' || tiles)
  const id = 'q-' + key
  const validation = { 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? id + '-error' : undefined }
  const text = typeof value === 'string' ? value : ''
  const follow = !primer && !surface && !tiles && key.startsWith('wd_r')
  const classes = [s.question, primer && s.primer, follow && s.follow, error && s.invalid].filter(Boolean).join(' ')
  return <div className={classes} data-question={key} data-question-error={!!error}
    role={choice ? 'group' : undefined} aria-label={choice ? label : undefined} {...validation}>
    {choice ? <div className={s.between}>
      <span>{label}</span>
      {primer && <button className={s.icon} aria-label="Co to jest gruntowanie?" type="button" aria-expanded={help}
        onClick={() => setHelp(!help)}><CircleHelp /></button>}
    </div> : <label htmlFor={id}>{label}</label>}
    {primer ? help && <small>{question.help || 'Chodzi o nałożenie gruntu przed tapetowaniem. Jeśli nie masz pewności, wybierz „Nie wiem”. Możesz też zapytać osobę, która przygotowała ścianę.'}</small>
      : question.help && <small>{question.help}</small>}
    {surface ? <div className={s.select}>
      <select className={s.field} id={id} value={text} {...validation} onChange={event => onChange(event.target.value || null)}>
        <option value="" disabled={question.required}>Wybierz powierzchnię</option>
        {options.map(item => <option key={item}>{item}</option>)}
      </select>
      <ChevronDown />
    </div> : tiles ? <div className={s.tiles}>
      {options.map((option, i) => {
        const kind = question.tileMeta?.[i]?.kind ?? special[option]
        const Icon = tileIcons[kind] ?? Square
        const pressed = Array.isArray(value) && value.includes(option)
        return <button key={option} type="button" aria-pressed={pressed} {...validation} onClick={() => onChange(toggleItem(value, option))}>
          <Icon aria-hidden />{option}{pressed && <i><Check aria-hidden /></i>}
        </button>
      })}
    </div> : choice ? <div className={s.choices}>
      {(type === 'YES_NO_UNKNOWN' ? Object.keys(yesNo) : options).map(option =>
        <button key={option} type="button" aria-pressed={text === option} {...validation}
          onClick={() => onChange(!question.required && text === option ? null : option)}>
          {displayValue(option)}
        </button>)}
    </div> : type === 'TEXT' ? <textarea id={id} className={s.field} value={text} {...validation}
      placeholder={question.required ? undefined : 'Opcjonalna wiadomość'} maxLength={700}
      onChange={event => onChange(event.target.value.trim() ? event.target.value : null)} />
    : <input id={id} className={s.field} value={text} {...validation}
      inputMode="numeric" maxLength={4} placeholder={key.endsWith('_height') ? 'np. 320' : 'np. 20'}
      onChange={event => onChange(event.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '') || null)} />}
    {primer && text && text !== 'YES' && <small>Możesz przejść dalej. Salon ustali z Tobą przygotowanie tej ściany.</small>}
    {children}
    {error && <p role="alert" id={id + '-error'}>{error}</p>}
  </div>
}
