import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { LoanError, register } from '@/lib/loans/service'
import { LoanRegister } from '@/components/loans/register'

export default async function LoansPage({ searchParams }: { searchParams: Promise<{ copy?: string }> }) {
  const { copy } = await searchParams
  const session = await getServerSession(authOptions)
  try {
    return (
      <LoanRegister
        key={copy ?? ''}
        requested={copy === undefined ? undefined : Number(copy)}
        {...await register(prisma, session?.user.id)}
      />
    )
  } catch (error) {
    if (error instanceof LoanError) return <p role="alert">{error.message}</p>
    throw error
  }
}
