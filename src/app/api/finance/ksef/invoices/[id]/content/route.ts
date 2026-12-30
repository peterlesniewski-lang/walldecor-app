import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireFinanceAdmin } from '@/lib/finance/finance-access'
import {
  KsefApiClient,
  KsefApiError,
  dateFromKsefDate,
  describeKsefApiError,
  type KsefEnvironment,
} from '@/lib/finance/ksef-client'
import { parseKsefInvoiceXmlDetails } from '@/lib/finance/ksef-xml-details'
import { SUBIEKT_SOURCE } from '@/lib/finance/subiekt-purchase-matching'
import { closesWithoutDueDate } from '@/lib/finance/invoice-open-amount'

const KSEF_SETTINGS = [
  'ksef_enabled',
  'ksef_environment',
  'ksef_company_nip',
  'ksef_token',
] as const

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireFinanceAdmin()
  if (auth.error) return auth.error

  const { id } = await params
  const invoice = await prisma.ksefInvoice.findUnique({ where: { id } })
  if (!invoice) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
  // externalId of a Subiekt GT import is `subiekt:<dok_Id>`, not a KSeF number: never ask KSeF for it.
  // 400 like the other "this invoice has no KSeF XML" case below.
  if (invoice.source === SUBIEKT_SOURCE) {
    return NextResponse.json({ error: 'Faktura z Subiekta GT nie ma XML KSeF.' }, { status: 400 })
  }
  if (invoice.xmlContent) {
    return NextResponse.json({
      invoiceId: invoice.id,
      ksefNumber: invoice.externalId,
      xml: invoice.xmlContent,
      invoice,
      cached: true,
    })
  }
  if (!invoice.externalId) {
    return NextResponse.json({ error: 'Ta faktura nie ma numeru KSeF do pobrania XML.' }, { status: 400 })
  }

  const settings = await prisma.appSetting.findMany({
    where: { key: { in: [...KSEF_SETTINGS] } },
  })
  const map = new Map(settings.map((setting) => [setting.key, setting.value]))
  if (map.get('ksef_enabled') !== 'true') {
    return NextResponse.json({ error: 'Integracja KSeF jest wyłączona w ustawieniach.' }, { status: 400 })
  }

  const token = map.get('ksef_token') ?? ''
  const companyNip = map.get('ksef_company_nip') ?? ''
  const environment = (map.get('ksef_environment') ?? 'test') as KsefEnvironment
  if (!token || !companyNip) {
    return NextResponse.json({ error: 'Brakuje tokena KSeF albo NIP firmy w ustawieniach.' }, { status: 400 })
  }

  try {
    const client = new KsefApiClient({ environment })
    const authTokens = await client.authenticateWithToken({ companyNip, token })
    const xml = await client.downloadInvoiceXml({
      accessToken: authTokens.accessToken.token,
      ksefNumber: invoice.externalId,
    })
    const details = parseKsefInvoiceXmlDetails(xml)
    const dueDate = dateFromKsefDate(details.paymentDueDate)
    const bankAccount = details.bankAccounts[0] ?? null
    const fetchedAt = new Date()
    const updatedInvoice = await prisma.ksefInvoice.update({
      where: { id: invoice.id },
      data: {
        dueDate: dueDate ?? invoice.dueDate,
        bankAccount: bankAccount ?? invoice.bankAccount,
        paymentDetailsFetchedAt: fetchedAt,
        xmlContent: xml,
        xmlFetchedAt: fetchedAt,
        ...(!dueDate && !invoice.dueDate && closesWithoutDueDate(invoice)
          ? { paymentStatus: 'PAID', paidAt: invoice.paidAt ?? invoice.issueDate }
          : {}),
      },
    })

    return NextResponse.json({
      invoiceId: invoice.id,
      ksefNumber: invoice.externalId,
      xml,
      invoice: updatedInvoice,
    })
  } catch (err) {
    if (err instanceof KsefApiError && err.status === 429) {
      return NextResponse.json(
        {
          error: `XML tej faktury nie jest jeszcze w lokalnym cache, a KSeF odrzucił pobranie online limitem. Uruchom uzupełnianie cache XML po czasie z komunikatu KSeF. ${describeKsefApiError(err)}`,
        },
        { status: 429 }
      )
    }

    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Nie udało się pobrać treści faktury z KSeF.' },
      { status: 502 }
    )
  }
}
