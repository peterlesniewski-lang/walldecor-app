import { maker, plan, type Card } from './match'
import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@/generated/prisma'
import { configured, menu, products, publicCard, ShopError, StoreLimit, type NodeInfo } from './shop-api'
import {
  libraryProducts,
  applyRules,
  validatedRules,
  derive,
  readShop,
  suggestions,
  type Mapping,
} from './shop-model'

const week = 7 * 86400000,
  lease = 10 * 60000
const iso = () => new Date().toISOString()
const lock = 'shop:run',
  tree = 'shop:menu'
type Run = {
  batch?: {
    started: string
    total: number
    linked: number
    review: number
    products: number
    tags: number
    errors: number
  }
  token?: string
  started?: string
  success?: string
  fullStarted?: string
  error?: string
  processed?: number
  failed?: number
}
const state = (raw?: string): Run => JSON.parse(raw || '{}')
export const tagging = () => process.env.LIBRARY_SHOP_TAGS !== 'off'
export const weekly = () =>
  process.env.LIBRARY_SHOP_SYNC === 'on' ||
  (process.env.NODE_ENV === 'production' && process.env.LIBRARY_SHOP_SYNC !== 'off')
export const safeError = (e: unknown) =>
  e instanceof ShopError
    ? e.message
    : 'Nie udało się odczytać lub zapisać pełnych danych. Sprawdź połączenie i format odpowiedzi.'
