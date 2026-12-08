// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { command, download } from '@/lib/display/http'
import { requiresProxySession } from '@/proxy'
const f = vi.hoisted(() => ({
  staff: vi.fn(),
  tablet: vi.fn(),
  phone: vi.fn(),
  asset: vi.fn(),
  session: vi.fn(),
}))
vi.mock('@/lib/display/core', () => ({
  ...f,
  DisplayError: class extends Error {
    status = 403
  },
}))
vi.mock('next-auth', () => ({ getServerSession: f.session }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/loans/service', () => ({ actor: vi.fn(), LoanError: class extends Error {} }))
const origin = 'https://app.example.test'
function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(origin + '/api/display/tablet', {
    method: 'POST',
    headers: { origin, 'x-display': '1', 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}
beforeEach(() => {
  vi.stubEnv('NEXTAUTH_URL', origin)
  vi.clearAllMocks()
  f.session.mockResolvedValue(null)
})
afterEach(() => vi.unstubAllEnvs())
it('only exempts exact device and phone routes and keeps staff behind login', () => {
  for (const p of ['/ekran', '/odbior', '/api/display/phone', '/api/display/tablet/file'])
    expect(requiresProxySession(p)).toBe(false)
  for (const p of [
    '/ekran-klienta',
    '/ekran/private',
    '/odbiorX',
    '/api/display/staff',
    '/api/display/staff/file',
    '/api/display/tablet/other',
  ])
    expect(requiresProxySession(p)).toBe(true)
})
it('denies cross-origin, missing marker, incorrect command and oversized body before state changes', async () => {
  expect(
    (
      await command(
        post({ op: 'poll' }, { origin: 'https://evil.test', 'x-forwarded-host': 'evil.test' }),
        'tablet',
      )
    ).status,
  ).toBe(403)
  expect((await command(post({ op: 'poll' }, { 'x-display': '' }), 'tablet')).status).toBe(403)
  expect((await command(post({ op: 'enable' }), 'tablet')).status).toBe(400)
  expect((await command(post('x'.repeat(2100000)), 'tablet')).status).toBe(413)
  expect(f.tablet).not.toHaveBeenCalled()
  expect((await command(post({ op: 'panel' }), 'staff')).status).toBe(401)
  expect(f.staff).not.toHaveBeenCalled()
})
it('keeps bearer credentials in separate secure cookies, outside JSON and caches', async () => {
  f.tablet.mockResolvedValue({ token: 'device-private', data: { paired: true } })
  const r = await command(post({ op: 'poll' }), 'tablet')
  expect(await r.json()).toEqual({ paired: true })
  expect(r.headers.get('cache-control')).toContain('no-store')
  for (const part of ['HttpOnly', 'Secure', 'SameSite=strict', 'Path=/api/display/tablet'])
    expect(r.headers.get('set-cookie')?.toLowerCase()).toContain(part.toLowerCase())
  f.phone.mockResolvedValue({ token: 'phone-private', data: { ready: false } })
  const second = await command(
    post({ op: 'status' }, { cookie: '__Secure-wd-display-tablet=device-private' }),
    'phone',
  )
  expect(second.headers.get('set-cookie')).toContain('Path=/api/display/phone')
  expect(f.phone.mock.calls[0][1]).toBeUndefined()
})
it('only serves static pages to tablets and binds phone downloads to the cookie, even for byte ranges', async () => {
  const get = (range: string) =>
    new Request(origin + '/api/display/phone/file?doc=someone-else&kind=original', {
      headers: { cookie: '__Secure-wd-display-phone=phone; __Secure-wd-display-tablet=tablet', range },
    })
  expect((await download(get('bytes=0-1'), 'tablet')).status).toBe(403)
  expect(f.asset).not.toHaveBeenCalled()
  f.asset.mockResolvedValue({
    bytes: new Uint8Array([0, 1, 2, 3]),
    mime: 'application/pdf',
    name: 'Zażółć.pdf',
  })
  const r = await download(get('bytes=1-2'), 'phone')
  expect(f.asset.mock.calls[0].slice(1)).toEqual(['phone', 'phone', undefined])
  expect(r.status).toBe(206)
  expect(r.headers.get('content-range')).toBe('bytes 1-2/4')
  expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([1, 2])
  expect((await download(get('bytes=99-'), 'phone')).status).toBe(416)
})
it('requires a separate authenticated upload and forwards exactly one bounded PDF', async () => {
  f.session.mockResolvedValue({ user: { id: 'u' } })
  f.staff.mockResolvedValue({ id: 'doc' })
  const body = new FormData()
  body.set('command', JSON.stringify({ op: 'upload', center: 'JAG', title: 'Zamówienie', purpose: 'order' }))
  body.set('file', new Blob(['%PDF-fixture'], { type: 'application/pdf' }), 'test.pdf')
  const send = () =>
    command(
      new Request(origin + '/api/display/staff', {
        method: 'POST',
        headers: { origin, 'x-display': '1' },
        body,
      }),
      'staff',
    )
  expect((await send()).status).toBe(200)
  expect(f.staff.mock.calls[0][1]).toBe('u')
  expect(new TextDecoder().decode(f.staff.mock.calls[0][3])).toBe('%PDF-fixture')
  body.append('file', 'second')
  expect((await send()).status).toBe(400)
  expect(f.staff).toHaveBeenCalledTimes(1)
})
