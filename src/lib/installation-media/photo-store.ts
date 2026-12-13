import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import type { PrivateMediaClient } from './client'
import { INSTALLATION_MAX_FILE_BYTES as limit } from './limits'
import { InstallationMediaValidationError } from './service'

const formats = ['jpeg', 'png', 'webp']
const invalid = () => new InstallationMediaValidationError({ file: 'Dodaj poprawne zdjęcie JPG, PNG lub WebP do 10 MB.' })
const missing = () => new Error('Nie można odczytać prywatnego zdjęcia montażowego.')

// Re-encode only single-frame raster images. No original file, GPS data,
// embedded scripts, original file names or browser-supplied paths are persisted.
async function sanitize(input: Uint8Array, format: string) {
  if (!input.length || input.length > limit || !formats.includes(format)) throw invalid()
  try {
    const source = sharp(input, { limitInputPixels: 52_000_000, failOn: 'warning' })
    const meta = await source.metadata()
    if (meta.format !== format || (meta.pages ?? 1) !== 1) throw invalid()
    const bytes = await source.rotate().resize({ width: 3600, height: 3600, fit: 'inside', withoutEnlargement: true })
      .toFormat(format as 'jpeg' | 'png' | 'webp', { quality: 90 }).toBuffer()
    if (bytes.length > limit) throw invalid()
    return bytes
  } catch { throw invalid() }
}

/** Private volume adapter for photos only. Access is determined by the same
 * order, link, visit and file checks used by the remote media adapter. */
export function encryptedPhotoStore(root: string, rootKey: string): PrivateMediaClient {
  const secret = Buffer.from(rootKey, 'base64')
  if (secret.length !== 32 || secret.toString('base64') !== rootKey) throw missing()
  const fileKey = (id: string) => Buffer.from(hkdfSync('sha256', secret, id, 'walldecor/installation-photo/v1', 32))
  async function filePath(id: string) {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id)) throw missing()
    await mkdir(root, { mode: 0o700, recursive: true })
    const stat = await lstat(root)
    if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || (await realpath(root)) !== root) throw missing()
    return path.join(root, id + '.wdp')
  }
  return {
    async upload({ fileId, jobId, bytes: input, contentType }) {
      const format = contentType.split('/')[1]
      if (contentType !== 'image/' + format) throw invalid()
      const bytes = await sanitize(input, format)
      const location = await filePath(fileId)
      const iv = randomBytes(12)
      const header = Buffer.from([1, formats.indexOf(format)])
      const cipher = createCipheriv('aes-256-gcm', fileKey(fileId), iv)
      cipher.setAAD(header)
      const body = Buffer.concat([cipher.update(bytes), cipher.final()])
      const file = await open(location, 'wx', 0o600)
      try {
        await file.writeFile(Buffer.concat([header, iv, cipher.getAuthTag(), body]))
        await file.sync()
      } catch {
        await unlink(location).catch(() => undefined)
        throw new Error('Nie udało się zapisać zdjęcia.')
      } finally { await file.close() }
      return { fileId, jobId, contentType, sha256: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.length }
    },
    async download(fileId, expected) {
      try {
        const file = await open(await filePath(fileId), constants.O_RDONLY | constants.O_NOFOLLOW)
        let stored: Buffer
        try {
          const stat = await file.stat()
          if (!stat.isFile() || stat.size > limit + 30 || stat.size <= 30) throw missing()
          stored = await file.readFile()
        } finally { await file.close() }
        const format = formats[stored[1]]
        if (stored[0] !== 1 || !format) throw missing()
        const decipher = createDecipheriv('aes-256-gcm', fileKey(fileId), stored.subarray(2, 14))
        decipher.setAAD(stored.subarray(0, 2))
        decipher.setAuthTag(stored.subarray(14, 30))
        const data = Buffer.concat([decipher.update(stored.subarray(30)), decipher.final()])
        if (expected?.byteSize != null && data.length !== expected.byteSize) throw missing()
        if (expected?.sha256 && createHash('sha256').update(data).digest('hex') !== expected.sha256) throw missing()
        return new Response(new Uint8Array(data), { headers: {
          'Content-Type': 'image/' + format, 'Content-Length': String(data.length),
          'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
        } })
      } catch { throw missing() }
    },
    async remove(fileId) {
      try { await unlink(await filePath(fileId)) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw missing() }
    },
  }
}
