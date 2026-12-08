import { getServerSession } from 'next-auth'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { actor, LoanError } from '@/lib/loans/service'
import { asset, DisplayError, phone, staff, tablet } from './core'
import type { Asset, Download } from './contract'

const privateHeaders = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
}
class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}
const id = z.string().trim().min(1).max(128)
const number = z.number().int().min(0).max(2147483647)
const center = z.enum(['PUL', 'JAG'])
const action = { session: id, revision: number }
const station = { center, station: id }
const staffInput = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('panel'),
    center: center.optional(),
    search: z.string().max(200).optional(),
    offset: number.optional(),
  }),
  z.object({ op: z.literal('enable'), center, enabled: z.boolean() }),
  z.object({ op: z.literal('create'), center, name: z.string().trim().min(1).max(80) }),
  z.object({ op: z.literal('pair'), ...station, code: z.string().trim().min(1).max(32) }),
  z.object({ op: z.literal('disconnect'), ...station }),
  z.object({ op: z.literal('clear'), ...station }),
  z.object({ op: z.literal('loan'), center, loan: number.positive(), version: number }),
  z.object({
    op: z.literal('upload'),
    center,
    title: z.string().trim().min(1).max(200),
    purpose: z.enum(['preview', 'receipt', 'order']),
    loan: number.positive().optional(),
  }),
  z.object({ op: z.literal('send'), ...station, doc: id, mode: z.enum(['show', 'sign']) }),
  z.object({ op: z.literal('request'), ...station, ...action }),
  z.object({ op: z.literal('retry'), ...station, ...action }),
  z.object({ op: z.literal('qr'), ...station, doc: id }),
  z.object({ op: z.literal('revoke'), center, doc: id }),
])
const tabletInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('pairStart') }),
  z.object({ op: z.literal('poll') }),
  z.object({ op: z.literal('shown'), ...action }),
  z.object({ op: z.literal('extend'), ...action }),
  z.object({ op: z.literal('close'), ...action }),
  z.object({ op: z.literal('correct'), ...action }),
  z.object({ op: z.literal('refuse'), ...action }),
  z.object({ op: z.literal('retry'), ...action }),
  z.object({
    op: z.literal('sign'),
    ...action,
    signer: z.string().trim().min(1).max(160),
    signature: z
      .string()
      .max(1400000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/),
  }),
])
const phoneInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('redeem'), token: z.string().min(24).max(256) }),
  z.object({ op: z.literal('status') }),
])
const audienceSchema = z.enum(['staff', 'tablet', 'phone'])
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: privateHeaders })
function failure(e: unknown) {
  if (e instanceof RequestError || e instanceof DisplayError) return json({ error: e.message }, e.status)
  if (e instanceof LoanError) return json({ error: e.message }, 403)
  if (e instanceof z.ZodError || e instanceof SyntaxError)
    return json({ error: 'Sprawdź dane formularza i spróbuj ponownie.' }, 400)
  console.error('[Ekran klienta] Błąd obsługi żądania', e instanceof Error ? e.name : 'unknown')
  return json({ error: 'Operacja się nie powiodła. Sprawdź stan dokumentu przed ponowieniem.' }, 500)
}
function trustedOrigin(req: Request) {
  const configured = process.env.NEXTAUTH_URL
  if (!configured && process.env.NODE_ENV === 'production')
    throw new RequestError('Brak konfiguracji adresu aplikacji.', 503)
  const expected = new URL(configured || req.url).origin
  if (
    req.headers.get('origin') !== expected ||
    req.headers.get('x-display') !== '1' ||
    (req.headers.has('sec-fetch-site') && req.headers.get('sec-fetch-site') !== 'same-origin')
  )
    throw new RequestError('Niedozwolone źródło żądania.', 403)
}
// Per-process throttle for the single app container. Pairing and redemption also expire in the database.
const buckets = new Map<string, { until: number; count: number }>()
function limit(req: Request, group: string, max: number, identity?: string) {
  const now = Date.now()
  const key =
    group +
    ':' +
    (
      identity ||
      req.headers.get('x-real-ip') ||
      req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ||
      'local'
    ).slice(0, 128)
  let b = buckets.get(key)
  if (!b || b.until <= now) {
    if (buckets.size >= 4096) {
      for (const [k, v] of buckets) if (v.until <= now) buckets.delete(k)
    }
    if (buckets.size >= 4096) throw new RequestError('Spróbuj ponownie za minutę.', 429)
    b = { until: now + 60000, count: 0 }
    buckets.set(key, b)
  }
  if (++b.count > max) throw new RequestError('Zbyt wiele prób. Poczekaj minutę.', 429)
}
async function staffId() {
  const s = await getServerSession(authOptions)
  if (!s?.user.id || s.user.mustChangePassword) throw new RequestError('Zaloguj się ponownie.', 401)
  return s.user.id
}
function cookie(role: 'tablet' | 'phone') {
  const secure = process.env.NEXTAUTH_URL?.startsWith('https://') ?? process.env.NODE_ENV === 'production'
  return {
    name: (secure ? '__Secure-' : '') + 'wd-display-' + role,
    options: {
      secure,
      httpOnly: true,
      sameSite: 'strict' as const,
      path: '/api/display/' + role,
      maxAge: role === 'phone' ? 1800 : 60 * 60 * 24 * 180,
    },
  }
}
function credential(req: Request, role: 'tablet' | 'phone') {
  return new NextRequest(req.url, { headers: req.headers }).cookies.get(cookie(role).name)?.value
}
function deviceResponse(role: 'tablet' | 'phone', result: { data: unknown; token?: string }) {
  const response = json(result.data)
  if (result.token !== undefined) {
    const c = cookie(role)
    response.cookies.set(c.name, result.token, { ...c.options, maxAge: result.token ? c.options.maxAge : 0 })
  }
  return response
}
const MiB = 1024 * 1024
async function bounded(req: Request, max: number) {
  const tooBig = new RequestError('Za duży plik lub formularz. Limit PDF wynosi 20 MB.', 413)
  if (Number(req.headers.get('content-length')) > max) throw tooBig
  if (!req.body) throw new RequestError('Brak danych.')
  const reader = req.body.getReader(),
    chunks: Buffer[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > max) {
        await reader.cancel()
        throw tooBig
      }
      chunks.push(Buffer.from(value))
    }
  } catch (error) {
    // Navigation and backgrounding cancel outstanding polls before their bodies arrive.
    if (req.signal.aborted || (error as NodeJS.ErrnoException)?.code === 'ECONNRESET')
      throw new RequestError('Przerwano przesyłanie danych.', 400)
    throw error
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, size)
}
async function input(req: Request, allowUpload: boolean) {
  const type = req.headers.get('content-type') || ''
  if (/^application\/json(?:;|$)/i.test(type))
    return { data: JSON.parse((await bounded(req, 2 * MiB)).toString('utf8')) as unknown, file: undefined }
  if (!allowUpload || !/^multipart\/form-data;/i.test(type))
    throw new RequestError('Nieobsługiwany format.', 415)
  const bytes = await bounded(req, 20 * MiB + 65536)
  const form = await new Response(new Uint8Array(bytes), { headers: { 'content-type': type } })
    .formData()
    .catch(() => {
      throw new RequestError('Nie udało się odczytać pliku.')
    })
  const raw = form.get('command'),
    file = form.get('file')
  if (
    typeof raw !== 'string' ||
    raw.length > 4096 ||
    !file ||
    typeof file === 'string' ||
    !file.size ||
    file.size > 20 * MiB ||
    Array.from(form.keys()).length !== 2
  )
    throw new RequestError('Wybierz jeden PDF do 20 MB.')
  return { data: JSON.parse(raw) as unknown, file: new Uint8Array(await file.arrayBuffer()) }
}
export async function command(req: Request, audience: string) {
  try {
    trustedOrigin(req)
    const role = audienceSchema.parse(audience)
    limit(req, role, 600)
    if (role === 'staff') {
      const user = await staffId()
      if (req.headers.get('content-type')?.toLowerCase().startsWith('multipart/')) {
        limit(req, 'upload', 12, user)
        await actor(prisma, user)
      }
      const { data, file } = await input(req, true)
      const cmd = staffInput.parse(data)
      if ((cmd.op === 'upload') !== !!file) throw new RequestError('Dołącz plik PDF.')
      if (cmd.op === 'pair') limit(req, 'pair', 10, user)
      return json(await staff(prisma, user, cmd, file))
    }
    const { data } = await input(req, false)
    const token = credential(req, role)
    if (role === 'tablet') {
      const cmd = tabletInput.parse(data)
      if (cmd.op === 'pairStart') limit(req, 'start', 15)
      if (cmd.op === 'sign') limit(req, 'sign', 30)
      return deviceResponse(role, await tablet(prisma, token, cmd))
    }
    const cmd = phoneInput.parse(data)
    if (cmd.op === 'redeem') limit(req, 'redeem', 30)
    return deviceResponse(role, await phone(prisma, token, cmd))
  } catch (e) {
    return failure(e)
  }
}
function fileResponse(req: Request, file: Download, inline = false) {
  const size = file.bytes.length
  const headers = new Headers(privateHeaders)
  headers.set('Content-Type', file.mime)
  headers.set('Accept-Ranges', 'bytes')
  if (file.mime === 'application/pdf') {
    if (inline) headers.set('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'none'")
    const safe = file.name.replace(/[^\p{L}\p{N}_. -]/gu, '_').slice(0, 180)
    headers.set(
      'Content-Disposition',
      (inline ? 'inline' : 'attachment') +
        '; filename="WallDecor.pdf"; filename*=UTF-8\'\'' +
        encodeURIComponent(safe.endsWith('.pdf') ? safe : safe + '.pdf'),
    )
  }
  let from = 0,
    to = size - 1,
    status = 200
  const range = req.headers.get('range')
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (m) {
      from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
      to = m[1] && m[2] ? Math.min(to, Number(m[2])) : to
    }
    if (!m || from > to || from >= size || !Number.isSafeInteger(from)) {
      headers.set('Content-Range', 'bytes */' + size)
      return new Response(null, { status: 416, headers })
    }
    status = 206
    headers.set('Content-Range', 'bytes ' + from + '-' + to + '/' + size)
  }
  headers.set('Content-Length', String(to - from + 1))
  return new Response(new Uint8Array(file.bytes.subarray(from, to + 1)), { status, headers })
}
export async function download(req: Request, audience: string) {
  try {
    const role = audienceSchema.parse(audience)
    if (
      req.headers.has('sec-fetch-site') &&
      !['same-origin', 'none'].includes(req.headers.get('sec-fetch-site')!)
    )
      throw new RequestError('Niedozwolone źródło.', 403)
    limit(req, 'file', 600)
    const token = role === 'staff' ? await staffId() : credential(req, role)
    if (!token) throw new RequestError('Brak dostępu do pliku.', 401)
    const q = new URL(req.url).searchParams
    let a: Asset | undefined
    if (role !== 'phone') {
      const kind = z.enum(['pdf', 'original', 'page']).parse(q.get('kind'))
      if (role === 'tablet' && kind !== 'page')
        throw new RequestError('Tablet wyświetla tylko strony dokumentu.', 403)
      a = {
        kind,
        doc: id.parse(q.get('doc')),
        page: kind === 'page' ? z.coerce.number().int().min(1).max(500).parse(q.get('page')) : undefined,
      }
    }
    return fileResponse(
      req,
      await asset(prisma, role, token, a),
      role === 'staff' && a?.kind === 'pdf' && q.get('view') === 'print',
    )
  } catch (e) {
    return failure(e)
  }
}
