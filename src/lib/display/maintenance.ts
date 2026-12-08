import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import type { PrismaClient } from '@/generated/prisma'
import { cleanup } from './core'

const runtime = globalThis as typeof globalThis & { displayTimer?: NodeJS.Timeout }
export function startDisplayMaintenance(db: PrismaClient) {
  if (runtime.displayTimer) return
  let running = false
  async function run() {
    if (running) return
    running = true
    try {
      try {
        await cleanup(db)
      } catch {
        console.error('[Ekran klienta] Nie udało się posprzątać wygasłych dokumentów.')
      }
      // Docker runs standalone with cwd /app/.next/standalone. The backup script lives in /app/scripts.
      const app = process.env.DISPLAY_APP_ROOT || '/app'
      try {
        await promisify(execFile)(process.execPath, [join(app, 'scripts/backup-display.mjs'), '--daily'], {
          cwd: app,
          timeout: 30 * 60 * 1000,
        })
      } catch {
        console.error('[Ekran klienta] Sprawdź kopię dokumentów i miejsce na wolumenie.')
      }
    } finally {
      running = false
    }
  }
  runtime.displayTimer = setInterval(() => void run(), 3600000)
  runtime.displayTimer.unref()
  void run()
}
