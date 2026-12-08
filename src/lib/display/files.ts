import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { promisify } from 'node:util'
import sharp from 'sharp'
import type { Loan } from '@/lib/loans/model'
import { receiptModel } from '@/lib/loans/receipt-model'
import {
  DisplayFileError,
  maxPageImageBytes,
  maxStoredPdfBytes,
  publishPdf,
  readDisplayFile,
  sha256,
} from './file-store'
import {
  renderConfirmation,
  renderImagePage,
  renderLoanPdf,
  renderPreviewCover,
  type SignedPdfInput,
} from './pdf-render'

export { cleanupDisplayFiles, DisplayFileError, readDisplayFile } from './file-store'

export const maxPdfBytes = 20 * 1024 * 1024
export const maxSignatureDataLength = 500_000
const maxPages = 50
const maxRuntimeMs = 90_000
const maxRasterBytes = 80 * 1024 * 1024
const maxConcurrentPreparations = 2
const maxSignaturePixels = 2_000_000
const pdfMagic = Buffer.from('%PDF-')
const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const run = promisify(execFile)
const darwinFontConfig = ['/opt/homebrew/etc/fonts/fonts.conf', '/usr/local/etc/fonts/fonts.conf'].find(
  (file) => process.platform === 'darwin' && existsSync(file),
)

export type PreparedPdf = { originalHash: string | null; hash: string; pages: number }
type PageSize = { width: number; height: number }
type DocumentRef = Pick<SignedPdfInput, 'hash' | 'pages' | 'title' | 'id'>
type Binary = 'qpdf' | 'pdfinfo' | 'pdftoppm'
let preparing = 0

function invalid(message = 'Nie udało się odczytać PDF. Wyeksportuj dokument ponownie.') {
  return new DisplayFileError(message)
}

async function native(
  binary: Binary,
  args: string[],
  directory: string,
  deadline: number,
  maxBuffer = 64 * 1024,
) {
  const timeout = Math.min(20_000, Math.floor(deadline - performance.now()))
  if (timeout < 1) throw invalid('Przetwarzanie PDF trwało zbyt długo. Podziel dokument na krótsze pliki.')
  const limit = 'umask 077; ulimit -c 0; ulimit -f 262144; ulimit -v 786432 || exit 125; exec "$@"'
  const linux = process.platform === 'linux'
  try {
    const { stdout } = await run(
      linux ? '/bin/sh' : binary,
      linux ? ['-c', limit, 'display-pdf', binary, ...args] : args,
      {
        cwd: directory,
        env: {
          NODE_ENV: process.env.NODE_ENV,
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          LC_ALL: 'C',
          HOME: directory,
          TMPDIR: directory,
          FONTCONFIG_FILE: process.env.FONTCONFIG_FILE || darwinFontConfig,
          FONTCONFIG_PATH: process.env.FONTCONFIG_PATH,
        },
        timeout,
        encoding: 'buffer',
        maxBuffer,
        killSignal: 'SIGKILL',
      },
    )
    return stdout
  } catch (error) {
    const failure = error as { code?: string | number; signal?: string; stderr?: Buffer }
    if (failure.code === 'ENOENT' || failure.code === 127 || failure.code === 125) {
      throw new DisplayFileError('Przetwarzanie PDF jest chwilowo niedostępne.', 503)
    }
    if (failure.signal === 'SIGKILL' || failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw invalid('Przekroczono limity przetwarzania PDF. Podziel dokument lub wyeksportuj go ponownie.')
    }
    if (/password|encrypted/i.test(failure.stderr?.subarray(0, 1000).toString() ?? '')) {
      throw invalid('PDF jest zaszyfrowany lub zabezpieczony hasłem. Wyeksportuj plik bez hasła.')
    }
    throw invalid()
  }
}

