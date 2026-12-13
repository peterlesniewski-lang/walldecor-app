import { getServerSession } from 'next-auth'
import { NextResponse } from 'next/server'
import { authOptions } from '@/lib/auth'
import { installationViewerFromSession } from '@/lib/installations/http-access'
import { lookupTwentyContact, TwentyError } from '@/lib/installations/twenty'
import { parseTwentyLink } from '@/components/installations/twenty-reference'

function json(value: unknown, status: number) {
  return NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions)
  if (!session) return json({ error: 'Unauthorized' }, 401)
  const viewer = await installationViewerFromSession(session)
  if (!viewer.authorized || (viewer.role !== 'ADMIN' && viewer.role !== 'MANAGER')) return json({ error: 'Forbidden' }, 403)
  const body = await request.json().catch(() => null)
  const reference = typeof body?.url === 'string' ? parseTwentyLink(body.url) : null
  if (!reference) return json({ error: 'Wklej adres zlecenia lub etapu z crm.walldecor.pl.' }, 400)
  try {
    return json({ contact: await lookupTwentyContact(reference) }, 200)
  } catch (error) {
    if (error instanceof TwentyError) return json({ error: error.message }, error.status)
    return json({ error: 'Nie udało się odczytać danych z Twenty.' }, 502)
  }
}
