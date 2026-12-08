import { constants } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, open, readdir, realpath, rmdir, unlink, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export class DisplayFileError extends Error {
  constructor(
    message: string,
    public readonly status = 422,
  ) {
    super(message)
    this.name = 'DisplayFileError'
  }
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const digest = /^[a-f0-9]{64}$/
const fileMode = 0o600
const directoryMode = 0o700
export const maxStoredPdfBytes = 120 * 1024 * 1024
export const maxPageImageBytes = 24 * 1024 * 1024
const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW
const writeFlags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW

function notFound(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}

function contains(parent: string, child: string) {
  const part = relative(parent, child)
  return !part || (part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part))
}

async function privateDir(path: string) {
  try {
    await mkdir(path, { mode: directoryMode })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  return readPrivateDir(path)
}

async function readPrivateDir(path: string) {
  const stat = await lstat(path)
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) throw new Error('Invalid display storage directory')
  return path
}

async function root() {
  const configured =
    process.env.DISPLAY_FILES_ROOT ||
    (process.env.NODE_ENV === 'production'
      ? '/data/customer-display'
      : join(tmpdir(), 'walldecor-display-' + process.getuid?.()))
  if (!isAbsolute(configured) || resolve(configured) === '/')
    throw new Error('Invalid display storage configuration')
  // Resolve the trusted parent first. macOS commonly aliases /tmp to /private/tmp.
  const path = join(await realpath(dirname(resolve(configured))), basename(resolve(configured)))
  const publicDir = resolve(process.cwd(), 'public')
  if (contains(publicDir, path) || contains(path, publicDir))
    throw new Error('Display storage must be private')
  return privateDir(path)
}

async function syncDirectory(path: string) {
  const handle = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

async function immutableWrite(path: string, bytes: Uint8Array) {
  const temporary = join(dirname(path), '.tmp-' + randomUUID())
  const handle = await open(temporary, writeFlags, fileMode)
  try {
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } finally {
      await handle.close()
    }
    try {
      await link(temporary, path)
      await syncDirectory(dirname(path))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const existing = await boundedRead(path, bytes.byteLength)
      if (sha256(existing) !== sha256(bytes)) throw new Error('Display file content changed')
      // Reusing an orphaned hash renews its age until the database publishes the reference.
      const now = new Date()
      await utimes(path, now, now)
    }
  } finally {
    await unlink(temporary)
  }
}

async function boundedRead(path: string, limit: number) {
  const handle = await open(path, readFlags)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 || !stat.size || stat.size > limit) {
      throw new Error('Invalid display file')
    }
    const bytes = await handle.readFile()
    if (bytes.length !== stat.size) throw new Error('Display file size changed')
    return bytes
  } finally {
    await handle.close()
  }
}

export async function publishPdf(bytes: Uint8Array, pages: Uint8Array[] = []) {
  if (bytes.byteLength > maxStoredPdfBytes) {
    throw new DisplayFileError('Dokument wynikowy jest zbyt duży. Podziel plik na kilka części.', 413)
  }
  const hash = sha256(bytes)
  const base = await root()
  const directory = await privateDir(join(base, 'pdf'))
  if (pages.length) {
    const allPages = await privateDir(join(base, 'pages'))
    const prepared = await privateDir(join(allPages, hash))
    for (const [i, image] of pages.entries()) {
      await immutableWrite(join(prepared, i + 1 + '.png'), image)
    }
    const now = new Date()
    await utimes(prepared, now, now)
    await syncDirectory(allPages)
  }
  await immutableWrite(join(directory, hash + '.pdf'), bytes)
  await syncDirectory(base)
  return hash
}

export async function readDisplayFile(hash: string, kind: 'pdf' | 'original' | 'page', page?: number) {
  if (!digest.test(hash) || (kind === 'page' && (!Number.isInteger(page) || page! < 1 || page! > 50))) {
    throw new DisplayFileError('Nie znaleziono pliku.', 404)
  }
  try {
    const base = await root()
    const directory =
      kind === 'page'
        ? await readPrivateDir(join(await readPrivateDir(join(base, 'pages')), hash))
        : await readPrivateDir(join(base, 'pdf'))
    const bytes = await boundedRead(
      join(directory, kind === 'page' ? page + '.png' : hash + '.pdf'),
      kind === 'page' ? maxPageImageBytes : maxStoredPdfBytes,
    )
    if (kind !== 'page' && sha256(bytes) !== hash) throw new Error('Display file hash mismatch')
    return bytes
  } catch (error) {
    if (notFound(error)) throw new DisplayFileError('Nie znaleziono pliku.', 404)
    throw new DisplayFileError('Plik jest chwilowo niedostępny.', 503)
  }
}

async function entries(path: string) {
  try {
    return await readdir(path, { withFileTypes: true })
  } catch (error) {
    if (notFound(error)) return []
    throw error
  }
}

function ignoreMissing(error: unknown) {
  if (!notFound(error)) throw error
}

export async function cleanupDisplayFiles(isReferenced: (hash: string) => Promise<boolean>, olderThan: Date) {
  const base = await root()
  const pdfs = await privateDir(join(base, 'pdf'))
  const pages = await privateDir(join(base, 'pages'))
  const cutoff = Math.min(olderThan.getTime(), Date.now() - 24 * 60 * 60 * 1000)
  async function old(path: string) {
    try {
      return (await lstat(path)).mtimeMs < cutoff
    } catch (error) {
      if (notFound(error)) return false
      throw error
    }
  }
  for (const entry of await entries(pdfs)) {
    if (!entry.isFile()) continue
    const path = join(pdfs, entry.name)
    if (!(await old(path))) continue
    if (/^\.tmp-[a-f0-9-]{36}$/.test(entry.name)) {
      await unlink(path).catch(ignoreMissing)
      continue
    }
    const hash = entry.name.slice(0, -4)
    if (
      entry.name.endsWith('.pdf') &&
      digest.test(hash) &&
      !(await isReferenced(hash)) &&
      (await old(path))
    ) {
      await unlink(path).catch(ignoreMissing)
    }
  }
  for (const directory of await entries(pages)) {
    const hash = directory.name
    if (!directory.isDirectory() || !digest.test(hash)) continue
    const path = await privateDir(join(pages, hash))
    if (!(await old(path)) || (await isReferenced(hash)) || !(await old(path))) continue
    for (const entry of await entries(path)) {
      if (
        entry.isFile() &&
        (/^(?:[1-9]|[1-4][0-9]|50)\.png$/.test(entry.name) || /^\.tmp-[a-f0-9-]{36}$/.test(entry.name))
      ) {
        await unlink(join(path, entry.name)).catch(ignoreMissing)
      }
    }
    try {
      await rmdir(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') ignoreMissing(error)
    }
  }
}
