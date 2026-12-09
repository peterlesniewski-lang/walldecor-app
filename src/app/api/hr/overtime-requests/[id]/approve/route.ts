import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { OVERTIME_RESOLUTION } from '@/lib/hr/constants'
import { canViewEmployeeRecord } from '@/lib/hr/access'
import { tracksOvertime } from '@/lib/hr/overtime-eligibility'

const approveSchema = z.object({
  resolution: z.enum(OVERTIME_RESOLUTION),
})

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const role = session.user.role
  if (role !== 'ADMIN' && role !== 'MANAGER') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params

  const existing = await prisma.overtimeRequest.findUnique({
    where: { id },
    include: { employee: { select: { id: true, divisionId: true, active: true, employmentType: true } } },
  })
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (role === 'MANAGER') {
    const viewerEmployee = session.user.employeeId
      ? await prisma.employee.findUnique({
          where: { id: session.user.employeeId },
          select: { id: true, divisionId: true, active: true },
        })
      : null
    if (!canViewEmployeeRecord(session, existing.employee, viewerEmployee)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
  }
  // A request filed before the person moved to a contract of mandate can only be rejected.
  if (!tracksOvertime(existing.employee)) {
    return NextResponse.json({ error: 'Osoba na umowie zlecenie nie ma nadgodzin.' }, { status: 409 })
  }
  if (existing.status !== 'pending') {
    return NextResponse.json({ error: 'Only pending requests can be approved' }, { status: 409 })
  }

  const parsed = approveSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 })
  }

  const request = await prisma.overtimeRequest.update({
    where: { id },
    data: {
      status: 'approved',
      resolution: parsed.data.resolution,
      approvedById: session.user.id,
      approvedAt: new Date(),
    },
    include: {
      employee: {
        select: { id: true, firstName: true, lastName: true, position: true },
      },
    },
  })

  return NextResponse.json(request)
}
