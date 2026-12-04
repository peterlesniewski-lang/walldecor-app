import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { notFound } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor, LoanError } from '@/lib/loans/service'
import { salons } from '@/lib/loans/model'
import { readShop, derive } from '@/lib/library/shop-model'
import { Catalog } from '@/components/library/catalog'
import { Detail, Source } from '@/components/library/detail'
import { Form, ImportPanel } from '@/components/library/forms'
import { ShopPanel } from '@/components/library/shop-panel'
import css from '@/components/library/library.module.css'

async function List({ enabled }: { enabled: string[] }) {
  const records = await prisma.libraryCollection.findMany({
    select: {
      id: true,
      name: true,
      brand: true,
      aliases: true,
      tags: true,
      searchText: true,
      archived: true,
      pul: true,
      jag: true,
      pulVerified: true,
      jagVerified: true,
      webStatus: true,
      webHint: true,
      review: true,
      editorial: true,
      shopData: true,
      copies: {
        select: {
          code: true,
          centerId: true,
          status: true,
          _count: { select: { items: { where: { returnedAtVersion: null } } } },
        },
      },
    },
  })
  const rows = records
    .map(({ copies, shopData, ...r }) => {
      const shop = readShop(shopData)
      if (shopData) derive(shop, { ...r, copies })
      const { approved, pending, mismatch, error } = shop
      return {
        ...r,
        editorial: /nie dodajemy/i.test(r.editorial) ? 'nie dodajemy' : '',
        checked: shop.checked,
        approved,
        pending,
        mismatch,
        error: !!error,
        copies: copies.map(({ _count, ...c }) => ({ ...c, busy: !!_count.items })),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }))
  return <Catalog rows={rows} enabled={enabled} />
}
async function Activation({ enabled }: { enabled: string[] }) {
  return (
    <>
      <h2>Przejście na wydawanie po kodzie</h2>
      <p>
        Do czasu przełączenia salon wydaje książki jak dotychczas. Uwzględnij w spisie także sztuki u
        klientów. Po przełączeniu każde nowe wydanie wymaga kodu. Stare potwierdzenia zachowają pierwotną
        treść.
      </p>
      {await Promise.all(
        Object.entries(salons).map(async ([center, label]) => {
          if (enabled.includes(center))
            return (
              <section key={center}>
                <h3>{label} · aktywne</h3>
                <Link href="/wyp">Przejdź do wypożyczeń</Link>
              </section>
            )
          const open = await prisma.sampleLoanItem.findMany({
            where: { loan: { centerId: center }, returnedAtVersion: null },
            select: { id: true, name: true, loanId: true },
          })
          const copies = await prisma.libraryCopy.findMany({
            where: { centerId: center, status: 'ready', collection: { archived: false, review: '' } },
            select: { id: true, code: true, collection: { select: { name: true } } },
            orderBy: { collection: { name: 'asc' } },
          })
          return (
            <section key={center}>
              <h3>{label} · wpisy ręczne</h3>
              <p>
                Potwierdzone sztuki · {copies.length} / pozycje u klientów · {open.length}
              </p>
              {copies.length > 0 && (
                <Form
                  kind="activate"
                  button={'Przełącz salon ' + label}
                  warning="Po przełączeniu nie będzie można wydawać po samej nazwie. Kontynuować?"
                >
                  <input type="hidden" name="center" value={center} />
                  {open.map((i) => (
                    <label key={i.id}>
                      Dokument #{i.loanId} · {i.name}
                      <select name={'item-' + i.id} required defaultValue="">
                        <option disabled value="">
                          Przypisz sztukę
                        </option>
                        {copies.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.collection.name} · {c.code}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <label>
                    <input type="checkbox" required name="confirm" value="yes" /> Spis i przypisania są
                    uzgodnione. Salon może wydawać po kodzie.
                  </label>
                </Form>
              )}
            </section>
          )
        }),
      )}
    </>
  )
}
async function Queue() {
  const [sources, requests] = await Promise.all([
    prisma.librarySource.findMany({ where: { reason: { not: '' } }, orderBy: { id: 'asc' }, take: 100 }),
    prisma.libraryRequest.findMany({ where: { closed: false } }),
  ])
  return (
    <section>
      <h2>Zgłoszenia · {requests.length}</h2>
      {requests.map((r) => (
        <article key={r.id}>
          {salons[r.centerId]} · {r.name}
          <Form kind="close" button="Oznacz jako obsłużone">
            <input type="hidden" name="id" value={r.id} />
          </Form>
        </article>
      ))}
      <h2>Źródła do rozstrzygnięcia</h2>
      <p>
        Wybierz istniejącą kartę lub dodaj nową. Numer karty znajdziesz nad nazwą kolekcji. Duplikaty z
        przypisaną kartą znajdziesz na liście w widoku „Uwagi do importu”.
      </p>
      {sources.map((s) => (
        <article key={s.id}>
          {s.collectionId && (
            <Link href={'/biblioteka?id=' + s.collectionId}>Porównaj na karcie {s.collectionId}</Link>
          )}
          <Source s={s} />
        </article>
      ))}
      {!sources.length && <p>Brak otwartych pozycji.</p>}
    </section>
  )
}
async function History() {
  const entries = await prisma.libraryAudit.findMany({
    orderBy: { id: 'desc' },
    take: 100,
    select: { id: true, createdAt: true, action: true, actorId: true, detail: true },
  })
  return (
    <section>
      <h2>Ostatnie 100 operacji</h2>
      {entries.map((e) => (
        <details key={e.id}>
          <summary>
            {e.createdAt.toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })} · {e.action} · {e.actorId}
          </summary>
          <pre>{e.detail.slice(0, 3000)}</pre>
        </details>
      ))}
    </section>
  )
}
export default async function Library({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; view?: string; request?: string }>
}) {
  const session = await getServerSession(authOptions)
  const access = await actor(prisma, session?.user.id).catch((e) => {
    if (e instanceof LoanError) return null
    throw e
  })
  if (!access) return <p role="alert">Dostęp wymaga przypisania do salonu lub roli administratora.</p>
  const { id, view, request } = await searchParams
  const tab = request ? 'request' : id ? 'detail' : view || 'list'
  const admin = access.role === 'ADMIN',
    center = access.centerId
  if (!admin && !['list', 'detail', 'request'].includes(tab)) notFound()
  const enabled = (await prisma.libraryCenter.findMany({ where: { enabled: true } })).map((c) => c.id)
  const tabs: Record<string, string> = {
    list: 'Kolekcje',
    request: 'Zgłoś brak',
    ...(admin
      ? {
          new: 'Dodaj kolekcję',
          queue: 'Do decyzji',
          import: 'Import',
          activate: 'Uruchom wypożyczenia',
          shop: 'IdoSell',
          history: 'Historia',
        }
      : {}),
  }
  if (tab === 'detail' && !/^[1-9]\d{0,8}$/.test(id || '')) notFound()
  return (
    <div className={css.root}>
      <header>
        <span className={css.count}>WallDecor / Salony</span>
        <h1>Biblioteka wzorników</h1>
      </header>
      <nav aria-label="Biblioteka">
        {Object.entries(tabs).map(([k, label]) => (
          <Link
            key={k}
            aria-current={tab === k ? 'page' : undefined}
            href={k === 'list' ? '/biblioteka' : '/biblioteka?view=' + k}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === 'list' && <List enabled={enabled} />}
      {tab === 'detail' && (
        <Detail
          id={Number(id)}
          admin={admin}
          manager={access.role === 'MANAGER'}
          center={center}
          enabled={enabled}
        />
      )}
      {tab === 'new' && (
        <section>
          <h2>Nowa kolekcja</h2>
          <Form kind="new" button="Utwórz kartę">
            <label>
              Pełna nazwa z marką i wydaniem
              <input name="name" required maxLength={150} />
            </label>
            <label>
              Marka
              <input name="brand" />
            </label>
          </Form>
        </section>
      )}
      {tab === 'request' && (
        <section>
          <h2>Brakuje wzornika?</h2>
          <p>Podaj nazwę i wydanie. Administrator zobaczy zgłoszenie w Bibliotece. Pomiń dane klienta.</p>
          <Form kind="request" button="Zgłoś brak">
            <label>
              Salon
              <select name="center">
                {Object.entries(salons)
                  .filter(([s]) => !center || s === center)
                  .map(([s, v]) => (
                    <option key={s} value={s}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Wzornik
              <input name="name" required maxLength={150} />
            </label>
          </Form>
        </section>
      )}
      {admin && tab === 'import' && <ImportPanel />}
      {admin && tab === 'activate' && <Activation enabled={enabled} />}
      {admin && tab === 'queue' && <Queue />}
      {admin && tab === 'shop' && <ShopPanel id={null} />}
      {admin && tab === 'history' && <History />}
    </div>
  )
}
