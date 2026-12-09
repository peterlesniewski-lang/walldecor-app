import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { tracksOvertime } from '@/lib/hr/overtime-eligibility'
import { OvertimeRequestsView } from '@/components/hr/time-tracking/overtime-requests-view'

export default async function OvertimePage() {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')

  // The request form always files for the viewer's own card, so their own contract decides.
  const viewerEmployee = session.user.employeeId
    ? await prisma.employee.findUnique({
        where: { id: session.user.employeeId },
        select: { employmentType: true },
      })
    : null

  return <OvertimeRequestsView canRequestOvertime={tracksOvertime(viewerEmployee)} />
}
