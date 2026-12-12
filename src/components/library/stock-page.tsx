import { brandList } from '@/lib/library/names'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { Where } from './where'
import { type actor, manualConflicts, returnDays } from '@/lib/loans/service'
import { salons } from '@/lib/loans/model'
import { inventory, canApprove } from '@/lib/library/count'
import { CoverPreview } from './cover'
import { Stock } from './stock'
import css from './library.module.css'

type Access = Awaited<ReturnType<typeof actor>>
export async function StockPage({ access, center }: { access: Access; center?: string }) {
  const s = center || access.centerId
  if (!s)
    return (
      <section>
        <h2>W którym salonie liczysz wzorniki?</h2>
        <div className={css.tools}>
          {Object.entries(salons).map(([id, name]) => (
            <Link className={css.action} key={id} href={'/biblioteka?view=stock&salon=' + id}>
              {name}
            </Link>
          ))}
        </div>
      </section>
    )
  if (!['PUL', 'JAG'].includes(s) || (access.centerId && access.centerId !== s)) notFound()
  const rows = await inventory(prisma, s)
  const legacy = await prisma.sampleLoanItem.findMany({
    where: { loan: { centerId: s }, returnedAtVersion: null, copyId: null },
    select: { name: true, loanId: true },
  })
  return (
    <Stock
      key={s}
      brands={brandList(await prisma.libraryCollection.findMany({ select: { name: true, brand: true } }))}
      center={s}
      both={!access.centerId}
      rows={rows}
      legacy={legacy}
      approve={canApprove(access, s)}
    />
  )
}

export async function Scan({ access, id }: { access: Access; id: string }) {
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) notFound()
  const c = await prisma.libraryCopy.findUnique({
    where: { id: Number(id) },
    include: {
      collection: {
        select: { id: true, name: true, cover: { select: { revision: true } }, archived: true, review: true },
      },
      _count: { select: { items: { where: { returnedAtVersion: null } } } },
    },
  })
  if (!c || (access.centerId && access.centerId !== c.centerId))
    return <section>Egzemplarz jest poza Twoim salonem lub nie istnieje.</section>
  const conflict = await manualConflicts(prisma)
  const due = c._count.items ? (await returnDays(prisma, c.collectionId)).get(c.id) : undefined
  const reason = c._count.items
    ? 'Wypożyczony'
    : c.collection.archived
      ? 'Kolekcja archiwalna'
      : c.collection.review
        ? 'Karta wymaga sprawdzenia'
        : c.status === 'repair'
          ? 'W naprawie'
          : c.status === 'retired'
            ? 'Wycofany'
            : c.status !== 'ready'
              ? 'Do potwierdzenia'
              : conflict(c.centerId, c.collection.name, c.code)
                ? 'Sprawdź otwarte wydanie bez kodu o tej nazwie.'
                : ''
  return (
    <section>
      <code>
        {salons[c.centerId]} · {c.code}
      </code>
      <h2>{c.collection.name}</h2>
      <Where shelf={c.shelf} due={due} />
      <CoverPreview cover={c.collection.cover} name={c.collection.name} large />
      {reason ? (
        <p>{reason}</p>
      ) : (
        <Link className={css.action} href={'/wyp?salon=' + c.centerId + '&copy=' + c.id}>
          Wypożycz ten egzemplarz
        </Link>
      )}
      <p>
        <Link href={'/biblioteka?id=' + c.collectionId}>Karta wzornika</Link>
      </p>
    </section>
  )
}
