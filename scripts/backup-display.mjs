// SQLite snapshots and the content-addressed archive belong together.
// No customer identifiers, raw tokens or filenames are written to logs.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, copyFile, mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

process.umask(0o077)
const root = process.env.DISPLAY_FILES_ROOT || '/data/customer-display'
const sql = (db, query) =>
  execFileSync('sqlite3', ['-readonly', '-json', db, query], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  }).trim()
async function hash(file) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(file)) h.update(chunk)
  return h.digest('hex')
}
async function archive(db, dir) {
  if (!sql(db, "SELECT name FROM sqlite_master WHERE type='table' AND name='CustomerDocument'")) return []
  const docs = JSON.parse(sql(db, 'SELECT originalHash,previewHash,pageCount FROM CustomerDocument') || '[]')
  const signed = JSON.parse(
    sql(db, 'SELECT signedHash FROM DocumentConfirmation WHERE signedHash IS NOT NULL') || '[]',
  )
  const files = new Map()
  const pdf = (h) => {
    if (!/^[a-f0-9]{64}$/.test(h)) throw Error('Invalid hash')
    files.set('pdf/' + h + '.pdf', h)
  }
  for (const d of docs) {
    if (d.originalHash) pdf(d.originalHash)
    pdf(d.previewHash)
    if (!Number.isInteger(d.pageCount) || d.pageCount < 1 || d.pageCount > 50)
      throw Error('Invalid page count')
    for (let i = 1; i <= d.pageCount; i++) files.set('pages/' + d.previewHash + '/' + i + '.png', null)
  }
  for (const d of signed) pdf(d.signedHash)
  const manifest = []
  for (const [rel, expected] of files) {
    const source = join(root, rel),
      target = join(dir, rel)
    const checksum = expected || (await hash(source))
    let old
    try {
      old = await hash(target)
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    if (old !== checksum) {
      await mkdir(dirname(target), { recursive: true, mode: 0o700 })
      const tmp = target + '.' + randomUUID()
      await copyFile(source, tmp)
      await chmod(tmp, 0o600)
      if ((await hash(tmp)) !== checksum) throw Error('Backup checksum mismatch')
      await rename(tmp, target)
    }
    manifest.push(checksum + '  ' + rel)
  }
  return manifest
}
async function main() {
  const existing = process.argv[2] === '--snapshot'
  if (!existing && process.argv[2] !== '--daily') throw Error('Expected --daily or --snapshot PATH')
  const url = process.env.DATABASE_URL || ''
  if (!existing && !url.startsWith('file:')) throw Error('SQLite required')
  const live = resolve('prisma', url.slice(5).split('?')[0])
  const folder = existing ? dirname(resolve(process.argv[3])) : join(dirname(live), 'backups')
  const archiveDir = join(folder, 'display-files')
  await mkdir(archiveDir, { recursive: true, mode: 0o700 })
  const output = existing ? resolve(process.argv[3]) : join(folder, 'display-daily.db')
  if (!existing) {
    if (!sql(live, 'SELECT id FROM CustomerDocument LIMIT 1')) return
    try {
      if (Date.now() - (await stat(output)).mtimeMs < 23 * 3600000) return
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
  const db = existing ? output : output + '.' + randomUUID()
  try {
    if (!existing) {
      if (/["\r\n]/.test(db)) throw Error('Invalid path')
      execFileSync('sqlite3', ['-readonly', live, '.timeout 5000', '.backup "' + db + '"'])
      if (JSON.parse(sql(db, 'PRAGMA quick_check'))[0]?.quick_check !== 'ok')
        throw Error('Database integrity check')
    }
    const manifest = await archive(db, archiveDir)
    await writeFile(db + '.display.sha256', manifest.join('\n') + '\n', { mode: 0o600 })
    if (!existing) {
      await rename(db, output)
      await rename(db + '.display.sha256', output + '.display.sha256')
    }
    console.log('Display backup verified (' + manifest.length + ' files).')
  } finally {
    if (!existing) for (const path of [db, db + '.display.sha256']) await unlink(path).catch(() => {})
  }
}
main().catch((e) => {
  console.error(
    'Display backup failed. Check private storage, available space and database.',
    e.code || e.name,
  )
  process.exitCode = 1
})
