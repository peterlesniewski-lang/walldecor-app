export type ReportRow = {
  sheet: string
  row: number
  name: string
  reason: string
  action: string
  collectionId: number | null
  pul: string
  jag: string
  webHint: string
  menuHint: string
}
export function reportCsv(report: ReportRow[]) {
  const fields = [
    'sheet',
    'row',
    'name',
    'pul',
    'jag',
    'webHint',
    'menuHint',
    'action',
    'collectionId',
    'reason',
  ] as const
  const quote = (v: unknown) => {
    const s = String(v ?? '')
    return (
      '"' + (/^[\s\p{Cf}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'
    )
  }
  return (
    '\uFEFF' +
    [fields.join(';'), ...report.map((row) => fields.map((k) => quote(row[k])).join(';'))].join('\r\n') +
    '\r\n'
  )
}