async function inWorkspace<T>(operation: (directory: string, deadline: number) => Promise<T>): Promise<T> {
  if (preparing >= maxConcurrentPreparations) {
    throw new DisplayFileError('Trwa przetwarzanie innych dokumentów. Spróbuj ponownie za chwilę.', 503)
  }
  preparing += 1
  let directory: string | undefined
  try {
    directory = await mkdtemp(join(tmpdir(), 'wd-display-'))
    return await operation(directory, performance.now() + maxRuntimeMs)
  } catch (error) {
    if (error instanceof DisplayFileError) throw error
    throw new DisplayFileError('Nie udało się zapisać dokumentu. Spróbuj ponownie.', 503)
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true })
    } finally {
      preparing -= 1
    }
  }
}

async function put(directory: string, basename: string, bytes: Uint8Array) {
  const path = join(directory, basename)
  await writeFile(path, bytes, { mode: 0o600, flag: 'wx' })
  return path
}

async function inspect(file: string, directory: string, deadline: number, allowSignedPreview: boolean) {
  const meta = await native(
    'qpdf',
    [
      '--json=2',
      '--json-key=qpdf',
      '--json-key=encrypt',
      '--json-key=acroform',
      '--json-stream-data=none',
      file,
    ],
    directory,
    deadline,
    8 * 1024 * 1024,
  )
  const data = JSON.parse(meta.toString()) as {
    encrypt?: { encrypted?: boolean }
    acroform?: { fields?: { fieldtype?: string }[] }
    qpdf?: unknown[]
  }
  if (data.encrypt?.encrypted) throw invalid('PDF jest zaszyfrowany. Wyeksportuj plik bez hasła.')
  if (!Array.isArray(data.qpdf)) throw invalid()
  const stack: unknown[] = [data.qpdf]
  const activeKeys = new Set([
    '/AA',
    '/JS',
    '/JavaScript',
    '/EmbeddedFiles',
    '/EF',
    '/AF',
    '/RichMediaContent',
    '/XFA',
  ])
  const activeTypes = new Set([
    '/RichMedia',
    '/Movie',
    '/Sound',
    '/Screen',
    '/3D',
    '/FileAttachment',
    '/Launch',
    '/SubmitForm',
    '/ImportData',
    '/GoToR',
    '/GoToE',
  ])
  let form = false
  let signature = false
  let active = false
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object') continue
    for (const [key, val] of Object.entries(node)) {
      if (((key === '/FT' || key === '/Type') && val === '/Sig') || key === '/ByteRange') {
        signature = true
      }
      if (key === '/AcroForm') form = true
      if (key === '/OpenAction' && !Array.isArray(val)) active = true
      if (activeKeys.has(key) || (typeof val === 'string' && activeTypes.has(val))) active = true
      if (val && typeof val === 'object') stack.push(val)
    }
  }
  if (signature && !allowSignedPreview) {
    throw invalid(
      'PDF zawiera podpis cyfrowy lub pole podpisu. Wybierz sam podgląd albo użyj pliku bez podpisu.',
    )
  }
  const fields = data.acroform?.fields ?? []
  const readOnlySignatures =
    allowSignedPreview &&
    signature &&
    fields.length > 0 &&
    fields.every((field) => field.fieldtype === '/Sig')
  if ((form && !readOnlySignatures) || active) {
    throw invalid(
      'PDF zawiera formularz, załącznik lub aktywną zawartość. Wyeksportuj statyczną kopię dokumentu.',
    )
  }
}

