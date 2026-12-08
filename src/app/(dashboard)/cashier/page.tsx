import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { resolveCashierActor } from '@/lib/cashier/access'
import { CashierError } from '@/lib/cashier/errors'
import { CashierView } from '@/components/cashier/cashier-view'
import { SalonPicker } from '@/components/shared/salon-picker'

export default async function CashierPage({ searchParams }: { searchParams: Promise<{ salon?: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  let actor
  try {
    actor = await resolveCashierActor(prisma, session.user.id)
  } catch (error) {
    if (!(error instanceof CashierError)) throw error
    return (
      <section>
        <h1 className="text-2xl font-bold">Kasa salonu</h1>
        <p role="alert" className="mt-4">
          {error.message}
        </p>
      </section>
    )
  }
  const { salon } = await searchParams
  if (actor.role === 'ADMIN' || actor.bothSalons) {
    if (salon !== 'PUL' && salon !== 'JAG') return <SalonPicker module="cashier" />
    return <CashierView key={salon} initialCenter={salon} />
  }
  if (salon && salon !== actor.costCenterId) {
    return (
      <p role="alert">
        Brak dostępu do wybranego salonu.{' '}
        <a className="underline" href="/cashier">
          Otwórz swoją kasę
        </a>
      </p>
    )
  }
  return <CashierView />
}
