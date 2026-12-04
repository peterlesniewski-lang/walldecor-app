// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, afterAll, afterEach, it, expect, vi } from 'vitest'
import { PrismaClient } from '@/generated/prisma'
import { claim, decide, getShop, sync } from '@/lib/library/shop-service'
import { products, publicCard } from '@/lib/library/shop-api'
import { applyRules, validatedRules, derive, readShop, suggestions } from '@/lib/library/shop-model'
const dir = mkdtempSync(join(tmpdir(), 'library-shop-')),
  file = join(dir, 'test.db'),
  url = 'file:' + file
const db = new PrismaClient({ datasources: { db: { url } } })
beforeAll(() => {
  writeFileSync(file, '')
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
  })
  vi.stubEnv('LIBRARY_IDOSELL_DOMAIN', 'shop.example')
  vi.stubEnv('LIBRARY_IDOSELL_KEY', 'test')
}, 60000)
afterEach(() => vi.unstubAllGlobals())
afterAll(async () => {
  vi.unstubAllEnvs()
  await db.$disconnect()
  rmSync(dir, { recursive: true, force: true })
})
const pol = { langId: 'pol' }
const raw = {
  productId: 101,
  productDisplayedCode: 'A',
  producerName: 'Marka',
  productIsVisible: 'y',
  productMenu: [{ shopId: 1, menuId: 1, menuItemId: 7 }],
  productDescriptionsLangData: [{ ...pol, productName: 'Wzór A' }],
  productParameters: [
    {
      parameterId: 4,
      parameterDescriptionsLangData: [{ ...pol, parameterName: 'Styl' }],
      parameterValues: ['Japandi', 'Vintage'].map((parameterValueName, i) => ({
        parameterValueId: i + 1,
        parameterValueDescriptionsLangData: [{ ...pol, parameterValueName }],
      })),
    },
  ],
}
const page = (results: unknown[], resultsPage = 0, resultsNumberAll = results.length) =>
  Response.json({ resultsPage, resultsNumberAll, results })
const canonical = '<link rel="canonical" href="https://walldecor.pl/pl/products/produkt-101.html">'
it('rejects a category redirect and a canonical of a different variant', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 301, headers: { location: '/pl/menu/marka-7.html' } }),
      )
      .mockResolvedValueOnce(new Response(canonical))
      .mockResolvedValueOnce(new Response(canonical.replace('101', '102'))),
  )
  expect(await publicCard(101)).toBe('')
  expect(await publicCard(101)).toBe('')
})
it('checks all pages and scopes menu, language and samples', async () => {
  const f = vi
    .fn()
    .mockResolvedValueOnce(page([raw], 0, 3))
    .mockResolvedValueOnce(
      page(
        [
          { ...raw, productId: 102, productMenu: [{ shopId: 2, menuId: 1, menuItemId: 7 }] },
          { ...raw, productId: 103, productDescriptionsLangData: [{ ...pol, productName: 'Próbka A' }] },
        ],
        1,
        3,
      ),
    )
  vi.stubGlobal('fetch', f)
  expect((await products([7])).map((p) => p.id)).toEqual([101])
  expect(JSON.parse(f.mock.calls[1][1].body).params.resultsPage).toBe(1)
})
it('publishes atomically per collection, preserves decisions and manual tags, allows manual retries and enforces the weekly lock', async () => {
  let broken = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('/menu/menu?'))
      return Response.json({ result: [{ item_id: 7, lang_data: [{ lang_id: 'pol', name: 'Album 7' }] }] })
    if (url.includes('/products/search')) return broken ? page([raw], 0, 2) : page([raw])
    expect(init.headers).toBeUndefined()
    return new Response(canonical)
  })
  const row = await db.libraryCollection.create({ data: { name: 'Album 7', tags: 'ręczne' } })
  const id = row.id
  const token = await claim(db, false, false)
  expect(await claim(db, true, true)).toBeNull()
  await sync(db, token!, 'admin', {
    id,
    revision: row.updatedAt.toISOString(),
    mapping: { nodes: [7], exclude: [], expected: ['A', 'B'] },
  })
  const item = (await getShop(db, id)).collection!
  expect(item.data.pending).toBe(2)
  const [a, b] = suggestions(item.data)
  await decide(db, id, item.revision, 'admin', [
    { key: a.key, state: 'accept', tag: 'japandi' },
    { key: b.key, state: 'reject', tag: 'vintage' },
  ])
  await expect(decide(db, id, item.revision, 'admin', [])).rejects.toThrow(/zmieniła/)
  broken = true
  await sync(db, (await claim(db, true, true))!, 'scheduler')
  const stale = await db.libraryCollection.findUniqueOrThrow({ where: { id } })
  expect(stale.webStatus).toBe('PARTIAL')
  expect(stale.tags).toBe('ręczne')
  expect(stale.searchText).toContain('japandi')
  expect(stale.searchText).not.toContain('vintage')
  expect(readShop(stale.shopData).error).toMatch(/Niespójne/)
  expect(await claim(db, true, true)).toBeNull()
  broken = false
  await sync(db, (await claim(db, false, true))!, 'admin')
  expect(await claim(db, true, true)).toBeNull()
  const fresh = (await getShop(db, id)).collection!.data
  expect(fresh.error).toBe('')
  expect(fresh.pending).toBe(0)
  expect(fresh.decisions[b.key].state).toBe('reject')
  expect(fresh.missing).toEqual(['B'])
  fresh.products[0].parameters = []
  const stock = { pulVerified: false, jagVerified: false, copies: [{ centerId: 'PUL', status: 'ready' }] }
  expect(derive(fresh, stock).searchText).not.toContain('japandi')
  expect(fresh.pending).toBe(1)
  expect(fresh.mismatch).toBe(true)
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7 * 86400000 + 1000)
  try {
    expect(await claim(db, true, true)).toBeTruthy()
  } finally {
    now.mockRestore()
  }
  fresh.products[0].visibility = 'hidden'
  expect(derive(fresh, stock).webStatus).toBe('REVIEW')
  fresh.expected = ['A']
  expect(derive(fresh, stock).webStatus).toBe('ABSENT')
})
it('does not infer absence from an empty menu', () => {
  expect(derive(readShop(''), { copies: [], pulVerified: false, jagVerified: false }).webStatus).toBe(
    'REVIEW',
  )
})

