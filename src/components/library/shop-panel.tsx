'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { shopAction } from '@/app/(dashboard)/biblioteka/shop-actions'
import { clean, suggestions } from '@/lib/library/shop-model'

type View = NonNullable<Awaited<ReturnType<typeof shopAction>>['value']>
const date = (s?: string) => (s ? new Date(s).toLocaleString('pl-PL') : 'jeszcze nie wykonano')
const field = 'rounded border border-stone-300 bg-white px-2 py-1 text-stone-900'
const button = 'rounded border border-stone-400 px-3 py-1.5 hover:bg-stone-100 disabled:opacity-50'
const primary = 'rounded bg-teal-900 px-3 py-2 text-white hover:bg-teal-800 disabled:opacity-50'
export function ShopPanel({ id }: { id: number | null }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="my-3 border-y border-stone-300 py-3 text-sm">
      <button
        type="button"
        aria-expanded={open}
        className="font-semibold underline underline-offset-4"
        onClick={() => setOpen(!open)}
      >
        {open ? 'Zwiń · ' : ''}
        {id === null ? 'IdoSell · synchronizacja tygodniowa i ręczna' : 'IdoSell · powiązania, wzory i tagi'}
      </button>
      {open && <Panel key={id ?? 'all'} id={id} />}
    </section>
  )
}
function Panel({ id }: { id: number | null }) {
  const router = useRouter()
  const [view, set] = useState<View>()
  const [error, fail] = useState('')
  const [working, wait] = useState(false)
  const run = useCallback(
    async (command: unknown, refresh = true) => {
      wait(true)
      fail('')
      try {
        const result = await shopAction(command)
        if (result.value) {
          set(result.value)
          if (refresh && !result.value.busy) router.refresh()
        } else fail(result.error || 'Nie udało się odczytać danych.')
      } catch {
        fail('Brak połączenia. Sprawdź wynik po odświeżeniu.')
      } finally {
        wait(false)
      }
    },
    [router],
  )
  useEffect(() => {
    void run({ kind: 'read', id }, false)
  }, [id, run])
  useEffect(() => {
    if (!view?.busy) return
    const timer = setTimeout(() => void run({ kind: 'read', id }), 3500)
    return () => clearTimeout(timer)
  }, [view, run, id])
  return (
    <div className="mt-3 space-y-3">
      {error && <p role="alert">{error}</p>}
      {!view && !error && <p>Wczytuję dane sklepu…</p>}
      {view && (
        <>
          <p>
            Ostatni pełny odczyt · {date(view.success)}.{' '}
            {view.weekly ? 'Harmonogram co 7 dni.' : 'Harmonogram wyłączony.'}
          </p>
          {view.weekly && view.configured && view.next && (
            <p>Następny pełny odczyt od {date(view.next)}. Serwer sprawdza termin co 15 minut.</p>
          )}
          {!view.configured && <p>Połączenie ze Studio lub IdoSell wymaga konfiguracji na serwerze.</p>}
          {view.busy && (
            <p role="status">
              Trwa odczyt od {date(view.started)}. Gotowe {view.processed}, błędy {view.failed}.
            </p>
          )}
          {view.error && (
            <p role="alert" className="text-red-800">
              {view.error}
            </p>
          )}
          {view.collection ? (
            <Review
              key={view.collection.revision}
              item={view.collection}
              tagging={view.tagging}
              busy={working || view.busy}
              configured={view.configured}
              run={run}
            />
          ) : (
            <>
              <p>
                Odczyt pobiera polskie menu i produkty wszystkich przypiętych kolekcji. Zmiany pozostają w
                Bibliotece.
              </p>
              <button
                type="button"
                className={primary}
                disabled={!view.configured || working || view.busy}
                onClick={() => run({ kind: 'all' })}
              >
                Odśwież teraz
              </button>
              <h3>Powiąż kolekcje z IdoSell</h3>
              <p>
                Sprawdzimy producenta, pełną nazwę wydania, numer z arkusza i marki produktów. Pominiemy
                konflikty i istniejące powiązania. Produkty oraz propozycje tagów pojawią się od razu po
                dopasowaniu. Widoczność kart sprawdzi pełny odczyt.
              </p>
              <button
                type="button"
                className={button}
                disabled={!view.configured || working || view.busy}
                onClick={() => run({ kind: 'match' })}
              >
                Powiąż jednoznaczne kolekcje
              </button>
              {view.batch && (
                <p>
                  Partia z {date(view.batch.started)} · nowe powiązania {view.batch.linked} · produkty{' '}
                  {view.batch.products} · propozycje tagów {view.batch.tags} · pozostało bez powiązania{' '}
                  {view.batch.review} · błędy odczytu {view.batch.errors}
                </p>
              )}
              <Link className="underline" href="/biblioteka?links=review">
                Sprawdź niepowiązane kolekcje
              </Link>
            </>
          )}
        </>
      )}
    </div>
  )
}
function Review({
  item,
  tagging,
  busy,
  configured,
  run,
}: {
  item: NonNullable<View['collection']>
  tagging: boolean
  busy: boolean
  configured: boolean
  run: (c: unknown) => Promise<void>
}) {
  const { data: d, id, revision } = item
  const [query, search] = useState('')
  const [nodes, select] = useState(d.nodes)
  const [exclude, omit] = useState(d.exclude)
  const [expected, edit] = useState(d.expected.join('\n'))
  const [labels, label] = useState<Record<string, string>>({})
  const [selected, choose] = useState<string[]>([])
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const options = item.nodes
    .filter(
      (n) =>
        !nodes.includes(n.id) &&
        (query
          ? clean(n.path).includes(clean(query)) || String(n.id) === query
          : item.hint === String(n.id) || clean(item.name).includes(clean(n.name))),
    )
    .slice(0, 20)
  const evidence = suggestions(d)
  const stale = Object.entries(d.decisions).filter(
    ([k, v]) => v.state === 'accept' && !evidence.some((e) => e.key === k),
  )
  const change = (keys: string[], state: string) =>
    run({
      kind: 'tags',
      id,
      revision,
      changes: keys.map((key) => ({
        key,
        state,
        tag: labels[key] ?? evidence.find((e) => e.key === key)?.source.text.toLowerCase() ?? '',
      })),
    })
  const mapping = {
    nodes,
    exclude,
    expected: [
      ...new Set(
        expected
          .split(/[\n,;]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ],
  }
  const dirty =
    JSON.stringify(mapping) !== JSON.stringify({ nodes: d.nodes, exclude: d.exclude, expected: d.expected })
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <p>
        Odczyt kolekcji · {date(d.checked)}. Trop z arkusza · {item.hint || 'brak'}.
      </p>
      {d.awaitingVisibility && (
        <p>
          Produkty pobrano z IdoSell. Widoczność na stronie sprawdzi pełny odczyt lub ręczne odświeżenie tej
          karty.
        </p>
      )}
      {d.error && <p role="alert">{d.error}</p>}
      <strong>Polskie menu · sklep 1, menu 1</strong>
      {!item.nodes.length && <p>Najpierw pobierz menu przyciskiem „Odśwież teraz” na liście Biblioteki.</p>}
      {nodes.map((n) => (
        <p key={n}>
          #{n} {item.nodes.find((x) => x.id === n)?.path || 'brak w menu'}{' '}
          <button type="button" className={button} onClick={() => select(toggle(nodes, n))}>
            Odepnij
          </button>
        </p>
      ))}
      <label className="block">
        Znajdź węzeł po nazwie lub ID{' '}
        <input className={field} value={query} onChange={(e) => search(e.target.value)} />
      </label>
      {options.map((n) => (
        <div key={n.id}>
          <button type="button" className={button} onClick={() => select([...nodes, n.id])}>
            Przypnij #{n.id} · {n.path}
          </button>
        </div>
      ))}
      <label className="block">
        Pełny spis oczekiwanych kodów produktów z wydania, po jednym w wierszu. Pozostaw pusty, jeśli
        nieznany.
        <textarea
          className={field + ' block w-full'}
          value={expected}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <p>
        {d.expected.length
          ? `Publiczne kody ${d.expected.length - d.missing.length}/${d.expected.length}. Bez potwierdzonej karty · ${d.missing.join(', ') || 'brak'}`
          : 'Kompletność nieznana.'}
      </p>
      {d.nodes.length > 0 && !d.products.length && (
        <p>W przypiętym menu nie znaleziono produktów po odjęciu próbek.</p>
      )}
      {d.differences.map((s) => (
        <p key={s} className="text-amber-900">
          {s}
        </p>
      ))}
      <details>
        <summary>Produkty i wykluczenia ({d.products.length})</summary>
        {d.products.map((p) => (
          <div className="border-b py-2" key={p.id}>
            <label>
              <input
                type="checkbox"
                checked={exclude.includes(p.id)}
                onChange={() => omit(toggle(exclude, p.id))}
              />{' '}
              Wyklucz
            </label>{' '}
            · #{p.id} {p.brand} {p.code} {p.name} ·{' '}
            {p.url ? (
              <a className="underline" href={p.url} target="_blank" rel="noreferrer">
                Karta publiczna
              </a>
            ) : p.visibility === 'hidden' ? (
              'ukryta w panelu'
            ) : (
              'brak potwierdzenia'
            )}{' '}
            {p.group && ` · grupa ${p.group}`}
          </div>
        ))}
      </details>
      <button
        type="button"
        className={primary}
        disabled={!configured || (!nodes.length && !d.nodes.length)}
        onClick={() => run({ kind: 'refresh', id, revision, mapping })}
      >
        Zapisz powiązania i odśwież kolekcję
      </button>
      {dirty && <p>Zapisz powiązania przed oceną tagów. Do zakończenia odczytu widzisz poprzednie wyniki.</p>}
      <fieldset disabled={dirty} className="space-y-2">
        <legend className="font-semibold">Tagi z parametrów · reguła 1 · {d.pending} do oceny</legend>
        {!tagging && <p>Nowe sugestie są wyłączone.</p>}
        {stale.map(([k, v]) => (
          <p key={k}>
            Brak aktualnego dowodu dla „{v.tag}” · {k}{' '}
            <button type="button" className={button} onClick={() => change([k], 'reset')}>
              Usuń decyzję
            </button>
          </p>
        ))}
        {tagging && (
          <>
            {evidence.map((e) => (
              <div key={e.key} className="space-y-1 border-b py-2">
                <p>
                  {e.name} #{e.product} · {e.group} · {e.source.label} #{e.source.parameter} / {e.source.text}{' '}
                  #{e.source.value}
                </p>
                {e.decision ? (
                  <p>
                    {e.decision.state === 'accept' ? 'Przyjęto „' + e.decision.tag + '”' : 'Odrzucono'} ·{' '}
                    {e.decision.automatic &&
                      'Automatycznie · reguła 1 · ' +
                        e.decision.automatic.correct +
                        '/' +
                        e.decision.automatic.total +
                        ' zgodnych ocen · '}
                    {date(e.decision.at)}{' '}
                    <button type="button" className={button} onClick={() => change([e.key], 'reset')}>
                      Cofnij
                    </button>
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.includes(e.key)}
                        onChange={() => choose(toggle(selected, e.key))}
                      />{' '}
                      Do zatwierdzenia
                    </label>
                    <input
                      className={field}
                      aria-label={'Tag dla ' + e.name}
                      maxLength={150}
                      value={labels[e.key] ?? e.source.text.toLowerCase()}
                      onChange={(ev) => label({ ...labels, [e.key]: ev.target.value })}
                    />
                    <button type="button" className={button} onClick={() => change([e.key], 'accept')}>
                      Zatwierdź
                    </button>
                    <button type="button" className={button} onClick={() => change([e.key], 'reject')}>
                      Odrzuć
                    </button>
                  </div>
                )}
              </div>
            ))}
            {!!selected.length && (
              <button type="button" className={primary} onClick={() => change(selected, 'accept')}>
                Zatwierdź zaznaczone ({selected.length})
              </button>
            )}
          </>
        )}
      </fieldset>
    </fieldset>
  )
}
