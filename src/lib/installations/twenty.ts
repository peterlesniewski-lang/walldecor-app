import { twentyOrigin, twentyReference, type TwentyContact, type TwentyReference } from '@/components/installations/twenty-reference'

type Row = Record<string, unknown>
const unavailable = 'Nie udało się potwierdzić danych w Twenty. Spróbuj ponownie później.'

export class TwentyError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

function row(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function uuid(value: unknown): string {
  const ref = twentyReference('TWENTY_ZLECENIE', text(value))
  if (!ref) throw new TwentyError(422, 'Rekord nie ma prawidłowego powiązania ze zleceniem lub klientem.')
  return ref.externalId
}

async function getRecord(kind: 'etap' | 'zlecenie' | 'person', id: string) {
  const key = process.env.TWENTY_API_KEY?.trim()
  if (!key) throw new TwentyError(503, 'Import z Twenty nie jest skonfigurowany. Możesz zapisać sam link i wpisać dane ręcznie.')
  const collection = { etap: 'etapy', zlecenie: 'zlecenia', person: 'people' }[kind]
  const url = twentyOrigin + '/rest/' + collection + '/' + uuid(id) + '?depth=0'
  // Project only contact fields and never forward the key on a redirect.
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    })
  } catch {
    throw new TwentyError(502, unavailable)
  }
  if (response.status === 404) throw new TwentyError(404, 'Nie znaleziono rekordu w Twenty.')
  if (!response.ok) throw new TwentyError(502, unavailable)
  const result = row(await response.json().catch(() => null))
  const record = row(row(result.data)[kind])
  if (result.errors || text(record.id).toLowerCase() !== id.toLowerCase() || record.deletedAt) {
    throw new TwentyError(502, unavailable)
  }
  return record
}

export async function lookupTwentyContact(reference: TwentyReference): Promise<TwentyContact> {
  const stage = reference.externalSystem === 'TWENTY_ETAP' ? await getRecord('etap', reference.externalId) : null
  if (stage && stage.rodzaj !== 'MONTAZ' && stage.rodzaj !== 'POMIAR') {
    throw new TwentyError(422, 'Wybierz etap montażu lub pomiaru.')
  }
  const task = await getRecord('zlecenie', stage ? uuid(stage.zlecenieId) : reference.externalId)
  const person = await getRecord('person', uuid(task.klientId))
  const name = row(person.name)
  const phones = row(person.phones)
  const local = text(phones.primaryPhoneNumber)
  const code = text(phones.primaryPhoneCallingCode).replace(/\D/g, '')
  return {
    firstName: text(name.firstName), lastName: text(name.lastName), email: text(row(person.emails).primaryEmail),
    phone: !local || local.startsWith('+') || !code ? local : '+' + code + ' ' + local,
    city: text(person.city),
  }
}