async function pageSizes(
  file: string,
  directory: string,
  deadline: number,
  limit = maxPages,
): Promise<PageSize[]> {
  const info = (await native('pdfinfo', [file], directory, deadline)).toString()
  const count = Number(info.match(/^Pages:\s+(\d+)\s*$/m)?.[1])
  if (!count) throw invalid()
  if (/^Encrypted:\s+yes/m.test(info)) throw invalid('PDF jest zaszyfrowany. Wyeksportuj plik bez hasła.')
  if (count > limit) throw invalid('PDF może mieć maksymalnie ' + limit + ' stron.')
  const detail = (
    await native('pdfinfo', ['-f', '1', '-l', String(count), '-box', file], directory, deadline)
  ).toString()
  return Array.from({ length: count }, (_, index) => {
    const box = detail.match(new RegExp('^Page\\s+' + (index + 1) + '\\s+CropBox:\\s+([^\\r\\n]+)', 'm'))
    const rotation = Number(
      detail.match(new RegExp('^Page\\s+' + (index + 1) + '\\s+rot:\\s+(-?\\d+)', 'm'))?.[1] ?? 0,
    )
    const [x0, y0, x1, y1] = (box?.[1].trim().split(/\s+/) ?? []).map(Number)
    const width = x1 - x0
    const height = y1 - y0
    if (![width, height].every((n) => Number.isFinite(n) && n >= 1 && n <= 14_400)) {
      throw invalid('PDF zawiera stronę o nieobsługiwanym rozmiarze.')
    }
    return rotation % 180 === 0 ? { width, height } : { width: height, height: width }
  })
}

async function rasterize(file: string, page: number, directory: string, deadline: number) {
  const image = await native(
    'pdftoppm',
    ['-f', String(page), '-l', String(page), '-singlefile', '-cropbox', '-scale-to', '2400', '-png', file],
    directory,
    deadline,
    maxPageImageBytes,
  )
  if (!image.subarray(0, 8).equals(pngMagic)) throw invalid()
  const { width, height } = await sharp(image, { limitInputPixels: 6_000_000 }).metadata()
  if (!width || !height || width > 2401 || height > 2401) throw invalid('PDF zawiera zbyt dużą stronę.')
  return image
}

async function rasterPages(file: string, count: number, directory: string, deadline: number) {
  const images: Buffer[] = []
  let total = 0
  for (let page = 1; page <= count; page += 1) {
    const image = await rasterize(file, page, directory, deadline)
    total += image.byteLength
    if (total > maxRasterBytes)
      throw invalid('Podgląd dokumentu jest zbyt duży. Podziel plik lub zmniejsz jakość skanów.')
    images.push(image)
  }
  return images
}

async function combine(paths: string[], expectedPages: number, directory: string, deadline: number) {
  const output = join(directory, 'result.pdf')
  await native(
    'qpdf',
    ['--deterministic-id', '--empty', '--pages', ...paths.flatMap((file) => [file, '1-z']), '--', output],
    directory,
    deadline,
  )
  if ((await stat(output)).size > maxStoredPdfBytes) {
    throw new DisplayFileError('Dokument wynikowy jest zbyt duży. Podziel plik na kilka części.', 413)
  }
  const pages = await pageSizes(output, directory, deadline, maxPages + 10)
  if (pages.length !== expectedPages) throw invalid('Nie udało się zapisać wszystkich stron dokumentu.')
  return readFile(output)
}

export async function prepareUploadedPdf(
  source: Uint8Array,
  options: { allowSignedPreview?: boolean } = {},
): Promise<PreparedPdf> {
  if (source.byteLength > maxPdfBytes) throw new DisplayFileError('Maksymalny rozmiar PDF to 20 MB.', 413)
  const bytes = Buffer.from(source)
  if (!bytes.subarray(0, 5).equals(pdfMagic)) throw invalid('Wybierz prawidłowy plik PDF.')
  return inWorkspace(async (directory, deadline) => {
    const file = await put(directory, 'original.pdf', bytes)
    const pages = await pageSizes(file, directory, deadline)
    await inspect(file, directory, deadline, options.allowSignedPreview === true)
    const images = await rasterPages(file, pages.length, directory, deadline)
    const paths: string[] = []
    for (const [index, size] of pages.entries()) {
      if (performance.now() > deadline) throw invalid('Przekroczono czas tworzenia podglądu.')
      paths.push(
        await put(
          directory,
          'page-' + index + '.pdf',
          renderImagePage(images[index], size.width, size.height),
        ),
      )
    }
    const preview = await combine(paths, pages.length, directory, deadline)
    const hash = await publishPdf(preview, images)
    const originalHash = await publishPdf(bytes)
    return { originalHash, hash, pages: pages.length }
  })
}

