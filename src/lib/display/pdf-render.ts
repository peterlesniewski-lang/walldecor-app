import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { jsPDF } from 'jspdf'
import sharp from 'sharp'
import { salons } from '@/lib/loans/model'
import type { receiptModel } from '@/lib/loans/receipt-model'
import { sha256 } from './file-store'

const left = 18
const width = 174
const ink = [29, 59, 49] as const
const muted = [76, 91, 83] as const
const paper = [246, 245, 239] as const

let fontBytes: Promise<Buffer> | undefined
const dateTime = new Intl.DateTimeFormat('pl-PL', {
  dateStyle: 'medium',
  timeStyle: 'long',
  timeZone: 'Europe/Warsaw',
})

function bytes(doc: jsPDF) {
  return Buffer.from(doc.output('arraybuffer'))
}

async function startDocument() {
  const fontPath = 'src/lib/installations/fonts/SplineSans-wght.ttf'
  fontBytes ??= readFile(join(process.cwd(), fontPath)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    // Next's standalone server changes cwd on startup. The runner also copies the fonts to /app/src.
    return readFile(join(process.cwd(), '..', '..', fontPath))
  })
  const font = await fontBytes
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true })
  doc.addFileToVFS('SplineSans.ttf', font.toString('base64'))
  doc.addFont('SplineSans.ttf', 'SplineSans', 'normal')
  doc.setFont('SplineSans', 'normal')
  return doc
}

function compose(doc: jsPDF, caption: string, title: string) {
  let y = 0

  function header() {
    doc.setFillColor(...ink)
    doc.rect(0, 0, 210, 41, 'F')
    doc.setFontSize(9).setTextColor(255, 255, 255).text(caption, left, 14)
    doc.setFontSize(20).text(title, left, 29)
    y = 54
  }

  function space(height: number) {
    if (y + height > 276) {
      doc.addPage()
      header()
    }
  }

  function text(value: string, size = 10, color: readonly [number, number, number] = ink) {
    doc.setFontSize(size).setTextColor(...color)
    const lineHeight = size * 0.48
    const lines: string[] = doc.splitTextToSize(value.replace(/[\u0000-\u0008\u000b-\u001f]/g, ' '), width)
    for (const line of lines) {
      space(lineHeight)
      doc
        .setFontSize(size)
        .setTextColor(...color)
        .text(line, left, y)
      y += lineHeight
    }
    y += 2
  }

  function section(value: string) {
    space(17)
    doc.setDrawColor(206, 211, 199).line(left, y + 2, left + width, y + 2)
    y += 9
    text(value, 9, muted)
  }

  async function signature(image: Uint8Array) {
    space(45)
    const dimensions = await sharp(image).metadata()
    const ratio = dimensions.width / dimensions.height
    const h = Math.min(35, 115 / ratio)
    const w = h * ratio
    doc.setFillColor(...paper).rect(left, y, 119, 39, 'F')
    doc.addImage(image, 'PNG', left + 2, y + 2, w, h, undefined, 'FAST')
    y += 43
  }

  function result() {
    const total = doc.getNumberOfPages()
    for (let page = 1; page <= total; page += 1) {
      doc
        .setPage(page)
        .setFontSize(8)
        .setTextColor(...muted)
      doc.text(`WallDecor  ·  ${page} / ${total}`, left + width, 289, { align: 'right' })
    }
    return bytes(doc)
  }

  header()
  return { text, section, signature, result }
}

function timestampForLoan(value: string) {
  const date = new Date(value + 'T12:00:00.000Z')
  return Number.isNaN(date.getTime()) ? new Date('2000-01-01T12:00:00.000Z') : date
}

