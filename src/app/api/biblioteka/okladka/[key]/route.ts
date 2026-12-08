import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor, LoanError } from '@/lib/loans/service'
import { CoverError, maxUpload, writeCover } from '@/lib/library/cover'

type Context = { params: Promise<{ key: string }> }
const fail = (error: string, status: number) =>
  Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
async function user() {
  const session = await getServerSession(authOptions)
  return session?.user.id
}
export async function GET(req: Request, { params }: Context) {
  if (!(await actor(prisma, await user()).catch(() => null))) return fail('Brak dostępu.', 403)
  const { key: revision } = await params
  const full = new URL(req.url).searchParams.get('size') === 'full'
  const tag = '"' + revision + (full ? '-full' : '-thumb') + '"'
  const headers = {
    'Cache-Control': 'private, no-cache',
    ETag: tag,
    'Content-Type': 'image/webp',
    'X-Content-Type-Options': 'nosniff',
  }
  const row = await prisma.libraryCover.findUnique({
    where: { revision },
    select: { photo: full, thumbnail: !full, revision: true },
  })
  if (!row) return fail('Nie znaleziono okładki.', 404)
  if (req.headers.get('if-none-match') === tag) return new Response(null, { status: 304, headers })
  return new Response(new Uint8Array(full ? row.photo : row.thumbnail), { headers })
}

async function body(req: Request) {
  if (Number(req.headers.get('content-length')) > maxUpload)
    throw new CoverError('Zdjęcie jest za duże.', 413)
  const reader = req.body?.getReader()
  if (!reader) throw new CoverError('Brak zdjęcia.')
  const chunks: Buffer[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > maxUpload) {
      await reader.cancel()
      throw new CoverError('Zdjęcie jest za duże.', 413)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}
async function mutate(req: Request, { params }: Context) {
  const origin = req.headers.get('origin')
  const previous = req.headers.get('x-cover-version')
  if (
    !origin ||
    !URL.canParse(origin) ||
    new URL(origin).host !== (req.headers.get('x-forwarded-host') || req.headers.get('host')) ||
    !previous
  )
    return fail('Niedozwolone źródło.', 403)
  const { key } = await params
  if (!/^[1-9]\d{0,9}$/.test(key) || Number(key) > 2147483647) return fail('Nieprawidłowa karta.', 400)
  try {
    const id = await user()
    await actor(prisma, id)
    const revision = await writeCover(
      prisma,
      id,
      Number(key),
      previous === 'new' ? '' : previous,
      req.method === 'DELETE' ? null : await body(req),
    )
    revalidatePath('/biblioteka')
    revalidatePath('/wyp')
    return Response.json({ revision })
  } catch (e) {
    if (e instanceof LoanError) return fail(e.message, 403)
    if (e instanceof CoverError) return fail(e.message, e.status)
    return fail('Nie udało się zapisać okładki. Spróbuj ponownie.', 500)
  }
}
export { mutate as POST, mutate as DELETE }
