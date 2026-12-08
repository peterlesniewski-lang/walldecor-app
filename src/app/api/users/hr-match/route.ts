import { getServerSession } from 'next-auth'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { matchingCards } from '@/lib/accounts/hr-assignment'

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  if (session?.user.role !== 'ADMIN') return NextResponse.json({}, { status: session ? 403 : 401 })
  const input = z.object({ email: z.string().trim().email() }).safeParse(await request.json())
  if (!input.success) return NextResponse.json({}, { status: 400 })
  return NextResponse.json(await matchingCards(prisma, input.data.email))
}