export async function renderLoanPdf(receipt: ReturnType<typeof receiptModel>, stableId: string, day: string) {
  const doc = await startDocument()
  doc.setCreationDate(timestampForLoan(day))
  doc.setFileId(stableId.slice(0, 32))
  doc.setProperties({ title: receipt.title, subject: receipt.number, creator: 'WallDecor' })
  const pdf = compose(doc, 'WALLDECOR  /  ' + receipt.salon.toLocaleUpperCase('pl'), receipt.title)
  pdf.text(receipt.number, 15)
  if (receipt.office) pdf.text('Biuro · ' + receipt.office)
  pdf.text('Klient · ' + receipt.customer + (receipt.phone ? '  ·  tel. ' + receipt.phone : ''))
  pdf.text('Wydano · ' + receipt.issued + '  |  Termin zwrotu · ' + receipt.due)
  if (receipt.confirmed) pdf.text('Data potwierdzenia · ' + receipt.confirmed)
  if (receipt.previousDue) pdf.text('Poprzedni termin · ' + receipt.previousDue)
  if (receipt.items.length) {
    pdf.section(receipt.itemHeading)
    receipt.items.forEach((item, index) => pdf.text(index + 1 + '. ' + item.label))
  }
  if (receipt.remaining) pdf.text('U klienta po zwrocie · ' + receipt.remaining)
  pdf.section('Kaucja')
  pdf.text(`${receipt.depositLabel} · ${receipt.deposit}  |  ${receipt.method}`)
  if (receipt.refund) pdf.text('Zwrócono tym razem · ' + receipt.refund)
  if (receipt.balance) pdf.text('Pozostało do rozliczenia · ' + receipt.balance)
  pdf.text('Pracownik · ' + receipt.staff)
  return pdf.result()
}

export type SignedPdfInput = {
  hash: string
  pages: number
  title: string
  id: string
  name: string
  statement: string
  center: string
  author: string
  signedAt: Date
  signature: Uint8Array
}

export async function renderConfirmation(input: SignedPdfInput) {
  const doc = await startDocument()
  doc.setCreationDate(input.signedAt)
  doc.setProperties({ title: 'Potwierdzenie podpisu', creator: 'WallDecor' })
  const pdf = compose(doc, 'WALLDECOR  /  EKRAN KLIENTA', 'Potwierdzenie podpisu')
  pdf.text(input.title, 15)
  pdf.text('Identyfikator dokumentu · ' + input.id, 9)
  pdf.text('Liczba stron pokazanych klientowi · ' + input.pages, 9)
  pdf.text('SHA-256 · ' + input.hash, 8, muted)
  pdf.section('Oświadczenie')
  pdf.text(input.statement, 11)
  pdf.section('Podpis klienta')
  await pdf.signature(input.signature)
  pdf.text(input.name, 12)
  pdf.text('Data i godzina · ' + dateTime.format(input.signedAt), 10)
  pdf.text('Salon · ' + (salons[input.center] ?? input.center))
  pdf.text('Pracownik · ' + input.author)
  return pdf.result()
}

export async function renderPreviewCover(input: { hash: string; pages: number; title: string; id: string }) {
  const doc = await startDocument()
  doc.setProperties({ title: 'Kopia podglądowa', creator: 'WallDecor' })
  const pdf = compose(doc, 'WALLDECOR  /  EKRAN KLIENTA', 'Niepodpisana kopia podglądowa')
  pdf.text(input.title, 15)
  pdf.text('Identyfikator dokumentu · ' + input.id)
  pdf.text('Liczba stron dokumentu · ' + input.pages)
  pdf.text('SHA-256 · ' + input.hash, 8, muted)
  return pdf.result()
}

export function renderImagePage(image: Uint8Array, width: number, height: number) {
  const doc = new jsPDF({
    unit: 'pt',
    format: [width, height],
    orientation: width > height ? 'landscape' : 'portrait',
    compress: true,
  })
  doc.setCreationDate(new Date('2000-01-01T12:00:00.000Z'))
  doc.setFileId(sha256(image).slice(0, 32))
  doc.addImage(image, 'PNG', 0, 0, width, height, undefined, 'FAST')
  return bytes(doc)
}
