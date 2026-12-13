export const twentyOrigin = 'https://crm.walldecor.pl'
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

export type TwentyReference = { externalSystem: 'TWENTY_ZLECENIE' | 'TWENTY_ETAP'; externalId: string }
export type TwentyContact = { firstName: string; lastName: string; email: string; phone: string; city: string }

export function twentyReference(system?: string | null, id?: string | null): TwentyReference | null {
  if ((system !== 'TWENTY_ZLECENIE' && system !== 'TWENTY_ETAP') || !id || !idPattern.test(id)) return null
  return { externalSystem: system, externalId: id.toLowerCase() }
}

export function parseTwentyLink(input: string): TwentyReference | null {
  const match = /^https:\/\/crm\.walldecor\.pl\/object\/(etap|zlecenie)\/([a-f0-9-]+)\/?(?:[?#][^\s]*)?$/i.exec(input.trim())
  if (!match || input.length > 2000) return null
  return twentyReference(match[1].toLowerCase() === 'etap' ? 'TWENTY_ETAP' : 'TWENTY_ZLECENIE', match[2])
}

export function twentyLink(reference: TwentyReference) {
  return twentyOrigin + '/object/' + (reference.externalSystem === 'TWENTY_ETAP' ? 'etap' : 'zlecenie') + '/' + reference.externalId
}
