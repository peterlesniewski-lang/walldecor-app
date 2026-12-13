import { createHash } from 'node:crypto'
import { encryptedPhotoStore } from './photo-store'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { validateInstallationCalendarE2eDatabase } from '../installations/calendar-e2e-database'
import { INSTALLATION_MAX_FILE_BYTES } from './limits'

export class InstallationMediaClientError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message)
    this.name = 'InstallationMediaClientError'
  }
}

export type PrivateMediaUpload = {
  fileId: string
  jobId: string
  contentType: string
  bytes: Uint8Array
}

export type PrivateMediaFile = {
  fileId: string
  jobId: string
  contentType: string
  byteSize: number
  sha256: string
}

type PrivateMediaConfig = {
  baseUrl: string
  token: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

type ExpectedPrivateMediaFile = {
  byteSize?: number | null
  sha256?: string | null
}

const DEFAULT_PRIVATE_MEDIA_TIMEOUT_MS = 15_000
const MAX_PRIVATE_MEDIA_TIMEOUT_MS = 120_000
const MAX_PRIVATE_MEDIA_DELETE_RESPONSE_BYTES = 64 * 1024

function isolatedFilesystemTestRoot(
  root: string | undefined,
  calendarDatabase: ReturnType<typeof validateInstallationCalendarE2eDatabase>,
) {
  if (!root || !path.isAbsolute(root)) throw new InstallationMediaClientError('Testowy katalog mediów musi być izolowany w /tmp.')
  const resolvedRoot = path.resolve(root)
  const rootName = path.basename(resolvedRoot)
  const isLegacyIsolatedRoot = path.dirname(resolvedRoot) === '/tmp'
    && rootName.startsWith('walldecor-installations-e2e-media-')
    && rootName.length > 'walldecor-installations-e2e-media-'.length
  const isCalendarOwnedRoot = calendarDatabase !== null
    && resolvedRoot === path.join(calendarDatabase.directoryPath, 'media')
  if (!isLegacyIsolatedRoot && !isCalendarOwnedRoot) throw new InstallationMediaClientError('Testowy katalog mediów musi być izolowany w /tmp.')

  try {
    mkdirSync(resolvedRoot, { mode: 0o700 })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw new InstallationMediaClientError('Nie można utworzyć izolowanego katalogu mediów E2E.')
    }
  }

  try {
    const rootStat = lstatSync(resolvedRoot)
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory() || (rootStat.mode & 0o077) !== 0) {
      throw new InstallationMediaClientError('Testowy katalog mediów nie jest prywatnym katalogiem E2E.')
    }
    if (typeof process.getuid === 'function' && rootStat.uid !== process.getuid()) {
      throw new InstallationMediaClientError('Testowy katalog mediów ma niewłaściwego właściciela.')
    }
    const expectedRealRoot = isCalendarOwnedRoot
      ? path.join(realpathSync(calendarDatabase!.directoryPath), 'media')
      : path.join(realpathSync('/tmp'), rootName)
    if (realpathSync(resolvedRoot) !== expectedRealRoot) {
      throw new InstallationMediaClientError('Testowy katalog mediów wychodzi poza prywatny katalog E2E.')
    }
  } catch (error) {
    if (error instanceof InstallationMediaClientError) throw error
    throw new InstallationMediaClientError('Nie można zweryfikować izolowanego katalogu mediów E2E.')
  }

  return resolvedRoot
}

function privateHeaders(token: string) {
  return { Authorization: `Bearer ${token}` }
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new InstallationMediaClientError(`Prywatny serwer plików zwrócił niepoprawne pole ${field}.`)
  return value
}

function requireByteSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new InstallationMediaClientError('Prywatny serwer plików zwrócił niepoprawny rozmiar pliku.')
  return value
}

async function json(response: Response) {
  try {
    return await response.json() as unknown
  } catch {
    throw new InstallationMediaClientError('Prywatny serwer plików zwrócił niepoprawną odpowiedź.', response.status)
  }
}

/** Settles on abort, so a caller never waits past the request timeout. */
function untilAborted(signal: AbortSignal) {
  let stop: () => void = () => undefined
  const aborted = new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    signal.addEventListener('abort', () => resolve(), { once: true })
    stop = resolve
  })
  return { aborted, stop }
}

/** Explicitly cancels a body we will not use (non-2xx or a 404 delete), so a
 * slow or never-ending error stream cannot hold the connection. Its contents
 * are never read: they may echo request headers, including the bearer token. */
