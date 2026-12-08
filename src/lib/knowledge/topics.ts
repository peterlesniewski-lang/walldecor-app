// Topics tie rules, quiz questions and quizzes together: "passed the topic" means
// "passed a quiz that covers it".
export const TOPICS = [
  { key: 'sztukateria', label: 'Sztukateria', group: 'product' },
  { key: 'farby-dekoracyjne', label: 'Farby dekoracyjne', group: 'product' },
  { key: 'tynki', label: 'Tynki i mikrocement', group: 'product' },
  { key: 'farby-scienne', label: 'Farby ścienne', group: 'product' },
  { key: 'tapety', label: 'Tapety i fototapety', group: 'product' },
  { key: 'tkaniny', label: 'Tkaniny', group: 'product' },
  { key: 'scenariusze', label: 'Scenariusze łączone', group: 'product' },
  { key: 'zasady-ogolne', label: 'Zasady firmy i rola', group: 'service' },
  { key: 'salon-telefon', label: 'Klient w salonie i telefon', group: 'service' },
  { key: 'cena-rabaty', label: 'Cena i rabaty', group: 'service' },
  { key: 'maile-oferty', label: 'Maile i oferty', group: 'service' },
  { key: 'zamowienia-platnosci', label: 'Zamówienia, płatności, zwroty', group: 'service' },
  { key: 'dostawcy', label: 'Dostawcy', group: 'service' },
  { key: 'montaz-uslugi', label: 'Montaż i usługi z wykonaniem', group: 'service' },
  { key: 'reklamacje', label: 'Reklamacje i trudne sytuacje', group: 'service' },
  { key: 'architekci', label: 'Architekci i biura projektowe', group: 'service' },
] as const

export type TopicKey = (typeof TOPICS)[number]['key']
export const TOPIC_KEYS = TOPICS.map((topic) => topic.key) as [TopicKey, ...TopicKey[]]

export function topicLabel(key: string) {
  return TOPICS.find((topic) => topic.key === key)?.label ?? key
}

export const SUPPLIER_FIELDS = [
  { key: 'availability', label: 'Jak sprawdzić dostępność' },
  { key: 'ordering', label: 'Jak złożyć zamówienie' },
  { key: 'leadTime', label: 'Termin dostawy' },
  { key: 'samples', label: 'Próbki' },
  { key: 'complaint', label: 'Reklamacja' },
  { key: 'contact', label: 'Kontakt' },
] as const

export type SupplierFieldKey = (typeof SUPPLIER_FIELDS)[number]['key']
export const SUPPLIER_FIELD_KEYS = SUPPLIER_FIELDS.map((field) => field.key) as [SupplierFieldKey, ...SupplierFieldKey[]]

export function supplierFieldLabel(key: string | null | undefined) {
  return SUPPLIER_FIELDS.find((field) => field.key === key)?.label ?? key ?? ''
}

// The customer-service category of the existing Business Wikipedia.
export const CUSTOMER_SERVICE_CATEGORY = 'customer-service'
