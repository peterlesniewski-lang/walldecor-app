import type { PrismaClient } from '@/generated/prisma'
import { applySubiektReading, describeSubiektAutoApply, type SubiektAutoApplyEntry } from '@/lib/finance/subiekt-auto-apply'
import { SUBIEKT_BRIDGE_KEYS, refreshSubiektRevenue } from '@/lib/finance/subiekt-revenue'
import { SUBIEKT_PURCHASE_KEYS, importSubiektForeignPurchases } from '@/lib/finance/subiekt-purchases'

/**
 * Read of Subiekt sales at 09:00 and 20:00 Europe/Warsaw, in the server process
 * (same pattern as ksef-auto-sync.ts): one run per slot, a missed slot is
 * caught up after a restart, the slot is claimed before the network call.
 * Enabled only with SUBIEKT_BRIDGE_AUTO_SYNC=on (master switch of the scheduler).
 *
 * The run also saves the reading as revenue of both salons, in the same transaction;
 * which months it may write is decided in subiekt-auto-apply.ts.
 *
 * Each slot also imports foreign (EU) purchase invoices from Subiekt, but only when
 * SUBIEKT_PURCHASES_AUTO_IMPORT=on and SUBIEKT_PURCHASES_IMPORT_FROM is set (the import itself
 * reports "not configured" without it). The import is independent of the sales read: its outcome
 * never changes the sales status and it runs even when the sales read failed.
 */
export const SUBIEKT_AUTO_SYNC_TIMES = [{ hour: 9, minute: 0 }, { hour: 20, minute: 0 }] as const
export const SUBIEKT_AUTO_SYNC_TIME_ZONE = 'Europe/Warsaw'
const CHECK_INTERVAL_MS = 5 * 60 * 1000
const FIRST_CHECK_DELAY_MS = 60 * 1000

export type SubiektAutoSyncOutcome =
  | { ran: false; reason: 'NOT_DUE' }
  | { ran: true; slot: string; status: 'OK' | 'ERROR'; message: string }

function localParts(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SUBIEKT_AUTO_SYNC_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

type SlotTime = { hour: number; minute: number }
const slotKey = (date: string, time: SlotTime) => `${date}T${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`

/**
 * The most recent slot at or before `now` as a sortable `YYYY-MM-DDTHH:MM` key in Warsaw time;
 * before the first slot of the day it is the last slot of the previous day.
 */
export function latestDueSubiektSlot(now: Date, times: readonly SlotTime[] = SUBIEKT_AUTO_SYNC_TIMES): string {
  const local = localParts(now)
  const sorted = [...times].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))
  const dueToday = sorted.filter((time) => time.hour * 60 + time.minute <= local.minutes).at(-1)
  if (dueToday) return slotKey(local.date, dueToday)
  const previous = new Date(`${local.date}T00:00:00.000Z`)
  previous.setUTCDate(previous.getUTCDate() - 1)
  return slotKey(previous.toISOString().slice(0, 10), sorted[sorted.length - 1])
}

export const isSubiektSlotPending = (slot: string, lastSlot: string | null | undefined) => !lastSlot || slot > lastSlot

/**
 * Full client: the EU purchases import writes through withAiQueueMutation, which needs a PrismaClient
 * (interactive transactions + raw writer reservation). instrumentation.ts passes the `prisma` singleton.
 */
type AutoSyncDb = PrismaClient

async function writeSettings(db: AutoSyncDb, values: Record<string, string>) {
  await db.$transaction(Object.entries(values).map(([key, value]) =>
    db.appSetting.upsert({ where: { key }, update: { value }, create: { key, value } })))
}

const THROWN_MESSAGE = 'Automatyczny odczyt z Subiekta przerwany błędem aplikacji; kolejna próba przy następnym sprawdzeniu.'

export interface SubiektAutoSyncDeps {
  importPurchases?: typeof importSubiektForeignPurchases
  log?: Pick<Console, 'info' | 'error'>
}

const NO_ADMIN_MESSAGE = 'Błąd: Brak aktywnego administratora do automatycznego importu faktur UE.'
const IMPORT_THROWN_MESSAGE = 'Błąd: Automatyczny import faktur UE przerwany błędem aplikacji.'

/** EU purchases import of the slot; never throws and never touches the sales status. */
async function runScheduledPurchasesImport(db: AutoSyncDb, now: Date, deps: SubiektAutoSyncDeps) {
  if (process.env.SUBIEKT_PURCHASES_AUTO_IMPORT !== 'on') return
  const log = deps.log ?? console
  const importPurchases = deps.importPurchases ?? importSubiektForeignPurchases
  const writeImportMessage = (message: string) => writeSettings(db, {
    [SUBIEKT_PURCHASE_KEYS.lastImportAt]: now.toISOString(), [SUBIEKT_PURCHASE_KEYS.lastImportMessage]: message,
  })
  try {
    const admin = await db.user.findFirst({
      where: { role: 'ADMIN', isActive: true, mustChangePassword: false }, select: { id: true }, orderBy: { createdAt: 'asc' },
    })
    if (!admin) {
      await writeImportMessage(NO_ADMIN_MESSAGE)
      log.info(JSON.stringify({ event: 'SUBIEKT_PURCHASES_AUTO_IMPORT', ok: false, kind: 'no_admin' }))
      return
    }
    const result = await importPurchases(db, { actorId: admin.id, now })
    log.info(JSON.stringify({ event: 'SUBIEKT_PURCHASES_AUTO_IMPORT', ok: result.ok, ...(result.ok ? { created: result.created } : { kind: result.kind }) }))
  } catch {
    log.error(JSON.stringify({ event: 'SUBIEKT_PURCHASES_AUTO_IMPORT', ok: false, kind: 'thrown' }))
    try { await writeImportMessage(IMPORT_THROWN_MESSAGE) } catch { /* database unavailable; the log line above remains */ }
  }
}

