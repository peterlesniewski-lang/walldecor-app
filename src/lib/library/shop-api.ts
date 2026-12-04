import { z } from 'zod'

export class ShopError extends Error {}
export type NodeInfo = { id: number; name: string; path: string }
export type Evidence = { parameter: number; value: number; label: string; text: string }
export type Product = {
  id: number
  name: string
  brand: string
  code: string
  group: number | null
  nodes: number[]
  parameters: Evidence[]
  visibility: 'public' | 'hidden' | 'unknown'
  url: string
  tags: string[]
}
export function configured() {
  if (process.env.LIBRARY_STUDIO_TOKEN) return process.env.LIBRARY_STUDIO_TOKEN.length >= 32
  return !!(process.env.LIBRARY_IDOSELL_DOMAIN && process.env.LIBRARY_IDOSELL_KEY)
}
export class StoreLimit extends ShopError {}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
// The library holds one database lease across the whole run, including redirects.
let nextCardRequest = 0
async function request(url: string, init: RequestInit = {}, storefront = false) {
  for (let i = 0; ; i++) {
    if (storefront) {
      const pause = nextCardRequest - Date.now()
      if (pause > 300000) throw new StoreLimit('Sklep ograniczył odczyt kart. Spróbuj później.')
      if (pause > 0) await sleep(pause)
      nextCardRequest = Date.now() + 2000
    }
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    })
    if (response.status !== 429 && response.status < 500) return response
    await response.body?.cancel()
    const retry = response.headers.get('retry-after')
    const wait = retry && !/^\d+$/.test(retry) ? Date.parse(retry) - Date.now() : Number(retry) * 1000
    if (storefront && response.status === 429) {
      nextCardRequest = Date.now() + Math.max(wait || 0, 60000 * 2 ** i)
      if (i >= 2) throw new StoreLimit('Sklep ograniczył odczyt kart (HTTP 429). Spróbuj później.')
      continue
    }
    if (i >= 2 || wait > 60000)
      throw new ShopError(`Serwer sklepu zwrócił HTTP ${response.status}. Ponów później.`)
    await new Promise((resolve) => setTimeout(resolve, Math.max(wait || 0, 1000 * 2 ** i)))
  }
}
type Search = { resultsPage: number; productMenuItems: { menuItemsIds: number[] }; [key: string]: unknown }
function studioPage(params: Search) {
  return { kind: 'products', page: params.resultsPage, nodes: params.productMenuItems.menuItemsIds }
}
async function admin(path: string, params?: Search): Promise<unknown> {
  const token = process.env.LIBRARY_STUDIO_TOKEN
  if (token) {
    if (!configured()) throw new ShopError('Sprawdź konfigurację połączenia ze Studio.')
    const query = params === undefined ? { kind: 'menu' } : studioPage(params)
    const response = await request('https://pro.walldecor.pl/api/library/read', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
    })
    if (!response.ok) throw new ShopError(`Odczyt ze Studio zwrócił HTTP ${response.status}.`)
    return response.json()
  }
  const host = process.env.LIBRARY_IDOSELL_DOMAIN || ''
  if (!configured() || !/^[a-z\d.-]+$/i.test(host))
    throw new ShopError('Uzupełnij domenę i klucz odczytowy IdoSell na serwerze.')
  const res = await request('https://' + host + '/api/admin/v8/' + path, {
    headers: {
      'X-API-KEY': process.env.LIBRARY_IDOSELL_KEY!,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    ...(params ? { method: 'POST', body: JSON.stringify({ params }) } : {}),
  })
  if (!res.ok) throw new ShopError(`Odczyt IdoSell zwrócił HTTP ${res.status}.`)
  const body = await res.json()
  if (body.faultCode || body.error || body.errors?.length)
    throw new ShopError('IdoSell zgłosił błąd odczytu.')
  return body
}
const id = z.coerce.number().int().positive()
const str = z
  .string()
  .nullish()
  .transform((v) => v?.trim() || '')
