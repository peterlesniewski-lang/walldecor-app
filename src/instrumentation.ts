import { isPayrollSchedulerEnabledByEnv } from '@/lib/payroll/automation-env'

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  // Production runs the schedule by default; KSEF_AUTO_SYNC=off disables it and
  // KSEF_AUTO_SYNC=on enables it in development.
  const mode = process.env.KSEF_AUTO_SYNC
  const ksef = !(mode === 'off' || (process.env.NODE_ENV !== 'production' && mode !== 'on'))
  // The Subiekt read (09:00 and 20:00, saved as revenue) is opt-in everywhere: only SUBIEKT_BRIDGE_AUTO_SYNC=on starts it.
  const subiekt = process.env.SUBIEKT_BRIDGE_AUTO_SYNC === 'on'
  // Payroll automat: runs in production unless PAYROLL_AUTO_CARRYOVER=off, elsewhere only with =on.
  // Even when the schedule runs, the carry-over and the daily change notice wait until an ADMIN enables
  // the automat; the pay reminder before the last working day (D18) does not wait for the switch.
  const payroll = isPayrollSchedulerEnabledByEnv(process.env)
  const shop = process.env.LIBRARY_SHOP_SYNC === 'on' ||
    (process.env.NODE_ENV === 'production' && process.env.LIBRARY_SHOP_SYNC !== 'off' &&
      (!!process.env.LIBRARY_STUDIO_TOKEN || (!!process.env.LIBRARY_IDOSELL_DOMAIN && !!process.env.LIBRARY_IDOSELL_KEY)))
  const display = process.env.NODE_ENV === 'production' && process.env.DISPLAY_MAINTENANCE !== 'off'
  if (!ksef && !subiekt && !payroll && !shop && !display) return

  const { prisma } = await import('@/lib/prisma')
  if (display) {
    const { startDisplayMaintenance } = await import('@/lib/display/maintenance')
    startDisplayMaintenance(prisma)
  }
  if (shop) {
    const { startShopScheduler } = await import('@/lib/library/shop-service')
    startShopScheduler(prisma)
  }
  if (ksef) {
    const { startKsefAutoSyncScheduler } = await import('@/lib/finance/ksef-auto-sync')
    startKsefAutoSyncScheduler(prisma)
  }
  if (subiekt) {
    const { startSubiektAutoSyncScheduler } = await import('@/lib/finance/subiekt-auto-sync')
    startSubiektAutoSyncScheduler(prisma)
  }
  if (payroll) {
    const { startPayrollAutomationScheduler } = await import('@/lib/payroll/auto-carryover-scheduler')
    startPayrollAutomationScheduler(prisma)
  }
}