export async function runScheduledSubiektSync(db: AutoSyncDb, now: Date = new Date(), deps: SubiektAutoSyncDeps = {}): Promise<SubiektAutoSyncOutcome> {
  const last = await db.appSetting.findMany({ where: { key: { in: [SUBIEKT_BRIDGE_KEYS.autoSyncSlot] } } })
  const previousSlot = last[0]?.value ?? ''
  const slot = latestDueSubiektSlot(now)
  if (!isSubiektSlotPending(slot, previousSlot)) return { ran: false, reason: 'NOT_DUE' }
  // Claim the slot before the network call so a long run is not started twice; a bridge
  // failure is a normal ERROR outcome for the slot. A thrown error (database busy, transaction
  // timeout) releases the slot so the next tick retries instead of losing the run.
  await writeSettings(db, { [SUBIEKT_BRIDGE_KEYS.autoSyncSlot]: slot })
  let status: 'OK' | 'ERROR'
  let message: string
  try {
    let applied: SubiektAutoApplyEntry[] = []
    const result = await refreshSubiektRevenue(db, {
      now,
      afterStore: async (tx, previous) => { applied = await applySubiektReading(tx, previous, now) },
    })
    // Rounding rows (INNE) occur in every reading and are listed on the revenue page; only a missing warehouse is news.
    const unmapped = result.ok ? result.unmappedWarehouses.filter((warehouse) => !warehouse.endsWith('(rodzaj INNE)')) : []
    // A reading with a broken warehouse map is stored but not saved as revenue.
    status = result.ok && result.mapProblems.length === 0 ? 'OK' : 'ERROR'
    message = !result.ok
      ? result.error
      : result.mapProblems.length > 0
        ? `Odczytano ${result.rows} wierszy z Subiekta, ale przychodów nie zapisano — błąd mapy magazynów: ${result.mapProblems.join('; ')}.`
        : `Odczytano ${result.rows} wierszy z Subiekta; ${describeSubiektAutoApply(applied)}${unmapped.length ? `; nieprzypisane magazyny: ${unmapped.join(', ')}` : ''}.`
  } catch {
    status = 'ERROR'
    message = THROWN_MESSAGE
    await writeSettings(db, { [SUBIEKT_BRIDGE_KEYS.autoSyncSlot]: previousSlot, [SUBIEKT_BRIDGE_KEYS.autoSyncStatus]: status, [SUBIEKT_BRIDGE_KEYS.autoSyncMessage]: message })
    await runScheduledPurchasesImport(db, now, deps)
    return { ran: true, slot, status, message }
  }
  await writeSettings(db, { [SUBIEKT_BRIDGE_KEYS.autoSyncStatus]: status, [SUBIEKT_BRIDGE_KEYS.autoSyncMessage]: message })
  await runScheduledPurchasesImport(db, now, deps)
  return { ran: true, slot, status, message }
}

/** One scheduler check: runs the due slot (if any) and logs the outcome as a single JSON line. */
export async function runSubiektAutoSyncTick(db: AutoSyncDb, now: Date = new Date(), log: Pick<Console, 'info' | 'error'> = console, deps: SubiektAutoSyncDeps = {}) {
  try {
    const outcome = await runScheduledSubiektSync(db, now, { ...deps, log })
    if (outcome.ran) log.info(JSON.stringify({ event: 'SUBIEKT_AUTO_SYNC', ...outcome }))
    return outcome
  } catch {
    log.error(JSON.stringify({ event: 'SUBIEKT_AUTO_SYNC_FAILED' }))
    return null
  }
}

const SCHEDULER_STARTED = Symbol.for('walldecor.subiektAutoSyncStarted')

/** Starts the in-process scheduler once per server process. */
export function startSubiektAutoSyncScheduler(db: AutoSyncDb) {
  const holder = globalThis as { [SCHEDULER_STARTED]?: boolean }
  if (holder[SCHEDULER_STARTED]) return
  holder[SCHEDULER_STARTED] = true
  const tick = () => runSubiektAutoSyncTick(db)
  setTimeout(() => { void tick() }, FIRST_CHECK_DELAY_MS).unref()
  setInterval(() => { void tick() }, CHECK_INTERVAL_MS).unref()
}
