import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { installationViewerFromSession } from '@/lib/installations/http-access'
import { changeVisitIssue, VisitIssueError } from '@/lib/installations/installer-visit-issues'

type Params = { params: Promise<{ id: string; visitId: string }> }

async function change(request: NextRequest, { params }: Params, action: 'REPORT' | 'RESOLVE') {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Zaloguj się ponownie.' }, { status: 401 })
  const viewer = await installationViewerFromSession(session)
  const { id, visitId } = await params
  const body: unknown = await request.json().catch(() => null)
  try {
    const event = await changeVisitIssue(prisma, {
      orderId: id,
      visitId,
      viewer,
      userId: session.user.id,
      action,
      body,
    })
    return NextResponse.json(event, { status: action === 'REPORT' ? 201 : 200 })
  } catch (error) {
    if (error instanceof VisitIssueError)
      return NextResponse.json({ error: error.message }, { status: error.status })
    throw error
  }
}
export function POST(request: NextRequest, context: Params) {
  return change(request, context, 'REPORT')
}
export function PATCH(request: NextRequest, context: Params) {
  return change(request, context, 'RESOLVE')
}
