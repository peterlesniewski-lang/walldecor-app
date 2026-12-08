import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { AssignmentError, createCard, newEmployeeSchema } from '@/lib/accounts/hr-assignment'
import { salonAccessSchema } from '@/lib/accounts/salons'
import { z } from 'zod'
import { userSelect } from '@/lib/accounts/user-select'
import { normalizeUsername } from '@/lib/accounts/security'
import {
  installerEmployeeInvariantConflictMessage,
  isActiveInstallerEmployeeInvariantError,
} from '@/lib/accounts/installer-invariant'

const assignmentFields = {
  previousEmployeeId: z.string().nullable(),
  previousSalonAccess: salonAccessSchema.optional(),
  salonAccess: salonAccessSchema.optional(),
}
const assignmentSchema = z.union([
  z.object({ employeeId: z.string().trim().min(1).nullable(), ...assignmentFields }).strict(),
  z.object({ newEmployee: newEmployeeSchema, ...assignmentFields, expectedEmail: z.string().email() }).strict(),
])

async function assignEmployee(id: string, input: unknown) {
  const parsed = assignmentSchema.safeParse(input)
  if (!parsed.success) return NextResponse.json({ error: 'Sprawdź dane karty HR i przypisanie.' }, { status: 400 })
  const change = parsed.data
  const { previousEmployeeId } = change
  try {
    return await prisma.$transaction(async tx => {
      const account = await tx.user.findUnique({ where: { id }, select: { email: true, role: true } })
      if (!account) throw new AssignmentError('Nie znaleziono konta.', 404)
      let employeeId: string | null
      if ('newEmployee' in change) {
        if (account.email !== change.expectedEmail) throw new AssignmentError('Adres konta zmienił się. Odśwież listę.')
        employeeId = await createCard(tx, account.email, change.newEmployee)
      } else {
        employeeId = change.employeeId
        if (employeeId) {
          const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { active: true } })
          if (!employee?.active) throw new AssignmentError('Wybierz aktywną kartę pracownika.', 400)
        } else if (account.role === 'INSTALLER') {
          throw new AssignmentError('Instalator wymaga karty HR.', 400)
        }
      }
      const salonAccess = change.salonAccess ?? null
      if (salonAccess && (!employeeId || !['EMPLOYEE', 'MANAGER'].includes(account.role))) {
        throw new AssignmentError('Dostęp do salonów wymaga karty pracownika lub kierownika.', 400)
      }
      const updated = await tx.user.update({
        where: { id, AND: { employeeId: previousEmployeeId, salonAccess: change.previousSalonAccess ?? null } },
        data: { employeeId, salonAccess },
        select: userSelect,
      })
      return NextResponse.json(updated)
    })
  } catch (error) {
    if (error instanceof AssignmentError) return NextResponse.json({ error: error.message }, { status: error.status })
    const code = (error as { code?: string }).code
    if (code === 'P2002') return NextResponse.json({ error: 'Ten pracownik ma już powiązane konto.' }, { status: 409 })
    if (code === 'P2025') return NextResponse.json({ error: 'Przypisanie zmieniło się. Odśwież listę użytkowników.' }, { status: 409 })
    throw error
  }
}

const patchUserSchema = z.object({
  username: z.string().min(2).optional(),
  email: z.string().email().optional(),
  isActive: z.boolean().optional(),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE', 'INSTALLER']).optional(),
  name: z.string().min(1).optional(),
})

const aiHistoryConflictMessage = 'Konto ma historię zadań AI. Zablokuj konto zamiast je usuwać.'
async function hasAiHistory(ownerUserId: string) {
  return Boolean(await prisma.aiJob.findFirst({ where: { ownerUserId }, select: { id: true } }))
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const input = await req.json()
  if (input && typeof input === 'object' && ('employeeId' in input || 'newEmployee' in input || 'previousEmployeeId' in input || 'salonAccess' in input)) {
    return assignEmployee((await params).id, input)
  }
  const parsed = patchUserSchema.safeParse(input)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input', details: parsed.error.flatten() }, { status: 400 })
  }

  const { id } = await params
  const existing = await prisma.user.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  // Prevent an admin from locking themselves out via self-edit
  const isSelf = session.user.id === id
  if (isSelf && parsed.data.isActive === false) {
    return NextResponse.json({ error: 'Nie możesz zablokować własnego konta.' }, { status: 400 })
  }
  if (isSelf && parsed.data.role && parsed.data.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Nie możesz odebrać sobie roli administratora.' }, { status: 400 })
  }

  const effectiveRole = parsed.data.role ?? existing.role
  const effectiveActive = parsed.data.isActive ?? existing.isActive
  if (effectiveRole === 'INSTALLER' && effectiveActive) {
    if (!existing.employeeId) {
      return NextResponse.json({ error: 'Aby nadać rolę Instalator, konto musi być powiązane z aktywnym pracownikiem.' }, { status: 400 })
    }
    const installerEmployee = await prisma.employee.findUnique({ where: { id: existing.employeeId }, select: { id: true, active: true } })
    if (!installerEmployee?.active) {
      return NextResponse.json({ error: 'Rola Instalator wymaga aktywnego powiązanego pracownika.' }, { status: 400 })
    }
  }

  const data = { ...parsed.data }
  if (data.username) {
    data.username = normalizeUsername(data.username)
    if (data.username.length < 2) {
      return NextResponse.json({ error: 'Login musi mieć co najmniej 2 znaki.' }, { status: 400 })
    }
    const usernameOwner = await prisma.user.findUnique({ where: { username: data.username } })
    if (usernameOwner && usernameOwner.id !== id) {
      return NextResponse.json({ error: 'Login już istnieje w systemie.' }, { status: 409 })
    }
  }

  if (data.email) {
    const emailOwner = await prisma.user.findUnique({ where: { email: data.email } })
    if (emailOwner && emailOwner.id !== id) {
      return NextResponse.json({ error: 'Email już istnieje w systemie.' }, { status: 409 })
    }
  }

  try {
    const updated = await prisma.user.update({
      where: { id },
      data: data.role === 'ADMIN' || data.role === 'INSTALLER' ? { ...data, salonAccess: null } : data,
      select: userSelect,
    })
    return NextResponse.json(updated)
  } catch (error) {
    if (effectiveRole === 'INSTALLER' && effectiveActive && isActiveInstallerEmployeeInvariantError(error)) {
      return NextResponse.json({ error: installerEmployeeInvariantConflictMessage }, { status: 409 })
    }
    throw error
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (session.user.role !== 'ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { id } = await params

  // Prevent self-deletion
  if (session.user.id === id) {
    return NextResponse.json({ error: 'Nie możesz usunąć własnego konta.' }, { status: 400 })
  }

  const existing = await prisma.user.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: 'User not found' }, { status: 404 })

  if (existing.employeeId) {
    return NextResponse.json({ error: 'Nie można usunąć konta powiązanego z pracownikiem.' }, { status: 400 })
  }

  if (await hasAiHistory(id)) {
    return NextResponse.json({ error: aiHistoryConflictMessage }, { status: 409 })
  }

  try {
    await prisma.user.delete({ where: { id } })
  } catch (error) {
    // The precheck is advisory: a concurrent enqueue can commit before DELETE.
    // RESTRICT is the final fence; preserve both records and return a conflict.
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2003') {
      const message = await hasAiHistory(id) ? aiHistoryConflictMessage
        : 'Konto ma powiązane dane. Zablokuj konto zamiast je usuwać.'
      return NextResponse.json({ error: message }, { status: 409 })
    }
    throw error
  }
  return NextResponse.json({ success: true })
}
