'use client'
import { useState, useTransition, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { saveContact } from '@/app/(dashboard)/wyp/actions'
import { snapshot, type Loan } from '@/lib/loans/model'
import { contactedToday, reminderText, smsUrl } from '@/lib/loans/reminders'
import css from './loans.module.css'

const when = new Intl.DateTimeFormat('pl-PL', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Warsaw',
})
const labels: Record<string, string> = { note: 'Notatka', sms: 'Wysłano SMS', call: 'Rozmowa telefoniczna' }

const subscribe = () => () => {}
const isApple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export function Contact({ loan, day }: { loan: Loan; day: string }) {
  const router = useRouter()
  const [busy, start] = useTransition()
  const [note, write] = useState('')
  const [message, set] = useState('')
  const apple = useSyncExternalStore(subscribe, isApple, () => false)
  const active = !!snapshot(loan).remaining.length
  const text = reminderText(loan, day)
  const contacts = loan.contacts ?? []
  const lastNote = contacts.find((c) => c.body)
  function log(kind: 'note' | 'call' | 'sms') {
    set('')
    start(async () => {
      try {
        const result = await saveContact(
          { kind, id: loan.id, version: loan.version, body: note },
          loan.centerId,
        )
        if (result.error) set(result.error)
        else {
          write('')
          set('Zapisano w historii kontaktu.')
        }
        router.refresh()
      } catch {
        set('Nie udało się potwierdzić zapisu. Sprawdź historię.')
      }
    })
  }
  return (
    <div className={css.contact}>
      <strong>Kontakt i notatki</strong>
      {contacts.length > 0 && (
        <small>
          Ostatni wpis · {labels[contacts[0].kind]} · {when.format(contacts[0].createdAt)} ·{' '}
          {contacts[0].staff}
        </small>
      )}
      {lastNote && contacts.length > 1 && (
        <div>
          <small>
            Ostatnia notatka · {when.format(lastNote.createdAt)} · {lastNote.staff}
          </small>
          <p>{lastNote.body}</p>
        </div>
      )}
      {contactedToday(loan, day) && <b>Kontakt w sprawie tego terminu już dziś odnotowano.</b>}
      {active && (
        <details>
          <summary>Przypomnienie SMS</summary>
          <p>{text}</p>
          <div className={css.actions}>
            <a href={smsUrl(loan.phone, text, apple)}>Otwórz SMS</a>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text)
                  set('Skopiowano tekst SMS.')
                } catch {
                  set('Zaznacz i skopiuj treść powyżej.')
                }
              }}
            >
              Kopiuj tekst
            </button>
          </div>
          <small>Wyślij wiadomość w telefonie. Dopiero po wysłaniu zapisz kontakt poniżej.</small>
          <button type="button" disabled={busy} onClick={() => log('sms')}>
            Oznacz SMS jako wysłany
          </button>
        </details>
      )}
      <label>
        Notatka dla zespołu
        <textarea
          value={note}
          rows={2}
          maxLength={1000}
          disabled={busy}
          placeholder="np. Klient odda w piątek"
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <div className={css.actions}>
        <button disabled={busy || !note.trim()} onClick={() => log('note')}>
          Dodaj notatkę
        </button>
        {active && (
          <button disabled={busy} onClick={() => log('call')}>
            Odnotuj rozmowę
          </button>
        )}
      </div>
      {message && <small role="status">{message}</small>}
      {contacts.length > 0 && (
        <details open={contacts.length === 1}>
          <summary>Historia kontaktu ({contacts.length})</summary>
          {contacts.map((c) => (
            <div key={c.id}>
              <small>
                {when.format(c.createdAt)} · {c.staff} · {labels[c.kind]}
              </small>
              {c.body && <p>{c.body}</p>}
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
