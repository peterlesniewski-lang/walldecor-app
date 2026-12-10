import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { tracksOvertime } from '@/lib/hr/overtime-eligibility'
import { canEnterOwnHours } from '@/lib/hr/own-hours'
import { HrMobileNavigation, HrSidebar } from '@/components/hr/hr-sidebar'

type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE'

export default async function HrLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')

  const role = session.user.role as Role

  // The "Nadgodziny" link follows the viewer's own card: no overtime for them, no link.
  // Accounts without a card (or with an empty employment type) keep it.
  const viewerEmployee = session.user.employeeId
    ? await prisma.employee.findUnique({
        where: { id: session.user.employeeId },
        select: { employmentType: true },
      })
    : null
  const showOvertime = tracksOvertime(viewerEmployee)
  // "Moje godziny": an employee on a contract of mandate types their hours, so the clock link goes away.
  const ownHours = role === 'EMPLOYEE' && canEnterOwnHours(viewerEmployee)

  return (
    // -m-6 lg:-m-8 cancels the parent <main>'s padding so sidebar stretches edge-to-edge
    <div className="flex -m-6 lg:-m-8 min-h-full">
      <HrSidebar userRole={role} showOvertime={showOvertime} ownHours={ownHours} />
      {/* Re-add padding inside the content area */}
      <div className="flex-1 min-w-0 overflow-y-auto p-6 lg:p-8">
        <div className="mb-4 xl:hidden">
          <HrMobileNavigation userRole={role} showOvertime={showOvertime} ownHours={ownHours} />
        </div>
        {children}
      </div>
    </div>
  )
}
