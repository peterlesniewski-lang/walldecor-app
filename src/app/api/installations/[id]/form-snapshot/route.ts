import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { standardWallpaperTemplate, createInstallationOrderFormSnapshot, replaceUnusedInstallationOrderFormSnapshot, InstallationCatalogValidationError } from '@/lib/installations/catalog-service'
import { editableInstallationOrder } from '@/lib/installations/room-route-access'

type Params = { params: Promise<{ id: string }> }

const formSnapshotRequestSchema = z.object({
  templateId: z.string().trim().min(1),
}).strict()

async function resolveTemplate(templateId: string, actor: string) {
  return templateId === 'wd:tapetowanie' ? standardWallpaperTemplate(prisma, actor) : templateId
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const access = await editableInstallationOrder(session, id)
  if ('response' in access) return access.response
  try {
    const parsed = formSnapshotRequestSchema.extend({ expectedSnapshotId: z.string().trim().min(1) }).safeParse(await req.json())
    if (!parsed.success) return NextResponse.json({ error: 'Wskaż formularz i aktualny wybór zlecenia.' }, { status: 400 })
    return NextResponse.json(await replaceUnusedInstallationOrderFormSnapshot(prisma, { orderId: id, ...parsed.data, templateId: await resolveTemplate(parsed.data.templateId, session.user.id) }, session.user.id))
  } catch (error) {
    if (error instanceof InstallationCatalogValidationError) return NextResponse.json({ error: error.message, fieldErrors: error.fieldErrors }, { status: error.status })
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'Nieprawidłowy format danych.' }, { status: 400 })
    throw error
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  const access = await editableInstallationOrder(session, id)
  if ('response' in access) return access.response
  try {
    const parsed = formSnapshotRequestSchema.safeParse(await req.json())
    if (!parsed.success) return NextResponse.json({ error: 'Wskaż poprawny identyfikator szablonu.' }, { status: 400 })
    return NextResponse.json(await createInstallationOrderFormSnapshot(prisma, { orderId: id, templateId: await resolveTemplate(parsed.data.templateId, session.user.id) }, session.user.id), { status: 201 })
  } catch (error) {
    if (error instanceof InstallationCatalogValidationError) return NextResponse.json({ error: error.message, fieldErrors: error.fieldErrors }, { status: 400 })
    if (error instanceof SyntaxError) return NextResponse.json({ error: 'Nieprawidłowy format danych.' }, { status: 400 })
    throw error
  }
}
