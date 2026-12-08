// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { jsPDF } from 'jspdf'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Loan } from '@/lib/loans/model'
import { receiptModel } from '@/lib/loans/receipt-model'
import {
  cleanupDisplayFiles,
  finishDisplayPdf,
  maxPdfBytes,
  prepareLoanPdf,
  prepareUploadedPdf,
  previewDownloadHash,
  readDisplayFile,
  validateSignature,
} from '@/lib/display/files'

let temporary: string
let root: string
const now = new Date('2026-12-08T10:30:00Z')
const loan: Loan = {
  id: 21,
  centerId: 'JAG',
  customer: 'Żaneta Łącka',
  office: '',
  phone: '123 456 789',
  issued: '2026-12-08',
  originalDue: '2026-12-11',
  deposit: 40000,
  method: 'Karta',
  actorId: 'e1',
  staff: 'Anna Żurek',
  createdAt: now,
  version: 3,
  items: [
    {
      id: 1,
      loanId: 21,
      name: 'Wzornik złocony',
      copyId: null,
      copyCode: 'WD-21',
      activeKey: null,
      returnedAtVersion: 2,
    },
    {
      id: 2,
      loanId: 21,
      name: 'Tkaniny Łódź',
      copyId: null,
      copyCode: null,
      activeKey: null,
      returnedAtVersion: 2,
    },
  ],
  events: [
    { loanId: 21, version: 1, newDue: '2026-12-14', day: '2026-12-09', owner: 'e1' },
    {
      loanId: 21,
      version: 2,
      newDue: null,
      day: '2026-12-12',
      owner: 'e1',
      refund: 10000,
      method: 'Gotówka',
    },
    { loanId: 21, version: 3, newDue: null, day: '2026-12-13', owner: 'e1', refund: 30000, method: 'Karta' },
  ].map(({ owner, refund = 0, method = null, ...event }) => ({
    ...event,
    actorId: owner,
    staff: 'Anna Żurek',
    createdAt: now,
    refund,
    method,
  })),
}

beforeAll(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'wd-display-files-test-'))
  root = join(temporary, 'archive')
  vi.stubEnv('DISPLAY_FILES_ROOT', root)
})
afterAll(async () => {
  vi.unstubAllEnvs()
  if (temporary) await rm(temporary, { recursive: true, force: true })
})

function pdfFixture(form = false) {
  const pdf = new jsPDF({ compress: true })
  pdf.text('Document with 2 pages', 20, 20)
  pdf.addPage('a4', 'landscape')
  pdf.text('Second page, landscape', 20, 40)
  if (form) {
    const field = new pdf.AcroFormTextField()
    field.fieldName = 'kwota'
    field.Rect = [10, 10, 40, 20]
    pdf.addField(field)
  }
  return Buffer.from(pdf.output('arraybuffer'))
}

async function signature(blank = false) {
  const width = 90,
    height = 50
  const pixels = Buffer.alloc(width * height * 3, 255)
  if (!blank) {
    for (let x = 10; x < 80; x += 1) {
      const y = Math.round(25 + 8 * Math.sin(x / 8))
      pixels.fill(30, (y * width + x) * 3, (y * width + x) * 3 + 3)
    }
  }
  const bytes = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer()
  return 'data:image/png;base64,' + bytes.toString('base64')
}

