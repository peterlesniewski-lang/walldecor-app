import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { AssignmentError, createCard, newEmployeeSchema } from '@/lib/accounts/hr-assignment'
import { salonAccessSchema } from '@/lib/accounts/salons'
import { z } from 'zod'
import { userSelect } from '@/lib/accounts/user-select'
import { generateTemporaryPassword, normalizeUsername } from '@/lib/accounts/security'
import {
  installerEmployeeInvariantConflictMessage,
  isActiveInstallerEmployeeInvariantError,
} from '@/lib/accounts/installer-invariant'

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const users = await prisma.user.findMany({
    select: userSelect,
    orderBy: { name: 'asc' },
  })

  return NextResponse.json(users)
}

const createUserSchema = z.object({
  username: z.string().min(2),
  email: z.string().trim().email(),
  name: z.string().min(1),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE', 'INSTALLER']).default('EMPLOYEE'),
  employeeId: z.string().min(1).optional(),
  newEmployee: newEmployeeSchema.optional(),
  salonAccess: salonAccessSchema.optional(),
}).refine(data => !(data.employeeId && data.newEmployee))

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = createUserSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: 'Sprawdź dane konta i karty HR.', details: parsed.error.flatten() }, { status: 400 })
  }

  const { email, name, role, employeeId, newEmployee } = parsed.data
  const salonAccess = parsed.data.salonAccess ?? null
  if (salonAccess && ((!employeeId && !newEmployee) || !['EMPLOYEE', 'MANAGER'].includes(role))) {
    return NextResponse.json({ error: 'Dostęp do salonów wymaga karty pracownika lub kierownika.' }, { status: 400 })
  }
  const username = normalizeUsername(parsed.data.username)
  if (username.length < 2) {
    return NextResponse.json({ error: 'Login musi mieć co najmniej 2 znaki.' }, { status: 400 })
  }

  const existingUsername = await prisma.user.findUnique({ where: { username } })
  if (existingUsername) {
    return NextResponse.json({ error: 'Login już istnieje w systemie.' }, { status: 409 })
  }

  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) {
    return NextResponse.json({ error: 'Email już istnieje w systemie.' }, { status: 409 })
  }

  if (role === 'INSTALLER' && !employeeId && !newEmployee) {
    return NextResponse.json({ error: 'Konto instalatora wymaga aktywnej karty HR.' }, { status: 400 })
  }
  if (employeeId) {
    const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, active: true } })
    if (!employee?.active) {
      return NextResponse.json({ error: 'Wybierz aktywną kartę pracownika.' }, { status: 400 })
    }
    const empUser = await prisma.user.findUnique({ where: { employeeId } })
    if (empUser) {
      return NextResponse.json({ error: 'Ten pracownik ma już powiązane konto.' }, { status: 409 })
    }
  }

  const temporaryPassword = generateTemporaryPassword()
  const passwordHash = await bcrypt.hash(temporaryPassword, 12)

  try {
    const data = { salonAccess, username, email, name, role, passwordHash, mustChangePassword: true, passwordChangedAt: null, isActive: true }
    const user = newEmployee
      ? await prisma.$transaction(async tx => {
          const id = await createCard(tx, email, newEmployee)
          return tx.user.create({ data: { ...data, employeeId: id }, select: userSelect })
        })
      : await prisma.user.create({ data: { ...data, employeeId }, select: userSelect })
    return NextResponse.json({ ...user, temporaryPassword }, { status: 201 })
  } catch (error) {
    if (error instanceof AssignmentError) return NextResponse.json({ error: error.message }, { status: error.status })
    if ((error as { code?: string }).code === 'P2002') return NextResponse.json({ error: 'Login, e-mail lub karta HR są już zajęte. Odśwież listę.' }, { status: 409 })
    if (role === 'INSTALLER' && isActiveInstallerEmployeeInvariantError(error)) {
      return NextResponse.json({ error: installerEmployeeInvariantConflictMessage }, { status: 409 })
    }
    throw error
  }
}
