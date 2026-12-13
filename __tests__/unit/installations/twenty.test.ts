import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  session: vi.fn(), loadUser: vi.fn(),
}))
vi.mock('next-auth', () => ({ getServerSession: mocks.session }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: mocks.loadUser },
  },
}))
vi.mock('@/lib/installations/order-service', () => ({ getInstallationOrder: vi.fn() }))

import { POST as lookup } from '@/app/api/installations/twenty/lookup/route'
import { parseTwentyLink, twentyLink } from '@/components/installations/twenty-reference'

const personId = 'a1111111-1111-4111-8111-111111111111'
const taskId = 'a2222222-2222-4222-8222-222222222222'
const stageId = 'a3333333-3333-4333-8333-333333333333'
const reference = { externalSystem: 'TWENTY_ETAP' as const, externalId: stageId }
const orderReference = { externalSystem: 'TWENTY_ZLECENIE' as const, externalId: taskId }
const url = twentyLink(reference)
const request = (link = url) => new Request('https://app.example.test/', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }),
})
function remote(options: { kind?: string; phone?: string } = {}) {
  const origin = 'https://crm.walldecor.pl'
  const api = vi.fn(async (path: string, init: RequestInit) => {
    if (init.method !== 'GET') throw new Error('Read-only')
    if (path === origin + '/rest/etapy/' + stageId + '?depth=0') return Response.json({
      data: { etap: { id: stageId, rodzaj: options.kind ?? 'MONTAZ', zlecenieId: taskId } },
    })
    if (path === origin + '/rest/zlecenia/' + taskId + '?depth=0') return Response.json({
      data: { zlecenie: { id: taskId, klientId: personId } },
    })
    if (path === origin + '/rest/people/' + personId + '?depth=0') return Response.json({
      data: { person: {
        id: personId, name: { firstName: 'Test', lastName: 'Osoba' }, emails: { primaryEmail: 'test@example.test' },
        phones: { primaryPhoneCallingCode: '+48', primaryPhoneNumber: options.phone ?? '123456789' }, city: 'Warszawa',
        confidential: 'hidden',
      } },
    })
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', api)
  return { api }
}

describe('Twenty installation integration', () => {
  beforeEach(() => {
    vi.stubEnv('TWENTY_API_KEY', 'only-test-fixture')
    mocks.session.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } })
    mocks.loadUser.mockResolvedValue({ isActive: true, role: 'MANAGER' })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  it('only accepts fixed-origin CRM record URLs and discards query/fragment', () => {
    expect(parseTwentyLink(url + '/?x=y#section')).toEqual(reference)
    expect(parseTwentyLink(twentyLink(orderReference))).toEqual(orderReference)
    for (const value of [
      url.replace('https:', 'http:'), url.replace('.pl/', '.pl.example.test/'), url.replace('.pl/', '.pl@evil.example.test/'),
      url.replace('etap/', 'people/'), url.replace(stageId, 'not-an-id'), url + '/anything',
    ]) expect(parseTwentyLink(value)).toBeNull()
  })

  it('checks fresh rights, validates the URL and sends no CRM requests without configuration', async () => {
    const { api } = remote()
    mocks.loadUser.mockResolvedValueOnce({ role: 'ADMIN', isActive: false })
    expect((await lookup(request())).status).toBe(403)
    mocks.loadUser.mockResolvedValueOnce({ role: 'EMPLOYEE', isActive: true, employeeId: 'owner', employee: { active: true } })
    expect((await lookup(request())).status).toBe(403)
    expect((await lookup(request('https://example.test/'))).status).toBe(400)
    vi.stubEnv('TWENTY_API_KEY', '')
    expect((await lookup(request())).status).toBe(503)
    expect(api).not.toHaveBeenCalled()
  })

  it('follows exactly stage, parent and person, exposing only contact fields and no other data', async () => {
    const { api } = remote({ kind: 'POMIAR' })
    const response = await lookup(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(await response.json()).toEqual({ contact: {
      firstName: 'Test', lastName: 'Osoba', phone: '+48 123456789', email: 'test@example.test', city: 'Warszawa',
    } })
    expect(api).toHaveBeenCalledTimes(3)
    expect(api.mock.calls.every(([, init]) => init.redirect === 'error' && init.method === 'GET')).toBe(true)
  })

  it('refuses unrelated stages and upstream errors without disclosing response bodies', async () => {
    const { api } = remote({ kind: 'SZYCIE' })
    expect((await lookup(request())).status).toBe(422)
    expect(api).toHaveBeenCalledTimes(1)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('private response', { status: 500 })))
    expect(await (await lookup(request())).text()).not.toContain('private response')
  })


  it('uses only single-record reads for an order without a stage', async () => {
    const { api } = remote()
    const result = await lookup(request(twentyLink(orderReference)))
    expect(result.status).toBe(200)
    expect(api.mock.calls.map(([path]) => path)).toEqual([
      'https://crm.walldecor.pl/rest/zlecenia/' + taskId + '?depth=0',
      'https://crm.walldecor.pl/rest/people/' + personId + '?depth=0',
    ])
    expect(api.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true)
  })

  it('rejects invalid relation identifiers instead of sending a request to an arbitrary path', async () => {
    const { api } = remote()
    api.mockResolvedValueOnce(Response.json({ data: { etap: { id: stageId, rodzaj: 'MONTAZ', zlecenieId: '../people' } } }))
    expect((await lookup(request())).status).toBe(422)
    expect(api).toHaveBeenCalledOnce()
  })
})
