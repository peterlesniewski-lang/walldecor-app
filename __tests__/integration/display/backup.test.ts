// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
it('restores a matching SQLite snapshot and all document files, and fails closed on corruption', () => {
  const dir = mkdtempSync(join(tmpdir(), 'display-restore-'))
  try {
    const db = join(dir, 'live.db'),
      root = join(dir, 'private'),
      archive = join(dir, 'backups/display-files')
    const hash = (s: string) => createHash('sha256').update(s).digest('hex')
    mkdirSync(join(root, 'pdf'), { recursive: true })
    mkdirSync(join(root, 'pages', hash('preview')), { recursive: true })
    for (const s of ['original', 'preview', 'signed']) writeFileSync(join(root, 'pdf', hash(s) + '.pdf'), s)
    writeFileSync(join(root, 'pages', hash('preview'), '1.png'), 'page')
    execFileSync('sqlite3', [
      db,
      `CREATE TABLE CustomerDocument(id TEXT,originalHash TEXT,previewHash TEXT,pageCount INT);
 INSERT INTO CustomerDocument VALUES('x','${hash('original')}','${hash('preview')}',1);
 CREATE TABLE DocumentConfirmation(signedHash TEXT);
 INSERT INTO DocumentConfirmation VALUES('${hash('signed')}');`,
    ])
    const run = (...args: string[]) =>
      execFileSync(process.execPath, ['scripts/backup-display.mjs', ...args], {
        env: { ...process.env, DATABASE_URL: 'file:' + db, DISPLAY_FILES_ROOT: root },
        stdio: 'pipe',
      })
    run('--daily')
    const recovered = join(dir, 'backups/display-daily.db')
    const signed = execFileSync('sqlite3', [recovered, 'SELECT signedHash FROM DocumentConfirmation'])
      .toString()
      .trim()
    expect(readFileSync(join(archive, 'pdf', signed + '.pdf'), 'utf8')).toBe('signed')
    expect(readFileSync(join(archive, 'pages', hash('preview'), '1.png'), 'utf8')).toBe('page')
    expect(
      readFileSync(recovered + '.display.sha256', 'utf8')
        .trim()
        .split('\n'),
    ).toHaveLength(4)
    writeFileSync(join(archive, 'pdf', signed + '.pdf'), 'broken')
    run('--snapshot', recovered)
    expect(readFileSync(join(archive, 'pdf', signed + '.pdf'), 'utf8')).toBe('signed')
    writeFileSync(join(archive, 'pdf', signed + '.pdf'), 'broken')
    writeFileSync(join(root, 'pdf', signed + '.pdf'), 'broken')
    expect(() => run('--snapshot', recovered)).toThrow()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
