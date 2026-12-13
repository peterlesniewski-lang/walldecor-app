import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { InstallationClientLinkNotFoundError, publicClientLinkNotFound, requestInstallationContact } from '@/lib/installations/client-link'

export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  try {
    const result = await requestInstallationContact(prisma, token)
    return NextResponse.json(result.requested ? result : { error: 'Salon już obsłużył prośbę. Skontaktuj się bezpośrednio z opiekunem.' }, {
      status: result.requested ? 200 : 409, headers: { 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    if (error instanceof InstallationClientLinkNotFoundError) return publicClientLinkNotFound()
    throw error
  }
}
