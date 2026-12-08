import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { PrismaClient } from '@/generated/prisma'
import { actor, LoanError } from '@/lib/loans/service'

export class CoverError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}
export const maxUpload = 8 * 1024 * 1024
export async function encodeCover(raw: Buffer) {
  if (!raw.length || raw.length > maxUpload)
    throw new CoverError('Wybierz zdjęcie do 8 MB po zmniejszeniu.', 413)
  try {
    const image = sharp(raw, { limitInputPixels: 50000000, failOn: 'error' })
    const meta = await image.metadata()
    if (
      !['jpeg', 'png', 'webp'].includes(meta.format || '') ||
      (meta.pages || 1) > 1 ||
      !meta.width ||
      !meta.height ||
      Math.min(meta.width, meta.height) < 80
    )
      throw Error()
    const render = (size: number, quality: number) =>
      image
        .clone()
        .rotate()
        .resize(size, size, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality })
        .toBuffer()
    // Bound the size of database backups even for highly textured artwork.
    let photo = await render(1000, 81)
    if (photo.length > 180000) photo = await render(800, 72)
    if (photo.length > 180000) photo = await render(560, 65)
    return { photo, thumbnail: await render(160, 77) }
  } catch {
    throw new CoverError('Nie można odczytać okładki. Wybierz wyraźne zdjęcie JPG, PNG lub WebP.')
  }
}

export async function writeCover(
  db: PrismaClient,
  user: string | undefined,
  collectionId: number,
  previous: string,
  raw: Buffer | null,
) {
  const access = await actor(db, user)
  if (!raw && access.role !== 'ADMIN') throw new LoanError('Tylko administrator może usunąć okładkę.')
  const images = raw ? await encodeCover(raw) : null
  return db.$transaction(async (tx) => {
    const a = await actor(tx, user)
    if (!images && a.role !== 'ADMIN') throw new LoanError('Brak uprawnień.')
    const row = await tx.libraryCollection.findUnique({
      where: { id: collectionId },
      select: { archived: true, cover: { select: { revision: true } } },
    })
    if (!row || row.archived) throw new CoverError('Karta jest niedostępna.', 404)
    if ((row.cover?.revision || '') !== previous)
      throw new CoverError('Ktoś zmienił okładkę. Odśwież widok przed kolejnym zapisem.', 409)
    const revision = images ? randomUUID() : ''
    if (images)
      await tx.libraryCover.upsert({
        where: { collectionId },
        create: { collectionId, revision, ...images },
        update: { revision, ...images },
      })
    else if (previous) await tx.libraryCover.delete({ where: { collectionId } })
    else throw new CoverError('Brak okładki.', 404)
    await tx.libraryAudit.create({
      data: {
        actorId: a.staff.actorId,
        action: images ? 'library.cover.save' : 'library.cover.remove',
        detail: JSON.stringify({ collectionId, previous, revision }),
      },
    })
    return revision
  })
}
