import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account, User } from 'next-auth'
import { authOptions } from '@/lib/auth'

const db = vi.hoisted(() => ({ findUnique: vi.fn(), updateMany: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { user: db } }))

const account = { provider: 'google', providerAccountId: 'google-123', type: 'oauth' } satisfies Account
const profile = { sub: 'google-123', hd: 'walldecor.pl', email: 'test@walldecor.pl', email_verified: true }
const oauthUser: User = { id: 'google-123', role: 'EMPLOYEE' }
const employeeAccount = {
  id: 'app-user', username: 'test', email: profile.email, name: 'Test',
  role: 'MANAGER', employeeId: 'employee', employee: { active: true },
  isActive: true, mustChangePassword: false, googleSubject: null,
}

describe('logowanie przez Google Cloud Identity', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    db.findUnique.mockResolvedValue(employeeAccount)
    db.updateMany.mockResolvedValue({ count: 1 })
  })

  it('wiąże zarządzane konto Google z istniejącym pracownikiem i używa jego roli w sesji', async () => {
    expect(await authOptions.callbacks?.signIn?.({ user: oauthUser, account, profile })).toBe(true)
    expect(db.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { googleSubject: account.providerAccountId },
    }))
    db.findUnique.mockResolvedValue({ ...employeeAccount, googleSubject: account.providerAccountId })
    const token = await authOptions.callbacks?.jwt?.({
      token: { id: oauthUser.id, role: 'EMPLOYEE' }, user: oauthUser, account, profile,
    })
    expect(token).toMatchObject({ id: 'app-user', role: 'MANAGER', employeeId: 'employee' })
  })

  it.each([
    { hd: undefined }, { hd: 'external.example' }, { email_verified: false }, { sub: 'other' },
  ])('odrzuca niewłaściwą tożsamość Google (%j)', async (changes) => {
    expect(await authOptions.callbacks?.signIn?.({ user: oauthUser, account, profile: { ...profile, ...changes } })).toBe(false)
    expect(db.findUnique).not.toHaveBeenCalled()
  })

  it.each([
    null, { isActive: false }, { employee: { active: false } }, { employee: null },
    { googleSubject: 'previous-google-account' },
  ])('odrzuca brak dostępu lub podmienione konto (%j)', async (changes) => {
    db.findUnique.mockResolvedValue(changes && { ...employeeAccount, ...changes })
    expect(await authOptions.callbacks?.signIn?.({ user: oauthUser, account, profile })).toBe(false)
    expect(db.updateMany).not.toHaveBeenCalled()
  })

  it('pozwala użyć Google podczas resetu hasła awaryjnego', async () => {
    db.findUnique.mockResolvedValue({
      ...employeeAccount, googleSubject: account.providerAccountId, mustChangePassword: true,
    })
    const token = await authOptions.callbacks?.jwt?.({
      token: { id: oauthUser.id, role: 'EMPLOYEE' }, user: oauthUser, account, profile,
    })
    expect(token?.mustChangePassword).toBe(false)
  })

  it('odrzuca odświeżenie sesji Google po dezaktywacji pracownika', async () => {
    db.findUnique.mockResolvedValue({
      ...employeeAccount, googleSubject: account.providerAccountId, employee: { active: false },
    })
    await expect(authOptions.callbacks?.jwt?.({
      token: { id: 'app-user', role: 'MANAGER', googleSubject: account.providerAccountId },
    } as Parameters<NonNullable<NonNullable<typeof authOptions.callbacks>['jwt']>>[0])).rejects.toThrow()
  })
})