async function discardResponseBody(response: Response, signal: AbortSignal) {
  if (!response.body || response.body.locked) return
  const { aborted, stop } = untilAborted(signal)
  try {
    await Promise.race([response.body.cancel().catch(() => undefined), aborted])
  } finally {
    stop()
  }
}

async function responseError(response: Response, signal: AbortSignal, fallback: string) {
  await discardResponseBody(response, signal)
  return new InstallationMediaClientError(fallback, response.status)
}

function isServiceRejection(error: unknown) {
  return error instanceof InstallationMediaClientError && error.status !== undefined
    && (error.status < 200 || error.status > 299)
}

function ensureResponseReadNotAborted(signal: AbortSignal) {
  if (signal.aborted) throw new InstallationMediaClientError('Odczyt odpowiedzi prywatnego serwera plików został przerwany.')
}

async function boundedResponse(response: Response, signal: AbortSignal, expected?: ExpectedPrivateMediaFile) {
  const contentLength = response.headers.get('content-length')
  if (contentLength && (/^\d+$/.test(contentLength) === false || Number(contentLength) > INSTALLATION_MAX_FILE_BYTES)) {
    await response.body?.cancel().catch(() => undefined)
    throw new InstallationMediaClientError('Prywatny serwer plików zwrócił zbyt duży plik.')
  }
  if (!response.body) throw new InstallationMediaClientError('Prywatny serwer plików zwrócił pustą odpowiedź.')

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let byteSize = 0
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    while (true) {
      ensureResponseReadNotAborted(signal)
      const chunk = await reader.read()
      ensureResponseReadNotAborted(signal)
      if (chunk.done) break
      byteSize += chunk.value.byteLength
      if (byteSize > INSTALLATION_MAX_FILE_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new InstallationMediaClientError('Prywatny serwer plików zwrócił zbyt duży plik.')
      }
      chunks.push(chunk.value)
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }

  const bytes = new Uint8Array(byteSize)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  if (expected?.byteSize != null && expected.byteSize !== byteSize) {
    throw new InstallationMediaClientError('Prywatny serwer plików zwrócił plik o niespójnym rozmiarze.')
  }
  if (expected?.sha256 && createHash('sha256').update(bytes).digest('hex') !== expected.sha256.toLowerCase()) {
    throw new InstallationMediaClientError('Prywatny serwer plików zwrócił plik o niespójnej sumie kontrolnej.')
  }
  return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers })
}

