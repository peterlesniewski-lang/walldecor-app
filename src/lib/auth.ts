import type { NextAuthOptions, Profile } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { LoginSchema } from '@/lib/validations/auth'
import { normalizeEmailLocalPart } from '@/lib/accounts/policy'

const workspaceDomain = 'walldecor.pl'
const googleProviders = process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  ? [GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorization: { params: { scope: 'openid email profile', hd: workspaceDomain } },
    })]
  : []

async function findGoogleEmployee(profile: Profile | undefined, subject: string) {
  const identity = profile as (Profile & { hd?: string; email_verified?: boolean }) | undefined
  if (!subject || identity?.sub !== subject || identity.hd !== workspaceDomain ||
      identity.email_verified !== true || !identity.email) return null

  const email = identity.email.toLowerCase()
  if (!email.endsWith(`@${workspaceDomain}`)) return null

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true, username: true, email: true, name: true, role: true, employeeId: true,
      mustChangePassword: true, isActive: true, googleSubject: true,
      employee: { select: { active: true } },
    },
  })
  if (!user?.isActive || !user.employeeId || !user.employee?.active ||
      (user.googleSubject !== null && user.googleSubject !== subject)) return null
  return user
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: 'jwt',
    maxAge: 8 * 60 * 60, // 8 hours — one work day
  },
  pages: {
    signIn: '/login',
  },
  providers: [
    ...googleProviders,
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        username: { label: 'Login', type: 'text' },
        password: { label: 'Hasło', type: 'password' },
      },
      async authorize(credentials) {
        const result = LoginSchema.safeParse(credentials)
        if (!result.success) return null

        let user = await prisma.user.findUnique({
          where: { username: result.data.username },
        })

        if (!user) {
          const legacyUsers = await prisma.user.findMany({
            where: { username: null },
          })
          user = legacyUsers.find(
            (legacyUser) => normalizeEmailLocalPart(legacyUser.email) === result.data.username
          ) ?? null
        }

        if (!user) return null

        if (!user.isActive) {
          throw new Error('Konto zostało zablokowane. Skontaktuj się z administratorem.')
        }

        const passwordMatch = await bcrypt.compare(
          result.data.password,
          user.passwordHash
        )

        if (!passwordMatch) return null

        if (user.role === 'INSTALLER') {
          const installerEmployee = user.employeeId
            ? await prisma.employee.findUnique({
                where: { id: user.employeeId },
                select: { id: true, active: true },
              })
            : null
          if (!installerEmployee?.active) {
            throw new Error('Konto instalatora nie jest poprawnie powiązane z aktywnym pracownikiem. Skontaktuj się z administratorem.')
          }
        }

        if (!user.username) {
          user = await prisma.user.update({
            where: { id: user.id },
            data: { username: result.data.username },
          })
        }

        return {
          id: user.id,
          username: user.username,
          email: user.email,
          name: user.name,
          role: user.role as 'ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'INSTALLER',
          employeeId: user.employeeId,
          mustChangePassword: user.mustChangePassword,
        }
      },
    }),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== 'google') return true

      const subject = account.providerAccountId
      const user = await findGoogleEmployee(profile, subject)
      if (!user) return false
      if (user.googleSubject === subject) return true

      const result = await prisma.user.updateMany({
        where: {
          id: user.id, email: user.email, isActive: true, googleSubject: null,
          employeeId: user.employeeId, employee: { is: { active: true } },
        },
        data: { googleSubject: subject },
      })
      if (result.count === 1) return true
      return (await findGoogleEmployee(profile, subject))?.googleSubject === subject
    },
    async jwt({ token, user, trigger, account, profile }) {
      if (account?.provider === 'google') {
        const appUser = await findGoogleEmployee(profile, account.providerAccountId)
        if (!appUser || appUser.googleSubject !== account.providerAccountId) {
          throw new Error('Google account has no active employee access')
        }
        user = { ...appUser, role: appUser.role as typeof user.role }
        token.sub = appUser.id
        token.name = appUser.name
        token.email = appUser.email
        token.googleSubject = account.providerAccountId
        delete token.picture
      }
      if (user) {
        token.id = user.id
        token.username = user.username
        token.role = user.role
        token.employeeId = user.employeeId
        token.mustChangePassword = token.googleSubject ? false : user.mustChangePassword
      }

      if (token.id && (!user || trigger === 'update')) {
        const currentUser = await prisma.user.findUnique({
          where: { id: String(token.id) },
          select: {
            username: true,
            role: true,
            employeeId: true,
            mustChangePassword: true,
            isActive: true,
            ...(token.googleSubject ? {
              googleSubject: true,
              employee: { select: { active: true } },
            } : {}),
          },
        })

        if (token.googleSubject && (
          !currentUser?.isActive || !currentUser.employee?.active ||
          currentUser.googleSubject !== token.googleSubject || currentUser.employeeId !== token.employeeId
        )) throw new Error('Google employee session is no longer active')

        if (currentUser) {
          token.username = currentUser.username
          token.role = currentUser.role as 'ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'INSTALLER'
          token.employeeId = currentUser.employeeId
          token.mustChangePassword = !currentUser.isActive ||
            (!token.googleSubject && currentUser.mustChangePassword)
        }
      }
      return token
    },
    async session({ session, token }) {
      session.user.id = token.id
      session.user.username = token.username
      session.user.role = token.role
      session.user.employeeId = token.employeeId
      session.user.mustChangePassword = token.mustChangePassword
      return session
    },
  },
}
