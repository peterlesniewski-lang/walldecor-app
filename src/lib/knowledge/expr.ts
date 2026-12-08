// A deliberately tiny arithmetic language for numeric quiz answers, e.g. `value`,
// `4000 * value / 100` or `ceil(ceil(4.2 / 0.53) / floor(10.05 / 3.34))`.
// No eval: numbers, + - * / ( ), the variables `value` and `valueTo`, and five functions.

export type RuleValues = { value: number | null; valueTo: number | null }

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  ceil: (x) => Math.ceil(x - 1e-9),
  floor: (x) => Math.floor(x + 1e-9),
  round: (x) => Math.round(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
}

type Token = { type: 'num'; value: number } | { type: 'id'; value: string } | { type: 'op'; value: string }

export class ExprError extends Error {}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  const pattern = /\s*(?:(\d+(?:[.,]\d+)?)|([A-Za-z]+)|([-+*/(),]))/y
  let index = 0
  while (index < source.length) {
    if (/^\s*$/.test(source.slice(index))) break
    pattern.lastIndex = index
    const match = pattern.exec(source)
    if (!match) throw new ExprError(`Nieoczekiwany znak w wyrażeniu: „${source.slice(index, index + 8)}”`)
    if (match[1] !== undefined) tokens.push({ type: 'num', value: Number(match[1].replace(',', '.')) })
    else if (match[2] !== undefined) tokens.push({ type: 'id', value: match[2] })
    else tokens.push({ type: 'op', value: match[3] })
    index = pattern.lastIndex
  }
  return tokens
}

export function evaluateExpr(source: string, values: RuleValues): number {
  const tokens = tokenize(source)
  let position = 0
  const peek = () => tokens[position]
  const isOp = (value: string) => peek()?.type === 'op' && peek().value === value
  const expectOp = (value: string) => {
    if (!isOp(value)) throw new ExprError(`Oczekiwano „${value}” w wyrażeniu`)
    position += 1
  }

  function primary(): number {
    const token = peek()
    if (!token) throw new ExprError('Wyrażenie jest niepełne')
    position += 1
    if (token.type === 'num') return token.value
    if (token.type === 'op' && token.value === '-') return -primary()
    if (token.type === 'op' && token.value === '(') {
      const inner = sum()
      expectOp(')')
      return inner
    }
    if (token.type === 'id') {
      if (token.value === 'value' || token.value === 'valueTo') {
        const resolved = values[token.value]
        if (resolved === null || resolved === undefined) {
          throw new ExprError('Zasada nie ma wartości potrzebnej do wyliczenia odpowiedzi')
        }
        return resolved
      }
      const fn = FUNCTIONS[token.value]
      if (!fn) throw new ExprError(`Nieznana nazwa w wyrażeniu: „${token.value}”`)
      expectOp('(')
      const args = [sum()]
      while (isOp(',')) {
        position += 1
        args.push(sum())
      }
      expectOp(')')
      return fn(...args)
    }
    throw new ExprError(`Nieoczekiwany znak „${token.value}” w wyrażeniu`)
  }

  function product(): number {
    let left = primary()
    while (isOp('*') || isOp('/')) {
      const operator = tokens[position++].value
      const right = primary()
      if (operator === '/' && right === 0) throw new ExprError('Dzielenie przez zero w wyrażeniu')
      left = operator === '*' ? left * right : left / right
    }
    return left
  }

  function sum(): number {
    let left = product()
    while (isOp('+') || isOp('-')) {
      const operator = tokens[position++].value
      const right = product()
      left = operator === '+' ? left + right : left - right
    }
    return left
  }

  const result = sum()
  if (position < tokens.length) throw new ExprError('Wyrażenie ma zbędne znaki na końcu')
  if (!Number.isFinite(result)) throw new ExprError('Wyrażenie nie daje liczby')
  // Remove binary noise such as 0.1 + 0.2.
  return Math.round(result * 1e6) / 1e6
}

/** A numeric question follows the rule automatically only when its answer is derived from the rule's value. */
export function usesRuleValue(expr: string | null | undefined) {
  return !!expr && /\bvalue(To)?\b/.test(expr)
}

/** "7,5", "7.5 zł", " 500 " → number; anything else → null. */
export function parseNumericAnswer(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/\s| /g, '').replace(',', '.').replace(/[^0-9.\-]+$/u, '')
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  return Number(cleaned)
}

export function numericAnswerMatches(given: number | null, expected: number, tolerance = 0) {
  if (given === null) return false
  return Math.abs(given - expected) <= Math.max(tolerance, 1e-6)
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(value)
}

/** "500 zł netto", "5–7 dni", "10%". Empty string when the rule has no value. */
export function formatRuleValue(rule: { value: number | null; valueTo: number | null; unit: string | null }) {
  if (rule.value === null || rule.value === undefined) return ''
  const range =
    rule.valueTo !== null && rule.valueTo !== undefined
      ? `${formatNumber(rule.value)}–${formatNumber(rule.valueTo)}`
      : formatNumber(rule.value)
  if (!rule.unit) return range
  return rule.unit === '%' ? `${range}%` : `${range} ${inflectUnit(rule.unit, rule.valueTo ?? rule.value)}`
}

// Units are stored in the form used with 2–4 ("tygodnie"); other counts need another form ("5 tygodni").
const UNIT_FORMS: Record<string, [one: string, few: string, many: string]> = {
  tygodnie: ['tydzień', 'tygodnie', 'tygodni'],
  miesiące: ['miesiąc', 'miesiące', 'miesięcy'],
  dni: ['dzień', 'dni', 'dni'],
  'dni robocze': ['dzień roboczy', 'dni robocze', 'dni roboczych'],
  próby: ['próba', 'próby', 'prób'],
  warstwy: ['warstwa', 'warstwy', 'warstw'],
  opcje: ['opcja', 'opcje', 'opcji'],
  pytania: ['pytanie', 'pytania', 'pytań'],
}

/** Polish plural form of a known unit for the given count; unknown units and fractions come back unchanged. */
export function inflectUnit(unit: string, count: number) {
  const forms = UNIT_FORMS[unit]
  if (!forms || !Number.isInteger(count)) return unit
  if (count === 1) return forms[0]
  const lastTwo = count % 100
  const last = count % 10
  return last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14) ? forms[1] : forms[2]
}