describe('display documents', () => {
  it('uses the same versioned facts for paper and screen', () => {
    expect(receiptModel(loan, 0)).toMatchObject({
      number: 'W/2026/021',
      due: '11.12.2026',
      balance: null,
      title: 'Wypożyczenie wzorników i katalogów',
    })
    expect(receiptModel(loan, 1)).toMatchObject({
      title: 'Zmiana terminu zwrotu',
      previousDue: '11.12.2026',
      due: '14.12.2026',
    })
    expect(receiptModel(loan, 2)).toMatchObject({
      title: 'Potwierdzenie zwrotu',
      refund: '100,00\u00a0zł Gotówka',
      balance: '300,00\u00a0zł',
      remaining: 'brak wzorników',
    })
    expect(receiptModel(loan, 3)).toMatchObject({
      title: 'Rozliczenie kaucji',
      balance: '0,00\u00a0zł',
      items: [],
    })
    expect(
      receiptModel({ ...loan, deposit: 0, method: 'Biuro archi', office: 'Studio Łuk' }, 0),
    ).toMatchObject({
      office: 'Studio Łuk',
      depositLabel: 'Bez kaucji',
      method: 'Biuro archi',
    })
  })

  it('retains the original and renders every page while preserving orientation', async () => {
    const original = pdfFixture()
    const result = await prepareUploadedPdf(original)
    expect(result.pages).toBe(2)
    expect(await readDisplayFile(result.originalHash!, 'original')).toEqual(original)
    const preview = await readDisplayFile(result.hash, 'pdf')
    expect(preview).not.toEqual(original)
    const first = await sharp(await readDisplayFile(result.hash, 'page', 1)).metadata()
    const second = await sharp(await readDisplayFile(result.hash, 'page', 2)).metadata()
    expect(first.width).toBeLessThan(first.height)
    expect(second.width).toBeGreaterThan(second.height)
    const storageMode = (await stat(join(root, 'pdf', result.hash + '.pdf'))).mode & 0o777
    expect(storageMode).toBe(0o600)
    await expect(readDisplayFile(result.hash, 'page', 3)).rejects.toMatchObject({ status: 404 })
    await expect(readDisplayFile('../not-a-hash', 'original')).rejects.toMatchObject({ status: 404 })
  }, 20_000)

  it('rejects invalid uploads, unsupported forms and blank signature data', async () => {
    await expect(prepareUploadedPdf(Buffer.from('not pdf'))).rejects.toThrow('prawidłowy plik PDF')
    await expect(prepareUploadedPdf(Buffer.alloc(maxPdfBytes + 1))).rejects.toMatchObject({ status: 413 })
    await expect(prepareUploadedPdf(pdfFixture(true))).rejects.toThrow('statyczną kopię')
    await expect(validateSignature(await signature(true))).rejects.toThrow('pusty')
  })

  it('rejects encrypted and oversized-page-count PDFs before rendering', async () => {
    const source = join(temporary, 'original.pdf')
    const protectedPdf = join(temporary, 'protected.pdf')
    await writeFile(source, pdfFixture())
    execFileSync('qpdf', ['--encrypt', 'test-viewer', 'test-owner', '256', '--', source, protectedPdf])
    await expect(prepareUploadedPdf(await readFile(protectedPdf))).rejects.toThrow(/hasłem|zaszyfrowany/)
    const many = new jsPDF()
    for (let page = 1; page < 51; page += 1) many.addPage()
    await expect(prepareUploadedPdf(Buffer.from(many.output('arraybuffer')))).rejects.toThrow('50 stron')
  })

  it('keeps the original loan receipt stable and appends the visible legal statement on a new page', async () => {
    const receipt = await prepareLoanPdf(loan, 1)
    expect(receipt).toEqual(await prepareLoanPdf(loan, 1))
    expect(receipt.originalHash).toBeNull()
    await expect(prepareLoanPdf(loan, 4)).rejects.toMatchObject({ status: 404 })
    const ref = { ...receipt, id: 'doc-1', title: 'Wypożyczenie W/2026/021' }
    const signedHash = await finishDisplayPdf({
      ...ref,
      name: 'Żaneta Łącka',
      statement: 'Potwierdzam zmianę terminu zwrotu.',
      center: 'JAG',
      author: 'Anna Żurek',
      signedAt: now,
      signature: await validateSignature(await signature()),
    })
    const previewHash = await previewDownloadHash(ref)
    expect(new Set([receipt.hash, signedHash, previewHash]).size).toBe(3)
    const signedPath = join(temporary, 'signed.pdf')
    await writeFile(signedPath, await readDisplayFile(signedHash, 'pdf'))
    const report = execFileSync('pdfinfo', [signedPath], { encoding: 'utf8' })
    expect(Number(report.match(/^Pages:\s+(\d+)/m)?.[1])).toBe(receipt.pages + 1)
  }, 20_000)

  it('collects only old, unreferenced files', async () => {
    const kept = await prepareLoanPdf(loan, 0)
    const discarded = await prepareLoanPdf(loan, 2)
    const recent = await prepareLoanPdf(loan, 3)
    const old = new Date(Date.now() - 3 * 86400_000)
    for (const hash of [kept.hash, discarded.hash]) {
      await utimes(join(root, 'pdf', hash + '.pdf'), old, old)
      await utimes(join(root, 'pages', hash), old, old)
    }
    await cleanupDisplayFiles(async (hash) => hash === kept.hash, new Date())
    expect(await readdir(join(root, 'pages'))).toContain(kept.hash)
    expect(await readdir(join(root, 'pages'))).not.toContain(discarded.hash)
    expect(await readdir(join(root, 'pages'))).toContain(recent.hash)
    await expect(readDisplayFile(discarded.hash, 'pdf')).rejects.toMatchObject({ status: 404 })
  }, 20_000)
})
