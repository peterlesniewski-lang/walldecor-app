import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@/generated/prisma'
import { configured, menu, products, publicCard, ShopError, StoreLimit, type NodeInfo } from './shop-api'
import { applyRules, validatedRules, derive, readShop, suggestions, type Mapping } from './shop-model'

const week = 7 * 86400000,
  lease = 10 * 60000
const iso = () => new Date().toISOString()
const lock = 'shop:run',
  tree = 'shop:menu'
type Run = {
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
    Object.assign(data, selected, { products: list, checked: iso(), error: warning })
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
    const rows =
      target && !allow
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
    const ids = target ? [target.id] : indexed.filter((r) => r.data.nodes.length).map((r) => r.id)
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