async function consumeDeleteResponse(response: Response, signal: AbortSignal) {
  const contentLength = response.headers.get('content-length')
  if (contentLength && (/^\d+$/.test(contentLength) === false || Number(contentLength) > MAX_PRIVATE_MEDIA_DELETE_RESPONSE_BYTES)) {
    await response.body?.cancel().catch(() => undefined)
    throw new InstallationMediaClientError('Prywatny serwer plików zwrócił zbyt dużą odpowiedź usunięcia.')
  }
  if (!response.body) return

  const reader = response.body.getReader()
  let byteSize = 0
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    while (true) {
      ensureResponseReadNotAborted(signal)
      const chunk = await reader.read()
      ensureResponseReadNotAborted(signal)
      if (chunk.done) break
      byteSize += chunk.value.byteLength
      if (byteSize > MAX_PRIVATE_MEDIA_DELETE_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new InstallationMediaClientError('Prywatny serwer plików zwrócił zbyt dużą odpowiedź usunięcia.')
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

/**
 * Private API adapter. Its bearer token and signed URL never leave the app
 * server; routes stream the returned Response after checking their own access.
 */
export function createPrivateMediaClient(config: PrivateMediaConfig) {
  const baseUrl = config.baseUrl.replace(/\/$/, '')
  if (!/^https?:\/\//.test(baseUrl) || !config.token.trim()) throw new InstallationMediaClientError('Brakuje bezpiecznej konfiguracji prywatnego serwera plików.')
  const request = config.fetchImpl ?? fetch
  const timeoutMs = config.timeoutMs ?? DEFAULT_PRIVATE_MEDIA_TIMEOUT_MS
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_PRIVATE_MEDIA_TIMEOUT_MS) {
    throw new InstallationMediaClientError('Limit czasu prywatnego serwera plików jest niepoprawny.')
  }

  async function timedRequest<T>(label: string, operation: (signal: AbortSignal) => Promise<T>) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const result = await operation(controller.signal)
      if (controller.signal.aborted) throw new InstallationMediaClientError(`Prywatny serwer plików przekroczył limit czasu: ${label}.`)
      return result
    } catch (error) {
      // A non-2xx answer is definitive; a timeout while discarding its body must not mask the status.
      if (isServiceRejection(error)) throw error
      if (controller.signal.aborted) throw new InstallationMediaClientError(`Prywatny serwer plików przekroczył limit czasu: ${label}.`)
      if (error instanceof InstallationMediaClientError) throw error
      throw new InstallationMediaClientError(`Nie udało się połączyć z prywatnym serwerem plików: ${label}.`)
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async upload(input: PrivateMediaUpload): Promise<PrivateMediaFile> {
      return timedRequest('upload', async (signal) => {
        const response = await request(`${baseUrl}/private/v1/files`, {
          method: 'POST',
          headers: {
            ...privateHeaders(config.token),
            'X-Installation-Job-Id': input.jobId,
            'X-Installation-File-Id': input.fileId,
            'Content-Type': input.contentType,
          },
          body: input.bytes as unknown as BodyInit,
          signal,
        })
        if (!response.ok) throw await responseError(response, signal, 'Prywatny serwer plików odrzucił przesyłanie.')
        const payload = await json(response) as Record<string, unknown>
        const result = {
          fileId: requireText(payload.file_id, 'file_id'),
          jobId: requireText(payload.job_id, 'job_id'),
          contentType: requireText(payload.content_type, 'content_type'),
          byteSize: requireByteSize(payload.byte_size),
          sha256: requireText(payload.sha256, 'sha256'),
        }
        if (result.fileId !== input.fileId || result.jobId !== input.jobId || result.contentType !== input.contentType || result.byteSize !== input.bytes.byteLength || !/^[a-f0-9]{64}$/i.test(result.sha256)) {
          throw new InstallationMediaClientError('Prywatny serwer plików zwrócił niespójne metadane przesłania.')
        }
        return result
      })
    },

    async download(fileId: string, expected?: ExpectedPrivateMediaFile): Promise<Response> {
      const signature = await timedRequest('signed-download', async (signal) => {
        const signed = await request(`${baseUrl}/private/v1/files/${encodeURIComponent(fileId)}/signed-download`, {
          method: 'POST', headers: privateHeaders(config.token), signal,
        })
        if (!signed.ok) throw await responseError(signed, signal, 'Nie można przygotować prywatnego pobrania.')
        return json(signed) as Promise<Record<string, unknown>>
      })
      const exp = signature.expires_at
      const sig = signature.signature
      if (!Number.isSafeInteger(exp) || typeof sig !== 'string' || !sig.trim()) throw new InstallationMediaClientError('Prywatny serwer plików zwrócił niepoprawne upoważnienie pobrania.')
      const url = new URL(`${baseUrl}/private/v1/files/${encodeURIComponent(fileId)}`)
      url.searchParams.set('exp', String(exp))
      url.searchParams.set('sig', sig)
      return timedRequest('download', async (signal) => {
        const response = await request(url, { headers: privateHeaders(config.token), signal })
        if (!response.ok) throw await responseError(response, signal, 'Nie można pobrać prywatnego pliku.')
        return boundedResponse(response, signal, expected)
      })
    },

    async remove(fileId: string): Promise<void> {
      await timedRequest('delete', async (signal) => {
        const response = await request(`${baseUrl}/private/v1/files/${encodeURIComponent(fileId)}`, {
          method: 'DELETE', headers: privateHeaders(config.token), signal,
        })
        if (response.status === 404) return discardResponseBody(response, signal)
        if (!response.ok) throw await responseError(response, signal, 'Nie można usunąć prywatnego pliku.')
        await consumeDeleteResponse(response, signal)
      })
    },
  }
}

export function privateMediaClientFromEnvironment() {
  if (process.env.INSTALLATION_MEDIA_TEST_ADAPTER === 'memory') {
    if (process.env.NODE_ENV === 'production') throw new InstallationMediaClientError('Testowy adapter plików nie może działać produkcyjnie.')
    return inMemoryPrivateMediaClient()
  }
  if (process.env.INSTALLATION_MEDIA_TEST_ADAPTER === 'filesystem') {
    if (process.env.NODE_ENV === 'production') throw new InstallationMediaClientError('Testowy adapter plików nie może działać produkcyjnie.')
    const calendarDatabase = process.env.WALLDECOR_E2E_PRIVATE_DIRECTORY_OWNED === 'true'
      ? validateInstallationCalendarE2eDatabase(process.env)
      : null
    const resolvedRoot = isolatedFilesystemTestRoot(process.env.INSTALLATION_MEDIA_TEST_ROOT, calendarDatabase)
    return filesystemPrivateMediaClient(resolvedRoot)
  }
  if (process.env.INSTALLATION_PHOTO_STORAGE === 'encrypted-volume') {
    // Explicit production mode. Never fall back to a test adapter, nor silently
    // change the destination when a configured media server becomes unavailable.
    if (process.env.INSTALLATION_MEDIA_API_URL || process.env.INSTALLATION_MEDIA_API_TOKEN) {
      throw new InstallationMediaClientError('Wybierz jeden magazyn zdjęć montażowych.')
    }
    return encryptedPhotoStore('/data/installation-photos', process.env.INSTALLATION_CLIENT_LINK_ENCRYPTION_KEY ?? '')
  }
  return createPrivateMediaClient({
    baseUrl: process.env.INSTALLATION_MEDIA_API_URL ?? '',
    token: process.env.INSTALLATION_MEDIA_API_TOKEN ?? '',
    timeoutMs: privateMediaTimeoutFromEnvironment(process.env.INSTALLATION_MEDIA_TIMEOUT_MS),
  })
}

function privateMediaTimeoutFromEnvironment(value: string | undefined) {
  if (value === undefined || value.trim() === '') return DEFAULT_PRIVATE_MEDIA_TIMEOUT_MS
  if (!/^[1-9]\d*$/.test(value)) throw new InstallationMediaClientError('INSTALLATION_MEDIA_TIMEOUT_MS musi być dodatnią liczbą całkowitą.')
  return Number(value)
}

export type PrivateMediaClient = ReturnType<typeof createPrivateMediaClient>

const testFiles = new Map<string, { jobId: string; contentType: string; bytes: Uint8Array; sha256: string }>()

/** E2E-only injected adapter. It is opt-in and fails closed in production; the
 * deployed application always needs the separate authenticated media service. */
function inMemoryPrivateMediaClient(): PrivateMediaClient {
  return {
    async upload({ fileId, jobId, contentType, bytes }) {
      const copy = new Uint8Array(bytes)
      const sha256 = createHash('sha256').update(copy).digest('hex')
      testFiles.set(fileId, { jobId, contentType, bytes: copy, sha256 })
      return { fileId, jobId, contentType, byteSize: copy.byteLength, sha256 }
    },
    async download(fileId) {
      const file = testFiles.get(fileId)
      if (!file) throw new InstallationMediaClientError('Testowy prywatny plik nie istnieje.', 404)
      return new Response(file.bytes as unknown as BodyInit, { headers: { 'Content-Type': file.contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
    },
    async remove(fileId) {
      testFiles.delete(fileId)
    },
  }
}

/** A test-only durable implementation of the private-media contract. Browser
 * E2E calls still travel through the app routes; this merely persists the
 * server-side fake between dev-server restarts and adapter instances. */
function filesystemPrivateMediaClient(root: string): PrivateMediaClient {
  const safePath = (fileId: string, extension: 'bin' | 'json') => {
    if (!/^[0-9a-f-]{36}$/i.test(fileId)) throw new InstallationMediaClientError('Testowy identyfikator pliku jest niepoprawny.')
    return path.join(root, `${fileId}.${extension}`)
  }
  return {
    async upload({ fileId, jobId, contentType, bytes }) {
      await mkdir(root, { recursive: true, mode: 0o700 })
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const filePath = safePath(fileId, 'bin')
      const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.uploading`
      await writeFile(temporaryPath, bytes)
      await rename(temporaryPath, filePath)
      await writeFile(safePath(fileId, 'json'), JSON.stringify({ jobId, contentType, sha256 }), { mode: 0o600 })
      return { fileId, jobId, contentType, byteSize: bytes.byteLength, sha256 }
    },
    async download(fileId) {
      try {
        const [bytes, rawMeta] = await Promise.all([readFile(safePath(fileId, 'bin')), readFile(safePath(fileId, 'json'), 'utf8')])
        const meta = JSON.parse(rawMeta) as { contentType?: unknown }
        if (typeof meta.contentType !== 'string') throw new Error('invalid')
        return new Response(bytes as unknown as BodyInit, { headers: { 'Content-Type': meta.contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
      } catch {
        throw new InstallationMediaClientError('Testowy prywatny plik nie istnieje.', 404)
      }
    },
    async remove(fileId) {
      await Promise.all([rm(safePath(fileId, 'bin'), { force: true }), rm(safePath(fileId, 'json'), { force: true })])
    },
  }
}