export async function menu(): Promise<NodeInfo[]> {
  const { result } = z
    .object({
      result: z
        .array(
          z.object({
            item_id: id,
            parent_id: z.coerce.number().nullish(),
            lang_data: z.array(z.object({ lang_id: z.string(), name: str, item_textid: str })),
          }),
        )
        .min(1),
    })
    .parse(await admin('menu/menu?shop_id=1&menu_id=1&lang_id=pol'))
  const names = new Map(
    result.map((n) => [
      n.item_id,
      { parent: n.parent_id, lang: n.lang_data.find((l) => l.lang_id === 'pol') },
    ]),
  )
  const nodes: NodeInfo[] = []
  for (const [id, n] of names) {
    if (!n.lang?.name) continue
    let path = n.lang.name,
      parent = n.parent
    const seen = new Set([id])
    while (parent && names.has(parent) && !seen.has(parent)) {
      seen.add(parent)
      const p = names.get(parent)!
      path = (p.lang?.name || parent) + ' / ' + path
      parent = p.parent
    }
    nodes.push({ id, name: n.lang.name, path: n.lang.item_textid || path })
  }
  if (!nodes.length) throw new ShopError('Brak polskich węzłów menu.')
  return nodes
}
const parameter = z.object({
  parameterId: id,
  parameterDescriptionsLangData: z.array(z.object({ langId: z.string(), parameterName: str })).nullish(),
  parameterValues: z
    .array(
      z.object({
        parameterValueId: id,
        parameterValueDescriptionsLangData: z
          .array(z.object({ langId: z.string(), parameterValueName: str }))
          .nullish(),
      }),
    )
    .nullish(),
})
const pageSchema = z.object({
  resultsNumberAll: z.coerce.number().int().nonnegative(),
  resultsPage: z.coerce.number().int(),
  results: z.array(
    z.object({
      productId: id,
      productDisplayedCode: str,
      producerName: str,
      productIsVisible: str,
      productIsDeleted: str,
      productVersion: z.object({ versionParentId: z.coerce.number().nullish() }).nullish(),
      productDescriptionsLangData: z.array(z.object({ langId: z.string(), productName: str })).nullish(),
      productMenu: z.array(z.object({ menuItemId: id, shopId: id, menuId: id })),
      productParameters: z.array(parameter).nullish(),
    }),
  ),
})
export async function products(nodes: number[]): Promise<Product[]> {
  if (!nodes.length) return []
  const seen = new Set<number>(),
    list: Product[] = []
  let total: number | undefined
  for (let page = 0; ; page++) {
    const data = pageSchema.parse(
      await admin('products/products/search', {
        resultsPage: page,
        resultsLimit: 100,
        productSearchingLangId: 'pol',
        returnProductsVersions: 'version_all',
        productMenuItems: { menuItemsIds: nodes },
        searchByShops: { shopsIds: [1] },
        returnElements: [
          'code',
          'deleted',
          'producer_name',
          'lang_data',
          'parameters',
          'version_data',
          'visible',
          'menu',
        ],
      }),
    )
    total ??= data.resultsNumberAll
    const invalid = new ShopError('Niespójne strony produktów. Zachowano poprzedni odczyt.')
    if (data.resultsPage !== page || total !== data.resultsNumberAll) throw invalid
    for (const p of data.results) {
      if (seen.has(p.productId)) throw invalid
      seen.add(p.productId)
      const assigned = p.productMenu
        .filter((m) => m.shopId === 1 && m.menuId === 1 && nodes.includes(m.menuItemId))
        .map((m) => m.menuItemId)
      const name = p.productDescriptionsLangData?.find((l) => l.langId === 'pol')?.productName || ''
      if (
        !assigned.length ||
        p.productIsDeleted === 'y' ||
        /\b(sample|probka|próbka|próbki|probki)\b/i.test(name)
      )
        continue
      const parameters: Evidence[] = []
      for (const par of p.productParameters || []) {
        const label = par.parameterDescriptionsLangData?.find((l) => l.langId === 'pol')?.parameterName
        for (const val of par.parameterValues || []) {
          const text = val.parameterValueDescriptionsLangData?.find(
            (l) => l.langId === 'pol',
          )?.parameterValueName
          if (label && text)
            parameters.push({ parameter: par.parameterId, value: val.parameterValueId, label, text })
        }
      }
      list.push({
        id: p.productId,
        name,
        code: p.productDisplayedCode,
        brand: p.producerName,
        group: p.productVersion?.versionParentId || null,
        nodes: assigned,
        parameters,
        tags: [],
        visibility: p.productIsVisible === 'n' ? 'hidden' : 'unknown',
        url: '',
      })
    }
    if (seen.size === total) return list
    if (!data.results.length || seen.size > total) throw invalid
  }
}
// No API credentials on storefront requests. Follow only same-shop redirects.
export async function publicCard(id: number) {
  let url = new URL(`https://walldecor.pl/pl/products/produkt-${id}.html`)
  for (let i = 0; i < 5; i++) {
    if (url.origin !== 'https://walldecor.pl' || url.username || url.password) return ''
    const res = await request(url.href, {}, true)
    const next = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel()
      url = new URL(next, url)
      continue
    }
    if (res.status === 404 || res.status === 410) {
      await res.body?.cancel()
      return ''
    }
    if (!res.ok) throw new ShopError(`Karta produktu zwróciła HTTP ${res.status}.`)
    const html = await res.text()
    if (!url.pathname.startsWith('/pl/products/') || !url.pathname.endsWith('-' + id + '.html')) return ''
    const canonical = html
      .match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/i)?.[0]
      .match(/\bhref=["']([^"']+)/i)?.[1]
    if (!canonical) return ''
    const target = new URL(canonical, url)
    if (
      target.origin !== url.origin ||
      !target.pathname.startsWith('/pl/products/') ||
      !target.pathname.endsWith('-' + id + '.html')
    )
      return ''
    if (target.pathname === url.pathname) return target.href
    url = target
  }
  return ''
}