export async function prepareLoanPdf(loan: Loan, version: number): Promise<PreparedPdf> {
  if (
    !Number.isInteger(version) ||
    version < 0 ||
    version > loan.version ||
    (version > 0 && !loan.events.some((event) => event.version === version))
  ) {
    throw new DisplayFileError('Brak potwierdzenia dla tej wersji wypożyczenia.', 404)
  }
  return inWorkspace(async (directory, deadline) => {
    const receipt = receiptModel(loan, version)
    const bytes = await renderLoanPdf(receipt, sha256(Buffer.from(JSON.stringify(receipt))), loan.issued)
    const file = await put(directory, 'loan.pdf', bytes)
    const sizes = await pageSizes(file, directory, deadline)
    const images = await rasterPages(file, sizes.length, directory, deadline)
    return { originalHash: null, hash: await publishPdf(bytes, images), pages: sizes.length }
  })
}

async function normalizeSignature(bytes: Uint8Array) {
  try {
    if (!Buffer.from(bytes.subarray(0, 8)).equals(pngMagic)) throw new Error('Signature is not PNG')
    const image = sharp(bytes, { limitInputPixels: maxSignaturePixels, failOn: 'warning' })
    const { pages } = await image.metadata()
    if (pages && pages > 1) throw new Error('Animated signatures are unsupported')
    const { data, info } = await image
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .removeAlpha()
      .raw()
      .timeout({ seconds: 3 })
      .toBuffer({ resolveWithObject: true })
    const { width, height, channels } = info
    let x0 = width,
      y0 = height,
      x1 = -1,
      y1 = -1,
      ink = 0
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * channels
        if (Math.min(data[index], data[index + 1], data[index + 2]) >= 210) continue
        x0 = Math.min(x0, x)
        x1 = Math.max(x1, x)
        y0 = Math.min(y0, y)
        y1 = Math.max(y1, y)
        ink += 1
      }
    }
    if (ink < 20 || ink > width * height * 0.9 || x1 - x0 < 5 || y1 - y0 < 2)
      throw new Error('Missing signature')
    return await sharp(data, { raw: info })
      .extract({
        left: x0,
        top: y0,
        width: x1 - x0 + 1,
        height: y1 - y0 + 1,
      })
      .resize({ width: 960, height: 360, fit: 'inside', withoutEnlargement: true })
      .extend({ top: 8, bottom: 8, left: 8, right: 8, background: '#ffffff' })
      .png()
      .timeout({ seconds: 3 })
      .toBuffer()
  } catch {
    throw invalid('Podpis jest pusty lub nieczytelny. Podpisz dokument ponownie.')
  }
}

export async function validateSignature(value: string) {
  const prefix = 'data:image/png;base64,'
  if (
    typeof value !== 'string' ||
    value.length > maxSignatureDataLength ||
    !value.startsWith(prefix) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(prefix.length))
  ) {
    throw invalid('Nieprawidłowy format podpisu.')
  }
  return normalizeSignature(Buffer.from(value.slice(prefix.length), 'base64'))
}

async function joinCover(ref: DocumentRef, cover: Buffer, first: boolean) {
  return inWorkspace(async (directory, deadline) => {
    const original = await put(directory, 'document.pdf', await readDisplayFile(ref.hash, 'pdf'))
    const signature = await put(directory, 'cover.pdf', cover)
    const additional = await pageSizes(signature, directory, deadline, 10)
    const paths = first ? [signature, original] : [original, signature]
    return publishPdf(await combine(paths, ref.pages + additional.length, directory, deadline))
  })
}

export async function finishDisplayPdf(input: SignedPdfInput) {
  return joinCover(input, await renderConfirmation(input), false)
}

export async function previewDownloadHash(input: DocumentRef) {
  return joinCover(input, await renderPreviewCover(input), true)
}