it('follows a different valid canonical slug even after HTTP 200', async () => {
  const html = canonical.replace('produkt-101', 'tapeta-101')
  const f = vi.fn().mockResolvedValueOnce(new Response(html)).mockResolvedValueOnce(new Response(html))
  vi.stubGlobal('fetch', f)
  expect(await publicCard(101)).toBe('https://walldecor.pl/pl/products/tapeta-101.html')
  expect(f).toHaveBeenCalledTimes(2)
})
it('requires opt-in, 100 unique human reviews and 95% exact agreement per rule, and respects rejections and undo', async () => {
  vi.stubGlobal('fetch', async () => page([raw]))
  const [p] = await products([7])
  const data = readShop('')
  for (let i = 0; i < 101; i++) data.products.push({ ...p, id: i + 1 })
  for (const e of suggestions(data)) {
    if (e.product === 101 || e.source.value !== 1) continue
    data.decisions[e.key] = {
      state: e.product <= 95 ? 'accept' : 'reject',
      tag: 'japandi',
      at: '',
      by: 'editor',
    }
  }
  expect(validatedRules([data], '').size).toBe(0)
  expect(validatedRules([data], '4=2').size).toBe(0)
  const rules = validatedRules([data, data], '4=1')
  expect(rules.size).toBe(1)
  expect(applyRules(data, rules)).toHaveLength(1)
  const a = suggestions(data).find((e) => e.product === 101 && e.source.value === 1)!
  expect(a.decision?.automatic).toEqual({ correct: 95, total: 100, version: 1 })
  const first = suggestions(data)[0]
  data.decisions[first.key].state = 'reject'
  expect(validatedRules([data], '4=1').size).toBe(0)
  delete data.decisions[first.key]
  expect(validatedRules([data, data], '4=1').size).toBe(0)
  data.manualOnly = [first.key]
  expect(applyRules(data, rules)).toHaveLength(0)
})

