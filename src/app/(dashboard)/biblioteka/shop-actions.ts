'use server'
import { after } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor } from '@/lib/loans/service'
import { claim, matchCollections, decide, getShop, safeError, sync } from '@/lib/library/shop-service'
import { ShopError } from '@/lib/library/shop-api'

const id = z.number().int().positive()
const base = { id, revision: z.iso.datetime() }
const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('read'), id: id.nullable() }),
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('match') }),
  z.object({
    kind: z.literal('refresh'),
    ...base,
    mapping: z.object({
      nodes: z.array(id).max(100),
      exclude: z.array(id).max(5000),
      expected: z.array(z.string().trim().min(1).max(150)).max(5000),
    }),
  }),
  z.object({
    kind: z.literal('tags'),
    ...base,
    changes: z
      .array(
        z.object({
          key: z.string().max(1000),
          state: z.enum(['accept', 'reject', 'reset']),
          tag: z.string().trim().max(150),
        }),
      )
      .min(1)
      .max(5000),
  }),
])
export async function shopAction(input: unknown) {
  try {
    const session = await getServerSession(authOptions)
    const user = await actor(prisma, session?.user.id)
    if (user.role !== 'ADMIN') throw new ShopError('Tylko administrator może zarządzać sklepem.')
    const parsed = command.safeParse(input)
    if (!parsed.success) throw new ShopError('Sprawdź dane formularza.')
    const c = parsed.data,
      by = user.staff.actorId
    if (c.kind === 'match') {
      const token = await claim(prisma, false, false)
      if (token) after(() => matchCollections(prisma, token, by))
      return { value: await getShop(prisma, null) }
    }
    if (c.kind === 'all' || c.kind === 'refresh') {
      const token = await claim(prisma, false, c.kind === 'all')
      if (token) after(() => sync(prisma, token, by, c.kind === 'refresh' ? c : undefined))
    }
    if (c.kind === 'tags') await decide(prisma, c.id, c.revision, by, c.changes)
    return { value: await getShop(prisma, c.kind === 'all' ? null : c.id) }
  } catch (e) {
    return { error: safeError(e) }
  }
}
