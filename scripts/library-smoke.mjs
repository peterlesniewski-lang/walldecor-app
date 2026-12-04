// Run after npm run build. Only a temporary SQLite file and an isolated local server are used.
import { chromium } from '@playwright/test'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import prismaPackage from '../src/generated/prisma/index.js'

const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
socket.close()
const url = 'http://127.0.0.1:' + port
const dir = mkdtempSync(join(tmpdir(), 'wd-library-ui-')),
  file = join(dir, 'test.db')
const env = {
  ...process.env,
  DATABASE_URL: 'file:' + file,
  NEXTAUTH_URL: url,
  NEXTAUTH_SECRET: randomUUID(),
  KSEF_AUTO_SYNC: 'off',
  PAYROLL_AUTO_CARRYOVER: 'off',
  SUBIEKT_BRIDGE_AUTO_SYNC: 'off',
  LIBRARY_SHOP_SYNC: 'off',
  LIBRARY_IDOSELL_DOMAIN: '',
  LIBRARY_IDOSELL_KEY: '',
}
const db = new prismaPackage.PrismaClient({ datasourceUrl: env.DATABASE_URL })
let app, browser
try {
  writeFileSync(file, '')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env })
  const password = randomUUID()
  await db.user.create({
    data: {
      name: 'Test biblioteki',
      username: 'librarytest',
      email: 'library@example.invalid',
      role: 'ADMIN',
      passwordHash: bcrypt.hashSync(password, 10),
      mustChangePassword: false,
    },
  })
  for (const id of ['PUL', 'JAG']) await db.costCenter.create({ data: { id, name: id } })
  app = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
    { env, stdio: 'inherit' },
  )
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(url + '/login')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await new Promise((r) => setTimeout(r, 200))
  }
  browser = await chromium.launch()
  const p = await browser.newPage({ baseURL: url })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('dialog', (d) => d.accept())
  const btn = (name) => p.getByRole('button', { name, exact: true }),
    link = (name) => p.getByRole('link', { name, exact: true }),
    field = (n) => p.locator('[name="' + n + '"]')
  await p.goto('/login')
  await field('username').fill('librarytest')
  await field('password').fill(password)
  await btn('Zaloguj się').click()
  await p.waitForURL('**/dashboard')
  await p.goto('/biblioteka?view=import')
  const h = Array(24).fill('')
  Object.assign(h, {
    0: 'Nazwa',
    1: 'Puławska',
    2: 'Jagiellońska',
    6: 'dodany na stronę',
    19: 'AUDYT MENU item_id',
    23: 'AUTO producent',
  })
  const input = {
    tapety: [h, ['Test Lanai', 'TAK x 2', 'NIE']],
    tasks: [['źródłowy wiersz', 'nazwa wzornika']],
  }
  await p
    .locator('input[type=file]')
    .setInputFiles({
      name: 'test.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(input)),
    })
  await btn('Sprawdź import').click()
  await btn('Zatwierdź import').waitFor()
  assert.equal(await db.libraryCopy.count(), 0)
  await btn('Zatwierdź import').click()
  await p.getByText('Zapisano import').waitFor()
  assert.equal(await db.libraryCopy.count(), 2)
  await link('Kolekcje').click()
  await link('Test Lanai').click()
  for (let i = 0; i < 2; i++) {
    const form = p
      .locator('form')
      .filter({ has: btn('Zapisz stan') })
      .nth(i)
    await form.locator('select[name=status]').selectOption('ready')
    await form.getByRole('button').click()
    await form.getByText('Zapisano.').waitFor()
  }
  await field('tags').fill('japandi')
  await btn('Zapisz kartę').click()
  await p.getByText('japandi', { exact: true }).waitFor()
  const card = p.url()
  await link('Uruchom wypożyczenia').click()
  await field('confirm').check()
  await btn('Przełącz salon Puławska').click()
  await p.getByText('Puławska · aktywne').waitFor()
  await p.goto(card)
  await link('Wypożycz').first().click()
  await p.getByLabel('Szukaj egzemplarza').fill('japandi')
  await p.getByRole('button', { name: /Test Lanai.*Dodaj/ }).click()
  await field('customer').fill('Test biblioteki')
  await field('phone').fill('000000000')
  await field('deposit').fill('400')
  await field('method').selectOption('Karta')
  await btn('Zapisz').click()
  await btn('Przyjmij zwrot').waitFor()
  await p.evaluate(() => {
    window.print = () => {
      document.documentElement.dataset.printed = 'yes'
    }
  })
  await btn('Drukuj wydanie').click()
  await p.locator('html[data-printed=yes]').waitFor()
  assert.ok((await p.pdf({ format: 'A4' })).length > 5000)
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  for (let remaining = 1; remaining >= 0; remaining--) {
    await btn('Przyjmij zwrot').click()
    await field('item').first().check()
    if (!remaining) {
      await btn('Wpisz całe saldo').click()
      await field('method').selectOption('Karta')
    }
    await btn('Zapisz').click()
    await p.locator('dialog').waitFor({ state: 'hidden' })
    assert.equal(await db.sampleLoanItem.count({ where: { returnedAtVersion: null } }), remaining)
  }
  assert.equal((await db.sampleLoanEvent.aggregate({ _sum: { refund: true } }))._sum.refund, 40000)
  await p.goto(card)
  assert.equal(await link('Wypożycz').count(), 2)
  assert.deepEqual(errors, [])
  console.log('OK · import, spis, tag, dwie sztuki, wydruk, częściowy zwrot i kaucja')
} finally {
  await browser?.close()
  if (app && app.exitCode === null) {
    app.kill('SIGTERM')
    await once(app, 'exit')
  }
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
}
