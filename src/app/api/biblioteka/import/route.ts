import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { createHash } from 'node:crypto'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor } from '@/lib/loans/service'
import { previewImport, applyImport } from '@/lib/library/import'
export async function POST(req: Request) {
  const fail = (error: string, status = 400) => Response.json({ error }, { status })
  if (
    req.headers.get('x-library-import') !== '1' ||
    !req.headers.get('origin') ||
    new URL(req.headers.get('origin')!).host !==
      (req.headers.get('x-forwarded-host') || req.headers.get('host'))
  )
    return fail('Niedozwolone źródło.', 403)
  const s = await getServerSession(authOptions)
  const a = await actor(prisma, s?.user.id).catch(() => null)
  if (a?.role !== 'ADMIN') return fail('Wymagany administrator.', 403)
  const max = 16 * 1024 * 1024
  if (Number(req.headers.get('content-length')) > max) return fail('Maksymalny rozmiar to 16 MB.', 413)
  try {
    const raw = await req.text()
    if (Buffer.byteLength(raw) > max) return fail('Plik za duży.', 413)
    const input = JSON.parse(raw)
    const report = await previewImport(prisma, input)
    const token = createHash('sha256').update(raw).update(JSON.stringify(report)).digest('hex')
    const approved = req.headers.get('x-approve')
    if (!approved) return Response.json({ token, report })
    if (approved !== token) return fail('Dane zmieniły się. Powtórz podgląd.', 409)
    const result = await applyImport(prisma, input, a.staff.actorId, report)
    revalidatePath('/biblioteka')
    revalidatePath('/wyp')
    return Response.json({ report: result, done: true })
  } catch (e) {
    console.error('Library import failed', e instanceof Error ? e.name : 'error')
    return fail('Nie udało się przetworzyć kopii. Sprawdź format, nagłówki i raport importu.')
  }
}
