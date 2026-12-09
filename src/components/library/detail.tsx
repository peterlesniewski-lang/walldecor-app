import { BrandField } from '@/components/library/brand'
import { brandList } from '@/lib/library/names'
import { manualConflicts } from '@/lib/loans/service'
import { CoverEditor } from './cover'
import { Labels } from './labels'
import { parts } from '@/lib/library/names'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { salons } from '@/lib/loans/model'
import type { LibrarySource } from '@/generated/prisma'
import { Form, Tags } from './forms'
import { ShopPanel } from './shop-panel'
import { readShop } from '@/lib/library/shop-model'
import css from './library.module.css'

const states = { pending: 'Do sprawdzenia', ready: 'Potwierdzony', repair: 'W naprawie', retired: 'Wycofany' }
export function Source({ s }: { s: LibrarySource }) {
  const raw = JSON.parse(s.raw) as { headers: string[]; values: (string | null)[]; metadata?: unknown }
  const links = [...new Set(JSON.stringify(raw.metadata ?? {}).match(/https?:\/\/[^"\\\s]+/g) ?? [])]
  return (
    <details>
      <summary>
        {s.sheet} · wiersz {s.row} · {raw.values[s.sheet.trim() === 'Tapety' ? 0 : 1] || 'Bez nazwy'}{' '}
        {s.reason && '· ' + s.reason}
      </summary>
      <dl>
        {raw.values.map((v, i) =>
          v ? (
            <div key={i}>
              <dt>{raw.headers[i] || i + 1}</dt>
              <dd>
                {/^https?:\/\//i.test(v) ? (
                  <a href={v} target="_blank" rel="noreferrer">
                    {v}
                  </a>
                ) : (
                  v
                )}
              </dd>
            </div>
          ) : null,
        )}
      </dl>
      {links.map((url) => (
        <p key={url}>
          <a href={url} target="_blank" rel="noreferrer">
            {url}
          </a>
        </p>
      ))}
      {raw.metadata != null && (
        <details>
          <summary>Notatki i formatowanie źródła</summary>
          <pre>{JSON.stringify(raw.metadata, null, 2)}</pre>
        </details>
      )}
      <Form
        kind="source"
        button="Zapisz decyzję"
        warning="Zmiana przypisania dotyczy źródła. Sprawdź osobno liczbę egzemplarzy na obu kartach."
      >
        <input type="hidden" name="id" value={s.id} />
        <label>
          Numer karty docelowej · puste pomija wpis
          <input name="target" type="number" min="1" defaultValue={s.collectionId ?? ''} />
        </label>
        <label>
          Uzasadnienie
          <input name="reason" required />
        </label>
      </Form>
    </details>
  )
}
export async function Detail({
  id,
  admin,
  manager,
  center,
  enabled,
}: {
  id: number
  admin: boolean
  manager: string | null
  center: string | null
  enabled: string[]
}) {
  const r = await prisma.libraryCollection.findUnique({
    where: { id },
    include: {
      cover: { select: { revision: true } },
      copies: {
        orderBy: { code: 'asc' },
        include: { _count: { select: { items: { where: { returnedAtVersion: null } } } } },
      },
      sources: admin,
    },
  })
  if (!r) notFound()
  const conflict = await manualConflicts(prisma)
  const label = parts(r.name, r.brand)
  const rev = { id, updatedAt: r.updatedAt }
  const shop = readShop(r.shopData)
  const vocabulary = admin
    ? await prisma.libraryCollection.findMany({ where: { tags: { not: '' } }, select: { tags: true } })
    : []
  const choices = [
    ...new Set(
      [...vocabulary.flatMap((v) => v.tags.split(',')), ...shop.approved]
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ].sort((a, b) => a.localeCompare(b, 'pl'))
  return (
    <div key={r.id}>
      <p className={css.count}>
        Karta {id} · {r.archived ? 'Archiwum' : label.brand || 'Producent do ustalenia'}
      </p>
      <h2 className={css.title}>{label.title}</h2>
      <CoverEditor id={id} name={r.name} cover={r.cover} large remove={admin} archived={r.archived} />
      {r.review && <p role="alert">{r.review}</p>}
      <p>{[r.tags, ...shop.approved].filter(Boolean).join(' · ') || 'Bez tagów'}</p>
      {r.searchText && (
        <details>
          <summary>Wzory w kolekcji</summary>
          <pre>{r.searchText}</pre>
        </details>
      )}
      <div className={css.pair}>
        {Object.entries(salons).map(([s, label]) => {
          const own = admin || (manager === s && (!center || s === center)),
            verified = s === 'PUL' ? r.pulVerified : r.jagVerified
          const copies = r.copies.filter((c) => c.centerId === s)
          return (
            <section key={s}>
              <h2>{label}</h2>
              <p>
                {verified ? 'Spis potwierdzony' : 'Spis do potwierdzenia'} ·{' '}
                {enabled.includes(s) ? 'Wydania z Biblioteki' : 'Tryb przejściowy · kod lub nazwa'}
              </p>
              {!copies.length && <p>Brak zarejestrowanych sztuk.</p>}
              {copies.map((c) => (
                <article key={c.id}>
                  {(!center || center === s) && c.status !== 'retired' && (
                    <Labels items={[{ id: c.id, code: c.code, name: r.name, center: label }]} />
                  )}{' '}
                  <code>{c.code}</code> ·{' '}
                  {c._count.items ? 'Wypożyczony' : states[c.status as keyof typeof states]}
                  {!c._count.items && !r.archived && (
                    <>
                      {c.status === 'ready' && conflict(s, r.name, c.code) && (
                        <small>Sprawdź otwarte wydanie bez kodu o tej nazwie.</small>
                      )}
                      {c.status === 'ready' &&
                        !conflict(s, r.name, c.code) &&
                        !r.review &&
                        (!center || center === s) && (
                          <Link className={css.action} href={'/wyp?salon=' + s + '&copy=' + c.id}>
                            Wypożycz
                          </Link>
                        )}
                      {own && (
                        <Form row={rev} kind="copy" button="Zapisz stan">
                          <input type="hidden" name="copy" value={c.id} />
                          <label>
                            Stan egzemplarza
                            <select name="status" defaultValue={c.status}>
                              {Object.entries(states).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </label>
                          {admin ? (
                            <label>
                              Salon
                              <select name="center" defaultValue={s}>
                                {Object.entries(salons).map(([k, v]) => (
                                  <option value={k} key={k}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : (
                            <input type="hidden" name="center" value={s} />
                          )}
                        </Form>
                      )}
                    </>
                  )}
                </article>
              ))}
              {(!center || s === center) && !r.archived && (
                <>
                  <details>
                    <summary>Dodaj egzemplarz</summary>
                    <p>
                      Nowa sztuka trafi do sprawdzenia. Kierownik salonu lub administrator może ją potem
                      potwierdzić.
                    </p>
                    <Form kind="add" row={rev} button="Dodaj sztukę">
                      <input type="hidden" name="center" value={s} />
                      <label>
                        Kod na grzbiecie
                        <input name="code" maxLength={24} placeholder="Puste nada kod automatycznie" />
                      </label>
                    </Form>
                  </details>
                  {own && !verified && (
                    <Form
                      kind="verify"
                      row={rev}
                      button="Potwierdź pełny spis"
                      warning={
                        'Czy liczba sztuk w salonie ' + label + ' jest zgodna, łącznie z wydanymi klientom?'
                      }
                    >
                      <input type="hidden" name="center" value={s} />
                    </Form>
                  )}
                </>
              )}
            </section>
          )
        })}
      </div>
      {admin && (
        <>
          <section>
            <h2>Dane kolekcji</h2>
            <Form kind="edit" row={rev} button="Zapisz kartę">
              <BrandField
                initial={label.brand}
                names={brandList(
                  await prisma.libraryCollection.findMany({ select: { name: true, brand: true } }),
                )}
              />
              <label>
                Wzornik i wydanie
                <input name="name" required maxLength={150} defaultValue={label.title} />
              </label>
              <label>
                Inne nazwy po przecinku
                <input name="aliases" defaultValue={r.aliases} />
              </label>
              <Tags key={r.tags} initial={r.tags} choices={choices} />
              <label>
                Decyzja redakcji i uwagi
                <input
                  name="editorial"
                  defaultValue={r.editorial}
                  placeholder="np. nie dodajemy — koniec kolekcji"
                />
              </label>
              {r.review && (
                <label>
                  <input type="checkbox" name="resolve" value="yes" /> Porównałem źródła i rozstrzygnąłem
                  uwagi
                </label>
              )}
            </Form>
            <Form
              kind="archive"
              row={rev}
              button={r.archived ? 'Przywróć kolekcję' : 'Archiwizuj kolekcję'}
              warning="Zmienić dostępność całej kolekcji w obu salonach?"
            >
              <input type="hidden" name="archive" value={r.archived ? 'no' : 'yes'} />
            </Form>
          </section>
          <section>
            <h2>Arkusz i zadania</h2>
            <p>
              Publikacja wg arkusza · {r.webHint || 'brak danych'} / sugerowany węzeł · {r.menuHint || 'brak'}
            </p>
            {r.sources.map((s) => (
              <Source key={s.id} s={s} />
            ))}
          </section>
          <ShopPanel id={id} />
        </>
      )}
    </div>
  )
}
