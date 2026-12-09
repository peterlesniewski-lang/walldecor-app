import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@/generated/prisma'
import { findUserIdOfEmployee, ownEmployeeWhere } from '@/lib/hr/account-link'

function dbWithAccount(account: { id: string } | null) {
  const findUnique = vi.fn().mockResolvedValue(account)
  return { db: { user: { findUnique } } as unknown as PrismaClient, findUnique }
}

describe('ownEmployeeWhere', () => {
  it('should find the card through the employee id stored on the account', () => {
    expect(ownEmployeeWhere({ id: 'user-1', employeeId: 'employee-1' })).toEqual({ id: 'employee-1' })
  })

  it('should fall back to the legacy link when the account has no employee id', () => {
    expect(ownEmployeeWhere({ id: 'user-1', employeeId: null })).toEqual({ userId: 'user-1' })
  })

  it('should fall back to the legacy link when the employee id is missing from the session', () => {
    expect(ownEmployeeWhere({ id: 'user-1' })).toEqual({ userId: 'user-1' })
  })
})

describe('findUserIdOfEmployee', () => {
  it('should return the account linked to the card through User.employeeId', async () => {
    const { db } = dbWithAccount({ id: 'user-7' })

    expect(await findUserIdOfEmployee(db, { id: 'employee-1', userId: null })).toBe('user-7')
  })

  it('should look the account up by the employee id', async () => {
    const { db, findUnique } = dbWithAccount({ id: 'user-7' })

    await findUserIdOfEmployee(db, { id: 'employee-1' })

    expect(findUnique).toHaveBeenCalledWith({ where: { employeeId: 'employee-1' }, select: { id: true } })
  })

  it('should prefer the account linked through User.employeeId over the legacy link', async () => {
    const { db } = dbWithAccount({ id: 'user-7' })

    expect(await findUserIdOfEmployee(db, { id: 'employee-1', userId: 'legacy-user' })).toBe('user-7')
  })

  it('should fall back to the legacy link when no account points at the card', async () => {
    const { db } = dbWithAccount(null)

    expect(await findUserIdOfEmployee(db, { id: 'employee-1', userId: 'legacy-user' })).toBe('legacy-user')
  })

  it('should return null for a card without any account', async () => {
    const { db } = dbWithAccount(null)

    expect(await findUserIdOfEmployee(db, { id: 'employee-1', userId: null })).toBeNull()
  })
})
