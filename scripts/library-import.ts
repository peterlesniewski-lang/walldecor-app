import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { PrismaClient } from '../src/generated/prisma'
import { applyImport, preview, previewImport, reportCsv } from '../src/lib/library/import'

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      db: { type: 'boolean' },
      apply: { type: 'string' },
      csv: { type: 'string' },
    },
  })
  if (positionals.length !== 1 || values.apply === '')
    throw Error('Użycie: library-import.ts kopia.json [--db] [--apply ID_AUTORA] [--csv raport.csv]')
  const input: unknown = JSON.parse(await readFile(positionals[0], 'utf8'))
  const useDb = values.db || values.apply
  if (useDb && !process.env.DATABASE_URL) throw Error('Ustaw jawnie DATABASE_URL dla wybranej bazy.')
  const db = useDb ? new PrismaClient() : null
  try {
    const result = db
      ? values.apply
        ? await applyImport(db, input, values.apply)
        : await previewImport(db, input)
      : preview(input)
    console.log(
      JSON.stringify(
        { mode: values.apply ? 'apply' : 'preview', batch: result.batch, counts: result.counts },
        null,
        2,
      ),
    )
    if (values.csv) await writeFile(values.csv, reportCsv(result.report), { mode: 0o600, flag: 'wx' })
  } finally {
    await db?.$disconnect()
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