export const stock = { copies: { select: { centerId: true, status: true } } } as const
const mapping = (d: Mapping) => ({ nodes: d.nodes, exclude: d.exclude, expected: d.expected })
export async function getShop(db: PrismaClient, id: number | null) {
  const row = await db.librarySync.findUnique({ where: { id: lock } })
  const run = state(row?.data)
  const expired = !!run.token && Date.now() - Number(row?.updatedAt) >= lease
  const common = {
    batch: run.batch,
    configured: configured(),
    weekly: weekly(),
    tagging: tagging(),
    busy: !!run.token && !expired,
    next: run.fullStarted ? new Date(Date.parse(run.fullStarted) + week).toISOString() : undefined,
    success: run.success,
    error: expired ? 'Poprzedni odczyt został przerwany. Możesz ponowić go ręcznie.' : run.error,
    started: run.started,
    processed: run.processed,
    failed: run.failed,
  }
  if (id === null) return { ...common, collection: null }
  const item = await db.libraryCollection.findUniqueOrThrow({ where: { id }, include: stock })
  const nodes: NodeInfo[] = JSON.parse(
    (await db.librarySync.findUnique({ where: { id: tree } }))?.data || '[]',
  )
  const data = readShop(item.shopData)
  derive(data, item, tagging())
  return {
    ...common,
    collection: {
      id,
      revision: item.updatedAt.toISOString(),
      name: item.name,
      brand: item.brand,
      hint: item.menuHint,
      nodes,
      data,
    },
  }
}
export async function decide(
  db: PrismaClient,
  id: number,
  revision: string,
  by: string,
  changes: { key: string; state: 'accept' | 'reject' | 'reset'; tag: string }[],
) {
  return db.$transaction(async (tx) => {
    const item = await tx.libraryCollection.findUniqueOrThrow({ where: { id }, include: stock })
    if (item.updatedAt.toISOString() !== revision)
      throw new ShopError('Karta zmieniła się. Odśwież ją przed decyzją.')
    const data = readShop(item.shopData)
    const valid = new Set(suggestions(data).map((e) => e.key))
    const previous = changes.map((c) => ({ key: c.key, value: data.decisions[c.key] ?? null }))
    for (const c of changes) {
      if (c.state === 'reset' && Object.hasOwn(data.decisions, c.key)) {
        delete data.decisions[c.key]
        if (!data.manualOnly.includes(c.key)) data.manualOnly.push(c.key)
      } else if (c.state !== 'reset' && tagging() && valid.has(c.key) && (c.state === 'reject' || c.tag)) {
        data.decisions[c.key] = { state: c.state, tag: c.tag, at: iso(), by }
      } else throw new ShopError('Sugestia wymaga ponownego sprawdzenia.')
    }
    await tx.libraryCollection.update({ where: { id }, data: derive(data, item, tagging()) })
    await audit(tx, by, 'shop.tags', { id, previous, changes })
  })
}
async function audit(tx: Prisma.TransactionClient, actorId: string, action: string, detail: unknown) {
  await tx.libraryAudit.create({ data: { actorId, action, detail: JSON.stringify(detail) } })
}
function write(tx: Prisma.TransactionClient, id: string, value: unknown) {
  const data = JSON.stringify(value)
  return tx.librarySync.upsert({ where: { id }, create: { id, data }, update: { data } })
}
export type Target = { id: number; revision: string; mapping: Mapping }
export async function claim(db: PrismaClient, automatic: boolean, full: boolean) {
  if (!configured()) throw new ShopError('Brak konfiguracji IdoSell.')
  return db.$transaction(async (tx) => {
    await tx.librarySync.upsert({ where: { id: lock }, create: { id: lock }, update: {} })
    const row = await tx.librarySync.findUniqueOrThrow({ where: { id: lock } })
    const run = state(row.data)
    if (run.token && Date.now() - Number(row.updatedAt) < lease) {
      if (automatic) return null
      throw new ShopError('Trwa już odczyt sklepu.')
    }
    if (automatic && Date.now() - Date.parse(run.fullStarted || run.success || '') < week) return null
    const token = randomUUID(),
      started = iso()
    await write(tx, lock, {
      ...run,
      token,
      started,
      error: '',
      processed: 0,
      failed: 0,
      fullStarted: full ? started : run.fullStarted,
    })
    return token
  })
}
async function owned(tx: Prisma.TransactionClient, token: string) {
  const run = state((await tx.librarySync.findUniqueOrThrow({ where: { id: lock } })).data)
  if (run.token !== token) throw new ShopError('Odczyt został przejęty po przerwie.')
  return run
}
async function progress(db: PrismaClient, token: string, patch: Partial<Run>) {
  await db.$transaction(async (tx) => write(tx, lock, { ...(await owned(tx, token)), ...patch }))
}
async function refresh(
  db: PrismaClient,
  token: string,
  id: number,
  by: string,
  tree: NodeInfo[],
  rules: ReturnType<typeof validatedRules>,
  target?: Target,
) {
  const row = await db.libraryCollection.findUniqueOrThrow({ where: { id } })
  if (target && row.updatedAt.toISOString() !== target.revision)
    throw new ShopError('Karta zmieniła się. Odśwież ją.')
  const selected = target?.mapping || mapping(readShop(row.shopData))
  if (selected.nodes.some((id) => !tree.some((n) => n.id === id)))
    throw new ShopError('Powiązany węzeł zniknął z polskiego menu. Sprawdź przypisanie.')
  const list = await products(selected.nodes)
  let warning = ''
  for (const p of list) {
    if (p.visibility === 'hidden' || selected.exclude.includes(p.id)) continue
    try {
      p.url = await publicCard(p.id)
    } catch (e) {
      // Keep an existing snapshot intact. A first import can still expose products and tag evidence.
      if (!(e instanceof StoreLimit) || readShop(row.shopData).checked) throw e
      warning = e.message + ' Pobrano produkty i tagi. Widoczność części kart pozostaje nieustalona.'
      break
    }
    if (p.url) p.visibility = 'public'
  }
  await db.$transaction(async (tx) => {
    await owned(tx, token)
    const current = await tx.libraryCollection.findUniqueOrThrow({ where: { id }, include: stock })
    const data = readShop(current.shopData)
    if (target && current.updatedAt.toISOString() !== target.revision)
      throw new ShopError('Karta zmieniła się podczas odczytu. Ponów po odświeżeniu.')
    const previous = mapping(data)
    Object.assign(data, selected, {
      products: libraryProducts(list),
      awaitingVisibility: false,
      checked: iso(),
      error: warning,
    })
    const automatic = applyRules(data, rules)
    const update = derive(data, current, tagging())
    if (warning) update.webStatus = 'REVIEW'
    await tx.libraryCollection.update({ where: { id }, data: update })
    await audit(tx, by, 'shop.refresh', {
      id,
      previous,
      automatic,
      selected,
      count: list.length,
      warning,
      status: update.webStatus,
    })
  })
  if (warning) throw new StoreLimit(warning)
}
export async function sync(db: PrismaClient, token: string, by: string, target?: Target) {
  const timer = setInterval(() => void progress(db, token, {}).catch(() => {}), 60000)
  timer.unref()
  let processed = 0,
    failed = 0
  try {
    const nodes = await menu()
    await db.$transaction(async (tx) => {
      await owned(tx, token)
      await write(tx, tree, nodes)
    })
    console.info('[Biblioteka] Zapisano menu, liczba węzłów:', nodes.length)
    const allow = tagging() ? process.env.LIBRARY_SHOP_AUTO_RULES || '' : ''
    const rows = !allow
      ? []
      : await db.libraryCollection.findMany({
          where: { archived: false, shopData: { not: '' } },
          select: { id: true, shopData: true },
        })
    const indexed = rows.map((r) => ({ id: r.id, data: readShop(r.shopData) }))
    const rules = validatedRules(
      indexed.map((r) => r.data),
      allow,
    )
    const ids = target
      ? [target.id]
      : allow
        ? indexed.filter((r) => r.data.nodes.length).map((r) => r.id)
        : (await inventory(db)).filter((r) => !r.archived && r.linked.length).map((r) => r.id)
    for (const id of ids) {
      try {
        await refresh(db, token, id, by, nodes, rules, target)
        processed++
      } catch (e) {
        failed++
        await db.$transaction(async (tx) => {
          await owned(tx, token)
          const row = await tx.libraryCollection.findUnique({ where: { id } })
          if (row)
            await tx.libraryCollection.update({
              where: { id },
              data: { shopData: JSON.stringify({ ...readShop(row.shopData), error: safeError(e) }) },
            })
          await audit(tx, by, 'shop.error', { id, error: safeError(e) })
        })
        if (target) throw e
      }
      await progress(db, token, { processed, failed })
    }
    if (failed)
      throw new ShopError(`Nie odświeżono ${failed} kolekcji. Ich poprzednie wyniki pozostają w bibliotece.`)
    await progress(db, token, {
      token: undefined,
      error: '',
      ...(target ? {} : { success: iso() }),
    })
    console.info('[Biblioteka] Zakończono odczyt, liczba kolekcji:', processed)
  } catch (e) {
    console.warn('[Biblioteka] Odczyt przerwany:', safeError(e))
    await progress(db, token, {
      token: undefined,
      error: safeError(e),
      processed,
      failed,
    })
  } finally {
    clearInterval(timer)
  }
}
export function startShopScheduler(db: PrismaClient) {
  const host = globalThis as typeof globalThis & { libraryShopTimer?: NodeJS.Timeout }
  if (host.libraryShopTimer) return
  async function tick() {
    if (!weekly() || !configured()) return
    try {
      const token = await claim(db, true, true)
      if (token) await sync(db, token, 'scheduler')
    } catch {
      console.warn('Biblioteka: nie udało się uruchomić odczytu sklepu.')
    }
  }
  host.libraryShopTimer = setInterval(() => void tick(), 15 * 60000)
  host.libraryShopTimer.unref()
  void tick()
}

