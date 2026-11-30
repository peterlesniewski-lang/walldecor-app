import type { Prisma } from '@/generated/prisma'
import { roundMoney } from '@/lib/finance/ksef-inbox'
import { isValidNetForGross } from '@/lib/finance/revenue-net'

type Tx = Pick<Prisma.TransactionClient, 'ksefInvoice' | 'costEvent' | 'financePeriodClose' | 'costAuditLog'>

export type InvoiceNetFillOutcome =
  | { kind: 'success'; invoiceId: string; netAmount: number; vatAmount: number; costEventIds: string[] }
  | { kind: 'error'; status: 400 | 404 | 409; error: string }

const cents = (value: number) => Math.round(value * 100)
const periodLabel = (date: Date) => `${String(date.getUTCMonth() + 1).padStart(2, '0')}.${date.getUTCFullYear()}`

/**
 * Fills the missing net (and VAT) of a PLN document and of the cost events created from it.
 * Never overwrites a net that is already known, never touches a closed period, and keeps
 * net + VAT equal to gross to the grosz. The caller holds the SQLite writer reservation.
 */
export async function fillMissingInvoiceNet(tx: Tx, input: { invoiceId: string; netAmount: number; vatAmount?: number | null; actorId: string }): Promise<InvoiceNetFillOutcome> {
  const invoice = await tx.ksefInvoice.findUnique({ where: { id: input.invoiceId } })
  if (!invoice) return { kind: 'error', status: 404, error: 'Nie znaleziono faktury.' }
  if (invoice.currency.trim().toUpperCase() !== 'PLN') {
    return { kind: 'error', status: 400, error: 'Netto faktury walutowej uzupełnij przez przeliczenie na PLN.' }
  }
  if (invoice.documentStatus === 'CANCELLED') return { kind: 'error', status: 409, error: 'Anulowanej faktury nie można uzupełniać.' }
  if (invoice.netAmount != null) return { kind: 'error', status: 409, error: 'Faktura ma już kwotę netto.' }

  const gross = roundMoney(invoice.grossAmount)
  const net = roundMoney(input.netAmount)
  const vat = input.vatAmount == null ? roundMoney(gross - net) : roundMoney(input.vatAmount)
  if (!isValidNetForGross(gross, net) || vat < 0 || cents(net) + cents(vat) !== cents(gross)) {
    return { kind: 'error', status: 400, error: `Netto i VAT muszą sumować się do brutto ${gross.toFixed(2).replace('.', ',')} zł.` }
  }

  // VOID events are audit history after unapproval; only live costs take the net.
  const events = await tx.costEvent.findMany({
    where: { sourceInvoiceId: invoice.id, status: { in: ['APPROVED', 'DRAFT'] }, netAmount: null },
    select: { id: true, eventDate: true },
  })
  for (const event of events) {
    const closed = await tx.financePeriodClose.findUnique({
      where: { year_month: { year: event.eventDate.getUTCFullYear(), month: event.eventDate.getUTCMonth() + 1 } },
    })
    if (closed) {
      return { kind: 'error', status: 409, error: `Okres ${periodLabel(event.eventDate)} jest zamknięty. Otwórz go ponownie na dashboardzie, aby zmienić koszt.` }
    }
  }

  await tx.ksefInvoice.update({ where: { id: invoice.id }, data: { netAmount: net, vatAmount: vat } })
  for (const event of events) {
    await tx.costEvent.update({ where: { id: event.id }, data: { netAmount: net, vatAmount: vat } })
  }
  await tx.costAuditLog.create({ data: {
    action: 'invoice.net.fill',
    actorId: input.actorId,
    invoiceId: invoice.id,
    costEventId: events[0]?.id ?? null,
    beforeJson: JSON.stringify({ netAmount: invoice.netAmount, vatAmount: invoice.vatAmount }),
    afterJson: JSON.stringify({ netAmount: net, vatAmount: vat, costEventIds: events.map((event) => event.id) }),
  } })
  return { kind: 'success', invoiceId: invoice.id, netAmount: net, vatAmount: vat, costEventIds: events.map((event) => event.id) }
}