it('reads only the selected page through Studio and never falls back to the shop on error', async () => {
  const token = 'x'.repeat(64)
  vi.stubEnv('LIBRARY_STUDIO_TOKEN', token)
  try {
    const fetcher = vi.fn().mockResolvedValue(new Response('', { status: 401 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(products([1146])).rejects.toThrow('Studio zwrócił HTTP 401')
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('https://pro.walldecor.pl/api/library/read')
    expect(init.redirect).toBe('manual')
    expect(init.headers).toEqual({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body)).toEqual({ kind: 'products', page: 0, nodes: [1146] })
  } finally {
    vi.stubEnv('LIBRARY_STUDIO_TOKEN', undefined)
  }
})

it('respects the storefront cooldown across retries and redirects', async () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(Date.now() + 3600000)
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '90' } }))
      .mockResolvedValueOnce(
        new Response(null, { status: 301, headers: { location: '/pl/products/produkt-101.html' } }),
      )
      .mockResolvedValueOnce(new Response(canonical))
    vi.stubGlobal('fetch', fetcher)
    const result = publicCard(101)
    await vi.advanceTimersByTimeAsync(89999)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetcher).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(await result).toBe('https://walldecor.pl/pl/products/produkt-101.html')
  } finally {
    vi.useRealTimers()
    vi.resetModules()
  }
})

it('keeps first product evidence under a long limit and protects existing snapshots on retry', async () => {
  vi.resetModules()
  const service = await import('@/lib/library/shop-service')
  await db.librarySync.deleteMany()
  let productId = 101
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/menu/menu?'))
      return Response.json({ result: [{ item_id: 7, lang_data: [{ lang_id: 'pol', name: 'Album' }] }] })
    if (url.includes('/products/search')) return page([{ ...raw, productId }])
    return new Response(null, { status: 429, headers: { 'retry-after': '600' } })
  })
  const row = await db.libraryCollection.create({ data: { name: 'Limited album' } })
  const run = async () => {
    const current = await db.libraryCollection.findUniqueOrThrow({ where: { id: row.id } })
    await service.sync(db, (await service.claim(db, false, false))!, 'admin', {
      id: row.id,
      revision: current.updatedAt.toISOString(),
      mapping: { nodes: [7], exclude: [], expected: [] },
    })
    return db.libraryCollection.findUniqueOrThrow({ where: { id: row.id } })
  }
  const first = await run()
  expect(first.webStatus).toBe('REVIEW')
  expect(readShop(first.shopData).error).toContain('Widoczność')
  expect(readShop(first.shopData).products[0].id).toBe(101)
  productId = 102
  expect(readShop((await run()).shopData).products[0].id).toBe(101)
})

it('links only verified products, leaves conflicts for review and preserves the weekly date and human decisions', async () => {
  const service = await import('@/lib/library/shop-service')
  await db.librarySync.deleteMany()
  const prior = '2026-12-01T12:00:00.000Z'
  await db.librarySync.create({ data: { id: 'shop:run', data: JSON.stringify({ fullStarted: prior }) } })
  const good = await db.libraryCollection.create({
    data: { name: 'Arte Selva', tags: 'ręczny', menuHint: '71' },
  })
  const bad = await db.libraryCollection.create({ data: { name: 'Arte Other' } })
  const old = await db.libraryCollection.create({
    data: { name: 'Arte Manual', shopData: JSON.stringify({ nodes: [73] }) },
  })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('/menu/menu?'))
      return Response.json({
        result: ['Selva', 'Other', 'Manual'].map((name, i) => ({
          item_id: 71 + i,
          lang_data: [{ lang_id: 'pol', name, item_textid: 'Tapety\\Producenci\\Arte' + '\\' + name }],
        })),
      })
    const id = JSON.parse(String(init.body)).params.productMenuItems.menuItemsIds[0]
    return page([
      {
        ...raw,
        producerName: id === 71 ? 'Arte' : 'Other',
        productMenu: [{ shopId: 1, menuId: 1, menuItemId: id }],
      },
    ])
  })
  const run = async () => service.matchCollections(db, (await service.claim(db, false, false))!, 'tester')
  await run()
  await run()
  const get = (id: number) => db.libraryCollection.findUniqueOrThrow({ where: { id } })
  const linked = await get(good.id)
  expect(linked.tags).toBe('ręczny')
  expect(readShop(linked.shopData)).toMatchObject({ nodes: [71], pending: 2, awaitingVisibility: true })
  expect((await get(bad.id)).shopData).toBe('')
  expect((await get(old.id)).shopData).toBe(old.shopData)
  expect(
    JSON.parse((await db.librarySync.findUniqueOrThrow({ where: { id: service.reviewKey } })).data)[bad.id],
  ).toContain('producenta')
  expect(await db.libraryAudit.count({ where: { action: 'shop.match' } })).toBe(1)
  expect((await service.getShop(db, null)).next).toBe('2026-12-08T12:00:00.000Z')
})
