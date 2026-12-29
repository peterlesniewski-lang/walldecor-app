import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import {
  KsefApiClient,
  KsefApiError,
  describeKsefApiError,
  type KsefEnvironment,
} from '@/lib/finance/ksef-client'
import {
  COLLECTIVE_IDENTIFIER_MIN_INVOICES,
  COLLECTIVE_IDENTIFIER_PATTERN,
  buildTransferTitle,
} from '@/lib/finance/ksef-transfer-title'
import { KsefCollectiveIdentifierSchema } from '@/lib/validations/ksef-inbox'

const KSEF_SETTINGS = ['ksef_enabled', 'ksef_environment', 'ksef_company_nip', 'ksef_token'] as const

function refusal(error: string, status = 400) {
  return NextResponse.json({ error }, { status })
}

/**
 * Asks KSeF for a collective identifier covering the chosen invoices of one seller, so a
 * single transfer can name all of them in its title. The identifier is permanent in KSeF,
 * so every refusal that can be decided locally happens before the call.
 */
export async function POST(req: NextRequest) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const parsed = KsefCollectiveIdentifierSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return refusal('Zaznacz od 2 do 200 faktur jednego dostawcy.')

  const invoiceIds = [...new Set(parsed.data.invoiceIds)]
  const invoices = await prisma.ksefInvoice.findMany({
    where: { id: { in: invoiceIds } },
    select: { id: true, invoiceNumber: true, externalId: true, supplierNip: true, supplierName: true, documentStatus: true },
  })
  if (invoices.length !== invoiceIds.length) return refusal('Część zaznaczonych faktur już nie istnieje. Odśwież listę.', 404)
  if (invoices.some((invoice) => invoice.documentStatus === 'CANCELLED')) {
    return refusal('Wśród zaznaczonych jest anulowana faktura. Odznacz ją.')
  }

  const title = buildTransferTitle(invoices)
  if (title.withoutKsefNumber > 0) {
    return refusal('Identyfikator zbiorczy obejmuje tylko faktury z numerem KSeF. Odznacz dokumenty spoza KSeF.')
  }
  if (title.ksefNumbers.length < COLLECTIVE_IDENTIFIER_MIN_INVOICES) {
    return refusal('Identyfikator zbiorczy wymaga co najmniej dwóch faktur z KSeF.')
  }
  if (!title.canUseCollectiveIdentifier) {
    return refusal('Identyfikator zbiorczy może objąć faktury tylko jednego sprzedawcy.')
  }

  const settings = await prisma.appSetting.findMany({ where: { key: { in: [...KSEF_SETTINGS] } } })
  const map = new Map(settings.map((setting) => [setting.key, setting.value]))
  if (map.get('ksef_enabled') !== 'true') return refusal('Integracja KSeF jest wyłączona w ustawieniach.')
  const token = map.get('ksef_token') ?? ''
  const companyNip = map.get('ksef_company_nip') ?? ''
  const environment = (map.get('ksef_environment') ?? 'test') as KsefEnvironment
  if (!token || !companyNip) return refusal('Brakuje tokena KSeF albo NIP firmy w ustawieniach.')

  let collectiveIdentifierNumber: string | null
  try {
    const client = new KsefApiClient({ environment })
    const authTokens = await client.authenticateWithToken({ companyNip, token })
    collectiveIdentifierNumber = await client.generateCollectiveIdentifier({
      accessToken: authTokens.accessToken.token,
      ksefNumbers: title.ksefNumbers,
    })
  } catch (err) {
    const status = err instanceof KsefApiError && err.status === 429 ? 429 : 502
    const reason = err instanceof KsefApiError
      ? describeKsefApiError(err)
      : err instanceof Error ? err.message : 'Nie udało się połączyć z KSeF.'
    return refusal(`KSeF nie nadał identyfikatora zbiorczego. W tytule przelewu podaj numery KSeF faktur (najwyżej trzy w jednym przelewie). ${reason}`, status)
  }
  if (!collectiveIdentifierNumber || !COLLECTIVE_IDENTIFIER_PATTERN.test(collectiveIdentifierNumber)) {
    return refusal('KSeF zwrócił odpowiedź bez poprawnego identyfikatora zbiorczego. W tytule przelewu podaj numery KSeF faktur.', 502)
  }

  // The identifier already exists in KSeF; a failed audit write must not hide it from the user.
  await prisma.costAuditLog.createMany({
    data: invoices.map((invoice) => ({
      invoiceId: invoice.id,
      action: 'payment.collective-identifier',
      actorId: auth.session.user.id,
      afterJson: JSON.stringify({ collectiveIdentifierNumber, ksefNumbers: title.ksefNumbers }),
    })),
  }).catch(() => undefined)

  return NextResponse.json({ collectiveIdentifierNumber, invoiceCount: title.ksefNumbers.length }, { status: 201 })
}
