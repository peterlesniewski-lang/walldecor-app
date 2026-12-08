import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor, LoanError, register } from '@/lib/loans/service'
import { LoanRegister } from '@/components/loans/register'
import { enabledCenters, loanSignatures } from '@/lib/display/core'
import { SalonPicker } from '@/components/shared/salon-picker'

export default async function LoansPage({
  searchParams,
}: {
  searchParams: Promise<{ copy?: string; salon?: string }>
}) {
  const { copy, salon } = await searchParams
  const session = await getServerSession(authOptions)
  try {
    const access = await actor(prisma, session?.user.id)
    const switchable = !access.centerId
    const combined = access.role === 'ADMIN' && salon === 'ALL'
    const requested = copy === undefined ? undefined : Number(copy)
    if (switchable && !combined && salon !== 'PUL' && salon !== 'JAG') {
      return <SalonPicker module="wyp" copy={requested} combined={access.role === 'ADMIN'} />
    }
    if (access.centerId && salon && access.centerId !== salon) {
      return (
        <p role="alert">
          Brak dostępu do wybranego salonu.{' '}
          <a className="underline" href="/wyp">
            Otwórz swój rejestr
          </a>
        </p>
      )
    }
    const selected = access.centerId ?? (combined ? undefined : salon)
    const userId = access.staff.actorId
    const data = await register(prisma, userId, selected)
    const [displayCenters, signatures] = await Promise.all([
      enabledCenters(prisma, userId),
      loanSignatures(prisma, userId, data.loans),
    ])
    return (
      <LoanRegister
        key={(data.centerId ?? 'ALL') + ':' + (copy ?? '')}
        requested={requested}
        switchable={switchable}
        displayCenters={displayCenters}
        signatures={signatures}
        {...data}
      />
    )
  } catch (error) {
    if (error instanceof LoanError) return <p role="alert">{error.message}</p>
    throw error
  }
}
