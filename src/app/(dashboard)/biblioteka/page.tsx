import { TermsFields } from '@/components/library/terms'
import { canApprove } from '@/lib/library/count'
import { BrandField } from '@/components/library/brand'
import { brandList } from '@/lib/library/names'
import { Scan, StockPage } from '@/components/library/stock-page'
import Link from 'next/link'
import { getServerSession } from 'next-auth'
import { notFound } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor, LoanError, manualConflicts, returnDays } from '@/lib/loans/service'
import { salons } from '@/lib/loans/model'
import { readShop, derive } from '@/lib/library/shop-model'
import { reviewKey } from '@/lib/library/shop-service'
import { Catalog } from '@/components/library/catalog'
import { Detail, Source } from '@/components/library/detail'
import { Form, ImportPanel } from '@/components/library/forms'
import { ShopPanel } from '@/components/library/shop-panel'
import css from '@/components/library/library.module.css'

async function List({
  actorId,
  editable,
  initial,
  enabled,
  review,
  center,
}: {
  actorId: string
  editable: string[]
  initial: string
  enabled: string[]
  review: boolean
  center: string | null
}) {
  const conflict = await manualConflicts(prisma)
  const days = await returnDays(prisma)
  const report = await prisma.librarySync.findUnique({ where: { id: reviewKey } })
  const reasons: Record<string, string> = JSON.parse(report?.data || '{}')
  const page = async (last: number) =>
    (
      await prisma.libraryCollection.findMany({
        where: { id: { gt: last } },
        take: 20,
        orderBy: { id: 'asc' },
        select: {
          id: true,
          name: true,
          brand: true,
          updatedAt: true,
          validUntil: true,
          costCents: true,
          cover: { select: { revision: true } },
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
              id: true,
              code: true,
              shelf: true,
              centerId: true,
              status: true,
              _count: { select: { items: { where: { returnedAtVersion: null } } } },
            },
          },
        },
      })
    ).map(({ copies, shopData, ...r }) => {
      const shop = readShop(shopData)
      if (shopData && (r.pulVerified || r.jagVerified)) derive(shop, { ...r, copies })
      const { approved, pending, mismatch, error } = shop
      return {
        ...r,
        editorial: /nie dodajemy/i.test(r.editorial) ? 'nie dodajemy' : '',
        linked: shop.nodes.length > 0,
        matchReason: shop.nodes.length ? '' : reasons[r.id] || 'Brak powiązania z menu.',
        awaitingVisibility: !!shop.awaitingVisibility,
        checked: shop.checked,
        approved,
        pending,
        mismatch,
        error: !!error,
        copies: copies.map(({ _count, ...c }) => ({
          ...c,
          busy: !!_count.items,
          due: days.get(c.id),
          manualConflict: conflict(c.centerId, r.name, c.code),
        })),
      }
    })
  const rows = await page(0)
  while (rows.length && rows.length % 20 === 0) {
    const next = await page(rows[rows.length - 1].id)
    if (!next.length) break
    rows.push(...next)
  }
  return (
    <Catalog
      actorId={actorId}
      key={initial + String(review)}
      initial={initial}
      editable={editable}
      rows={rows}
      enabled={enabled}
      review={review}
      printCenter={center}
    />
  )
}
async function Activation({ enabled }: { enabled: string[] }) {
  return (
    <>
      <h2>Przejście na wydawanie po kodzie</h2>
      <p>
        W trybie przejściowym możesz łączyć egzemplarze z kodami i wpisy po nazwie. Przypisz tylko otwarte
        pozycje bez kodu. Uwzględnij w spisie także sztuki u klientów. Po przełączeniu każde nowe wydanie
        wymaga kodu. Stare potwierdzenia zachowają pierwotną treść.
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
            where: { loan: { centerId: center }, returnedAtVersion: null, copyId: null },
            select: { id: true, name: true, loanId: true },
          })
          const copies = await prisma.libraryCopy.findMany({
            where: {
              centerId: center,
              status: 'ready',

              collection: { archived: false, review: '' },
            },
            select: {
              id: true,
              code: true,
              collection: { select: { name: true } },
              _count: { select: { items: { where: { returnedAtVersion: null } } } },
            },
            orderBy: { collection: { name: 'asc' } },
          })
          const free = copies.filter((c) => !c._count.items)
          return (
            <section key={center}>
              <h3>{label} · tryb przejściowy</h3>
              <p>
                Wolne kody do przypisania · {free.length} / u klientów bez kodu · {open.length}
              </p>
              {(!copies.length || free.length < open.length) && (
                <p>Potwierdź w spisie egzemplarze potrzebne do przełączenia salonu.</p>
              )}
              {copies.length > 0 && free.length >= open.length && (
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
                        {free.map((c) => (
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
  searchParams: Promise<{
    id?: string
    view?: string
    request?: string
    links?: string
    salon?: string
    scan?: string
    list?: string
  }>
}) {
  const session = await getServerSession(authOptions)
  const access = await actor(prisma, session?.user.id).catch((e) => {
    if (e instanceof LoanError) return null
    throw e
  })
  if (!access) return <p role="alert">Dostęp wymaga przypisania do salonu lub roli administratora.</p>
  const { id, view, request, links, salon, scan, list } = await searchParams
  const initial = typeof list === 'string' ? list : ''
  const back = '/biblioteka' + (initial ? '?list=' + encodeURIComponent(initial) : '') + '#collection-' + id
  const tab = scan ? 'scan' : request ? 'request' : id ? 'detail' : view || 'list'
  const admin = access.role === 'ADMIN',
    center = access.centerId
  if (!admin && !['list', 'detail', 'request', 'new', 'stock', 'scan'].includes(tab)) notFound()
  const enabled = (await prisma.libraryCenter.findMany({ where: { enabled: true } })).map((c) => c.id)
  const tabs: Record<string, string> = {
    list: 'Kolekcje',
    stock: 'Inwentaryzacja',
    request: 'Zgłoś brak',
    ...(admin
      ? {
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
        <div className={css.heading}>
          <h1>Biblioteka wzorników</h1>
          <Link className={css.action} href="/biblioteka?view=new">
            + Dodaj wzornik
          </Link>
        </div>
      </header>
      <nav aria-label="Biblioteka">
        {Object.entries(tabs).map(([k, label]) => (
          <Link
            key={k}
            aria-current={tab === k ? 'page' : undefined}
            href={k === 'list' ? (tab === 'detail' ? back : '/biblioteka') : '/biblioteka?view=' + k}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === 'stock' && <StockPage access={access} center={salon} />}
      {tab === 'scan' && scan && <Scan access={access} id={scan} />}
      {tab === 'list' && (
        <List
          actorId={access.staff.actorId}
          initial={initial}
          editable={Object.keys(salons).filter((s) => canApprove(access, s))}
          enabled={enabled}
          center={center}
          review={links === 'review'}
        />
      )}
      {tab === 'detail' && (
        <Link className={css.back} href={back}>
          ← Wróć do listy
        </Link>
      )}
      {tab === 'detail' && (
        <Detail
          id={Number(id)}
          admin={admin}
          manager={access.role === 'MANAGER' ? access.home : null}
          center={center}
          enabled={enabled}
        />
      )}
      {tab === 'new' && (
        <section>
          <h2>Nowy wzornik</h2>
          <p>
            Po utworzeniu karty przy swoim salonie kliknij „Dodaj egzemplarz”. Jeśli karta już istnieje,{' '}
            <Link href="/biblioteka">wyszukaj wzornik</Link> i dodaj kolejną sztukę.
          </p>
          <Form kind="new" button="Utwórz kartę">
            <BrandField
              names={brandList(
                await prisma.libraryCollection.findMany({ select: { name: true, brand: true } }),
              )}
            />
            <label>
              Wzornik i wydanie
              <input name="name" required maxLength={150} />
            </label>
            <TermsFields />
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
