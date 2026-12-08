import { test, expect, type Page } from '@playwright/test'
import { PrismaClient } from '@/generated/prisma'
import { jsPDF } from 'jspdf'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import jsQR from 'jsqr'
import sharp from 'sharp'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
test('salon, tablet i telefon obsługują wypożyczenie i kolejny PDF w oddzielnych sesjach', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(180000)
  page.setDefaultTimeout(25000)
  const db = new PrismaClient()
  const tablet = await browser.newPage({ baseURL, viewport: { width: 1024, height: 768 }, hasTouch: true })
  const phone = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } })
  const serverFailures: string[] = []
  for (const client of [page, tablet, phone]) {
    client.on('response', response => {
      if (response.status() >= 500) serverFailures.push(new URL(response.url()).pathname)
    })
  }
  page.on('dialog', (d) => d.accept())
  tablet.on('dialog', (d) => d.accept())
  tablet.setDefaultTimeout(25000)
  phone.setDefaultTimeout(25000)
  try {
    expect(
      (await db.displaySalon.findMany({ where: { enabled: true } })).map((x) => x.centerId).sort(),
    ).toEqual(['JAG', 'PUL'])
    await db.costCenter.upsert({ where: { id: 'PUL' }, create: { id: 'PUL', name: 'Puławska' }, update: {} })
    const loan = await db.sampleLoan.create({
      data: {
        centerId: 'PUL',
        customer: 'Klient Testowy',
        phone: '000000000',
        issued: '2026-12-08',
        originalDue: '2026-12-11',
        deposit: 40000,
        method: 'Karta',
        actorId: 'test',
        staff: 'Test',
        items: { create: { name: 'Wzornik testowy' } },
      },
    })
    await page.goto('/login')
    await page.locator('[name=username]').fill(process.env.ADMIN_USERNAME!)
    await page.locator('[name=password]').fill(process.env.ADMIN_PASSWORD!)
    await page.locator('button[type=submit]').first().click()
    await page.waitForURL((u) => !u.pathname.startsWith('/login'))
    await page.goto('/ekran-klienta?salon=PUL')
    await page.getByText('Dodaj stanowisko', { exact: true }).click()
    await page.getByLabel('Nazwa stanowiska').fill('Lada testowa')
    await button(page, 'Dodaj').click()
    await tablet.goto('/ekran')
    await button(tablet, 'Wygeneruj kod parowania').click()
    await page.getByText('Połącz tablet', { exact: true }).click()
    await page.getByLabel('Kod z tabletu').fill(await tablet.getByLabel('Kod parowania').innerText())
    await button(page, 'Połącz przy tej ladzie').click()
    await expect(tablet.getByText('Witamy w salonie')).toBeVisible({ timeout: 20000 })
    for (const i of [1, 2]) {
      if (i === 1) {
        await page.goto('/wyp?salon=PUL')
        await page.getByRole('button', { name: /Klient Testowy/ }).click()
        const link = page.getByRole('link', { name: 'Do podpisu' })
        await expect(link).toHaveAttribute(
          'href',
          '/ekran-klienta?salon=PUL&loan=' + loan.id + '&version=0&action=sign',
        )
        await link.click()
      } else {
        await page.goto('/ekran-klienta?salon=PUL')
        await button(page, 'Nowy PDF').click()
        const pdf = new jsPDF()
        pdf.text('Pierwsza strona', 20, 30)
        // A valid uncompressed content stream above Next's default 10 MiB proxy limit.
        const stream = pdf.internal as typeof pdf.internal & { write(content: string): void }
        stream.write(('%' + 'x'.repeat(1022) + '\n').repeat(11 * 1024))
        pdf.addPage()
        pdf.text('Druga strona', 20, 30)
        await page
          .getByLabel('Wybierz PDF')
          .setInputFiles({
            name: 'Test.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdf.output('arraybuffer')),
          })
        await page.getByLabel('Cel prezentacji').selectOption('order')
        await button(page, 'Przygotuj podgląd').click()
        await button(page, 'Pokaż klientowi').click()
        await button(tablet, 'Następna strona').click()
      }
      await button(page, 'Poproś o podpis').click()
      const signer = 'Test Podpisu ' + (i === 1 ? 'Pierwszy' : 'Drugi')
      await tablet.getByLabel('Imię i nazwisko podpisującego').fill(signer)
      await tablet.screenshot({ path: info.outputPath('tablet' + i + '.png'), fullPage: true })
      await page.screenshot({ path: info.outputPath('staff' + i + '.png'), fullPage: true })
      const pad = tablet.locator('canvas')
      await pad.scrollIntoViewIfNeeded()
      const box = (await pad.boundingBox())!
      const move = (x: number, y: number) =>
        tablet.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 10 })
      await move(0.2, 0.6)
      await tablet.mouse.down()
      await move(0.4, 0.1)
      await move(0.35, 0.8)
      await move(0.7, 0.4)
      await tablet.mouse.up()
      await button(tablet, 'Podpisz i potwierdź').click({ timeout: 12000 })
      const qr = tablet.getByAltText('Kod QR do pobrania PDF')
      await expect(qr).toBeVisible({ timeout: 25000 })
      const png = await qr.screenshot({ path: info.outputPath('qr' + i + '.png') })
      const poll = await tablet.request.post('/api/display/tablet', {
        headers: { Origin: baseURL!, 'X-Display': '1' },
        data: { op: 'poll' },
      })
      const active = (await poll.json()).active
      const url = baseURL + '/odbior#' + active.grant.token
      const { data, info: dimensions } = await sharp(png)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      expect(jsQR(new Uint8ClampedArray(data), dimensions.width, dimensions.height)?.data === url).toBe(true)
      await phone.goto(url)
      const pending = phone.waitForEvent('download')
      await button(phone, 'Pobierz dokument').click()
      const bytes = await readFile(await (await pending).path())
      expect(new URL(phone.url()).hash).toBe('')
      const signed = await db.documentConfirmation.findFirstOrThrow({ where: { signer } })
      expect(signed.signature).toBeNull()
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(signed.signedHash)
      const again = await page.request.post('/api/display/phone', {
        headers: { Origin: baseURL!, 'X-Display': '1' },
        data: { op: 'redeem', token: active.grant.token },
      })
      expect(again.ok()).toBe(false)
      const file = '/api/display/staff/file?kind=pdf&view=print&doc=' + active.doc.id
      const printed = await page.request.get(file)
      expect(printed.headers()['content-disposition']).toMatch(/^inline/)
      expect(printed.headers()['cache-control']).toContain('no-store')
      expect((await printed.body()).equals(bytes)).toBe(true)
      expect((await tablet.request.get(file, { maxRedirects: 0 })).ok()).toBe(false)
      await button(page, 'Wyczyść ekran').click()
      await expect(tablet.getByText('Witamy w salonie')).toBeVisible({ timeout: 15000 })
      expect(
        (await tablet.request.get('/api/display/tablet/file?kind=page&page=1&doc=' + active.doc.id)).ok(),
      ).toBe(false)
    }
    expect(serverFailures).toEqual([])
  } finally {
    await db.$disconnect()
    await tablet.close()
    await phone.close()
  }
})
