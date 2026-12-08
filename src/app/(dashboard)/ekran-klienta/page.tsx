import type { Metadata } from 'next'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { StaffDisplay } from '@/components/display/staff'

export const metadata: Metadata = {
  title: 'Ekran klienta · WallDecor',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function StaffDisplayPage({
  searchParams,
}: {
  searchParams: Promise<{ salon?: string; loan?: string; version?: string; action?: string }>
}) {
  const [{ salon, loan, version, action }, session] = await Promise.all([
    searchParams,
    getServerSession(authOptions),
  ])
  const center = salon === 'PUL' || salon === 'JAG' ? salon : undefined
  const loanId = typeof loan === 'string' && /^\d+$/.test(loan) ? Number(loan) : 0
  const loanVersion = typeof version === 'string' && /^\d+$/.test(version) ? Number(version) : 0
  const initialLoan =
    Number.isSafeInteger(loanId) && loanId > 0 && Number.isSafeInteger(loanVersion)
      ? { id: loanId, version: loanVersion }
      : undefined
  return (
    <StaffDisplay
      key={[center, initialLoan?.id, initialLoan?.version, action].join(':')}
      preferenceId={session?.user.id ?? 'staff'}
      initialCenter={center}
      initialLoan={initialLoan}
      initialMode={action === 'sign' ? 'sign' : 'show'}
    />
  )
}
