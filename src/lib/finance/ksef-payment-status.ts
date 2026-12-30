import { KsefReconciliationPolicyError, readKsefPaymentMarker } from '@/lib/invoice-import/ksef-reconciliation-policy'

/**
 * Payment status of a document received from KSeF.
 *
 * The seller marks only what was already paid (`Zaplacono`, `ZnacznikZaplatyCzesciowej`);
 * KSeF has no "unpaid" marker. An invoice whose XML carries a due date and no payment
 * marker is therefore simply to be paid. UNKNOWN is left for documents that really need
 * the owner: XML not read yet, no marker and no due date, or contradictory markers.
 */

export type KsefPaymentState = {
  paymentStatus: 'PAID' | 'UNPAID' | 'PARTIAL' | 'UNKNOWN'
  paidAt: Date | null
}

export function ksefPaymentState(xml: string | null, dueDate: Date | null): KsefPaymentState {
  if (xml === null) return { paymentStatus: 'UNKNOWN', paidAt: null }
  const marker = readKsefPaymentMarker(xml)
  if (marker) {
    return {
      paymentStatus: marker.paymentStatus,
      paidAt: marker.paidAt ? new Date(`${marker.paidAt}T00:00:00.000Z`) : null,
    }
  }
  return { paymentStatus: dueDate ? 'UNPAID' : 'UNKNOWN', paidAt: null }
}

/**
 * Fields to write when a stored document is read from KSeF again. Only an UNKNOWN status is
 * ever replaced: PAID, UNPAID and PARTIAL may come from the owner or from settlements.
 * XML the strict parser rejects settles nothing, so it can still be cached and previewed.
 */
export function resolveUnknownKsefPayment(
  stored: { paymentStatus: string },
  xml: string | null,
  dueDate: Date | null,
): Partial<KsefPaymentState> {
  if (stored.paymentStatus !== 'UNKNOWN') return {}
  try {
    const state = ksefPaymentState(xml, dueDate)
    return state.paymentStatus === 'UNKNOWN' ? {} : state
  } catch (error) {
    if (error instanceof KsefReconciliationPolicyError) return {}
    throw error
  }
}