// Keep the full product payload of only one page of collections in memory.
// A previously detached card is a human decision, even when its node list is empty.
async function inventory(db: PrismaClient) {
  const cards: (Card & { revision: string })[] = []
  let last = 0
  for (;;) {
    const rows = await db.libraryCollection.findMany({
      where: { id: { gt: last } },
      orderBy: { id: 'asc' },
      take: 12,
      select: {
        id: true,
        name: true,
        brand: true,
        menuHint: true,
        review: true,
        archived: true,
        updatedAt: true,
        shopData: true,
      },
    })
    if (!rows.length) return cards
    for (const { shopData, updatedAt, ...r } of rows) {
      const d = readShop(shopData)
      cards.push({
        ...r,
        revision: updatedAt.toISOString(),
        linked: d.nodes,
        touched: !!(
          d.checked ||
          d.exclude.length ||
          d.expected.length ||
          d.products.length ||
          Object.keys(d.decisions).length
        ),
      })
      last = r.id
    }
  }
}

export const reviewKey = 'shop:match-review'
export async function matchCollections(db: PrismaClient, token: string, by: string) {
  const timer = setInterval(() => void progress(db, token, {}).catch(() => {}), 60000)
  timer.unref()
  try {
    const nodes = await menu()
    const cards = await inventory(db)
    const candidates = plan(cards, nodes)
    const reasons: Record<string, string> = {}
    for (const c of candidates) reasons[c.id] = c.reason || 'Oczekuje na sprawdzenie produktów.'
    const pending = candidates.filter((c) => c.node)
    const result = {
      started: iso(),
      total: pending.length,
      linked: 0,
      review: candidates.length,
      products: 0,
      tags: 0,
      errors: 0,
    }
    await db.$transaction(async (tx) => {
      await owned(tx, token)
      await write(tx, tree, nodes)
      await write(tx, reviewKey, reasons)
      await audit(tx, by, 'shop.match.start', result)
    })
    await progress(db, token, { batch: result })
    for (const [i, c] of pending.entries()) {
      const node = c.node!
      let list: Awaited<ReturnType<typeof products>> = []
      let reason = ''
      try {
        list = await products([node.id])
        if (!list.length) reason = 'Brak produktów do potwierdzenia producenta w #' + node.id + '.'
        else if (list.some((p) => maker(p.brand) !== maker(c.brand))) {
          const brands = [...new Set(list.map((p) => p.brand || 'brak marki'))].join(', ').slice(0, 160)
          reason = 'Sprawdź producenta produktów w #' + node.id + ' (' + brands + ').'
        }
      } catch (e) {
        result.errors++
        reason = 'Nie udało się sprawdzić produktów #' + node.id + '. ' + safeError(e)
      }
      if (!reason) {
        const outcome = await db.$transaction(
          async (tx) => {
            await owned(tx, token)
            // Shop changes share this lease. Recheck name collisions and edits made during remote reads.
            const current = await tx.libraryCollection.findMany({
              select: {
                id: true,
                name: true,
                brand: true,
                menuHint: true,
                review: true,
                archived: true,
                updatedAt: true,
              },
            })
            const previous = new Map(cards.map((r) => [r.id, r]))
            const live = current.map((r) => ({
              ...r,
              linked: previous.get(r.id)?.linked || [],
              touched: previous.get(r.id)?.touched || false,
            }))
            const row = await tx.libraryCollection.findUnique({ where: { id: c.id }, include: stock })
            if (
              !row ||
              row.updatedAt.toISOString() !== previous.get(c.id)?.revision ||
              plan(live, nodes).find((x) => x.id === c.id)?.node?.id !== node.id
            )
              return null
            const data = readShop(row.shopData)
            if (data.nodes.length || data.checked) return null
            data.nodes = [node.id]
            data.products = libraryProducts(list)
            data.checked = iso()
            data.error = ''
            data.awaitingVisibility = true
            const update = derive(data, row, tagging())
            await tx.libraryCollection.update({ where: { id: c.id }, data: update })
            await audit(tx, by, 'shop.match', {
              id: c.id,
              previous: [],
              node: node.id,
              path: node.path,
              brand: c.brand,
              hint: row.menuHint,
              products: list.length,
              pending: data.pending,
            })
            return data.pending
          },
          { timeout: 15000 },
        )
        if (outcome === null) reason = 'Karta lub dopasowanie zmieniło się podczas odczytu.'
        else {
          cards.find((r) => r.id === c.id)!.linked = [node.id]
          result.linked++
          result.review--
          result.products += list.length
          result.tags += outcome
        }
      }
      if (reason) reasons[c.id] = reason
      else delete reasons[c.id]
      if (i % 10 === 0 || i === pending.length - 1)
        await db.$transaction(async (tx) => {
          const run = await owned(tx, token)
          await write(tx, reviewKey, reasons)
          await write(tx, lock, { ...run, processed: i + 1, failed: result.errors, batch: result })
        })
    }
    await db.$transaction(async (tx) => {
      const run = await owned(tx, token)
      await write(tx, lock, { ...run, token: undefined, error: '', batch: result })
      await audit(tx, by, 'shop.match.finish', result)
    })
    console.info('[Biblioteka] Dopasowanie', JSON.stringify(result))
  } catch (e) {
    await progress(db, token, { token: undefined, error: safeError(e) })
  } finally {
    clearInterval(timer)
  }
}
