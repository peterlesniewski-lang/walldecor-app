import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { PrismaClient } from '@/generated/prisma'
import { getInstallerInstallationCardData } from '@/lib/installations/installer-card-data'
import { installerTechnicalAnswers } from '@/lib/installations/installer-technical'
import { changeVisitIssue, listVisitIssues } from '@/lib/installations/installer-visit-issues'
import { createAcceptanceDraft, signAcceptanceProtocol } from '@/lib/installations/acceptance-protocol'
import { changeInstallationVisit } from '@/lib/installations/visit-service'
import { buildTileQuestions } from '@/lib/installations/tile-template'
import { expandTileQuestions } from '@/lib/installations/tile-rules'

const directory = mkdtempSync(path.join(tmpdir(), 'walldecor-issues-'))
const databasePath = path.join(directory, 'issues.db')
const db = new PrismaClient({ datasources: { db: { url: 'file:' + databasePath } } })
const orderId = 'order'
const visitId = 'visit'
const viewer = { role: 'INSTALLER' as const, employeeId: 'crew', employeeActive: true, authorized: true }
const report = {
  orderId,
  visitId,
  viewer,
  userId: 'crew',
  action: 'REPORT' as const,
  body: { expectedRevision: 1, message: 'Na ścianie pojawiła się wilgoć.' },
}
const owner = { role: 'EMPLOYEE' as const, employeeId: 'owner', employeeActive: true, authorized: true }

beforeAll(async () => {
  const migrations = path.join(process.cwd(), 'prisma/migrations')
  for (const name of readdirSync(migrations).sort()) {
    const file = path.join(migrations, name, 'migration.sql')
    if (!existsSync(file)) continue
    const result = spawnSync('sqlite3', ['-bail', databasePath], {
      input: readFileSync(file, 'utf8'),
      encoding: 'utf8',
    })
    if (result.status !== 0) throw new Error(result.stderr || result.stdout)
  }
  await db.costCenter.create({ data: { id: 'issues', name: 'Zgłoszenia' } })
  for (const id of ['owner', 'backup', 'outsider', 'crew', 'elsewhere']) {
    const email = id + '@example.test'
    await db.employee.create({
      data: {
        id,
        firstName: id,
        lastName: 'Test',
        email,
        position: 'Test',
        costCenterId: 'issues',
        startDate: new Date('2026-01-01'),
      },
    })
    await db.user.create({
      data: {
        id,
        employeeId: id,
        email,
        name: id,
        role: ['crew', 'elsewhere'].includes(id) ? 'INSTALLER' : 'EMPLOYEE',
        passwordHash: 'none',
      },
    })
  }
  await db.installationOrder.create({
    data: {
      id: orderId,
      number: 'TEST-ISSUES',
      primaryEmployee: { connect: { id: 'owner' } },
      backupEmployee: { connect: { id: 'backup' } },
      addressStreet: 'Sienna',
      addressPostalCode: '00-001',
      addressCity: 'Warszawa',
      client: { create: { name: 'Klient', email: 'client@example.test', phone: '123456789' } },
    },
  })
  for (const id of ['crew', 'elsewhere']) {
    await db.installationRoom.create({ data: { id, orderId, name: 'Salon' } })
    await db.installationScope.create({ data: { id, roomId: id, name: 'Tapeta' } })
    await db.installationScopeAssignment.create({
      data: { orderId, scopeId: id, employeeId: id, createdById: 'owner' },
    })
    await db.installationVisit.create({
      data: {
        id: id === 'crew' ? visitId : 'another',
        orderId,
        status: 'CONFIRMED',
        startsAt: new Date('2026-01-02'),
        endsAt: new Date('2026-01-03'),
        createdById: 'owner',
        scopes: { create: { orderId, scopeId: id } },
      },
    })
  }
  const questions = expandTileQuestions(buildTileQuestions(), 2)
  const template = await db.installationFormTemplate.create({
    data: { name: 'Test', nameKey: 'test', version: 1, familyId: 'tiles' },
  })
  const schemaJson = JSON.stringify({
    questions,
    tileRooms: [
      { id: 'elsewhere', name: 'Salon' },
      { id: 'crew', name: 'Salon' },
    ],
  })
  const snap = await db.installationOrderFormSnapshot.create({
    data: { orderId, templateId: template.id, templateVersion: 1, schemaJson },
  })
  function answer(questionKey: string, questionType: string, value: unknown) {
    return {
      questionKey,
      questionType,
      valueJson: JSON.stringify({ type: questionType, value }),
      normalizedValue: 'private',
    }
  }
  const base = { orderId, formSnapshotId: snap.id }
  const submitted = await db.installationFormSubmission.create({
    data: {
      ...base,
      revisionNumber: 1,
      status: 'DRAFT',
      answers: {
        create: [
          answer('wd_r0_primed', 'YES_NO_UNKNOWN', 'NO'),
          answer('wd_r1_primed', 'YES_NO_UNKNOWN', 'YES'),
          answer('wd_r1_items', 'MULTI', ['Drzwi', 'Okna', 'PRIVATE NOTE']),
          answer('wd_r1_door', 'SINGLE', 'Ukryte'),
          answer('wd_r1_paperDoor', 'YES_NO_UNKNOWN', 'NO'),
          answer('wd_r1_height', 'DIMENSION', '301'),
          answer('wd_r1_damage', 'SINGLE', 'PRIVATE NOTE'),
          answer('wd_note', 'TEXT', 'PRIVATE NOTE'),
        ],
      },
    },
  })
  await db.installationFormSubmission.update({
    where: { id: submitted.id },
    data: { status: 'SUBMITTED', submittedAt: new Date() },
  })
  await db.installationClarification.createMany({
    data: ['primed', 'door', 'paperDoor'].map((key, index) => ({
      orderId, sourceSubmissionId: submitted.id, questionKey: 'wd_r1_' + key,
      reasonCode: 'CLIENT_UNKNOWN', reason: 'Weryfikacja', status: 'RESOLVED',
      resolution: ['Gruntowanie potwierdzone', 'PRIVATE NOTE', 'Drzwi standardowe'][index],
      resolutionNote: 'PRIVATE NOTE', resolvedById: 'owner', resolvedAt: new Date(),
    })),
  })
  await db.installationFormSubmission.create({
    data: {
      ...base,
      revisionNumber: 2,
      status: 'DRAFT',
      answers: { create: [answer('wd_r1_primed', 'YES_NO_UNKNOWN', 'UNKNOWN')] },
    },
  })
})
afterAll(async () => {
  await db.$disconnect()
  rmSync(directory, { recursive: true, force: true })
})

describe('installer visit workflow', () => {
  it('selects only approved answer types, values and rooms of the last submitted form', async () => {
    const card = await getInstallerInstallationCardData(db, orderId, viewer)
    expect(card?.technical).toHaveLength(5)
    expect(card?.technical.filter(item => item.decision).map(item => item.decision)).toEqual(['Gruntowanie potwierdzone'])
    expect(card?.technical).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ roomId: 'crew', key: 'primed', value: 'Tak' }),
        expect.objectContaining({ roomId: 'crew', key: 'items', value: 'Drzwi, Okna', highlight: true }),
        expect.objectContaining({ roomId: 'crew', key: 'height', value: '301 cm' }),
        expect.objectContaining({ roomId: 'crew', key: 'paperDoor', value: 'Nie' }),
      ]),
    )
    expect(JSON.stringify(card)).not.toContain('PRIVATE')
    expect(await installerTechnicalAnswers(db, orderId, 'outsider')).toEqual([])
  })
  it('rejects unauthorized, stale or cross-visit reports', async () => {
    await expect(changeVisitIssue(db, { ...report, visitId: 'another' })).rejects.toMatchObject({
      status: 404,
    })
    await expect(changeVisitIssue(db, { ...report, viewer: owner, userId: 'owner' })).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      changeVisitIssue(db, { ...report, body: { ...report.body, expectedRevision: 2 } }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      changeVisitIssue(db, { ...report, body: { ...report.body, extra: true } }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(changeVisitIssue(db, { ...report, userId: 'elsewhere' })).rejects.toMatchObject({
      status: 403,
    })
    expect(await listVisitIssues(db, orderId, [visitId])).toEqual([])
  })
  it('holds draft, signature and visit completion until the assigned salon resolves the exact issue', async () => {
    const draftInput = { orderId, visitId, installerId: 'crew', groupKey: 'scope:crew' }
    const draft = await createAcceptanceDraft(db, draftInput)
    const issue = await changeVisitIssue(db, report)
    const other = await getInstallerInstallationCardData(db, orderId, { ...viewer, employeeId: 'elsewhere' })
    expect(other?.issues).toEqual([])
    expect((await listVisitIssues(db, orderId, [visitId]))[0]).toMatchObject({
      id: issue.id,
      resolution: null,
    })
    await expect(changeVisitIssue(db, report)).rejects.toMatchObject({ status: 409 })
    const complete = () =>
      changeInstallationVisit(db, orderId, visitId, { action: 'COMPLETE', expectedRevision: 1 }, 'owner')
    await expect(complete()).rejects.toMatchObject({
      fieldErrors: { form: expect.stringContaining('wstrzymana') },
    })
    const image = await sharp(
      Buffer.from(
        '<svg width="650" height="180"><path d="M35 105 Q110 25 180 100 T340 80 Q420 35 540 95" fill="none" stroke="#17252b" stroke-width="4"/></svg>',
      ),
    )
      .png()
      .toBuffer()
    const sign = () =>
      signAcceptanceProtocol(db, draft.id, 'crew', {
        results: [{ scopeId: 'crew', result: 'DONE', note: '' }],
        signature: 'data:image/png;base64,' + image.toString('base64'),
      })
    await expect(sign()).rejects.toThrow('wstrzymana')
    const body = { expectedRevision: 1, issueId: issue.id, message: 'Sprawdzono podłoże i ustalono zakres.' }
    const resolve = { ...report, userId: 'owner', viewer: owner, action: 'RESOLVE' as const, body }
    await expect(changeVisitIssue(db, { ...report, action: 'RESOLVE', body })).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      changeVisitIssue(db, { ...resolve, userId: 'outsider', viewer: { ...owner, employeeId: 'outsider' } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      changeVisitIssue(db, { ...resolve, body: { ...body, issueId: 'stale' } }),
    ).rejects.toMatchObject({ status: 409 })
    await changeVisitIssue(db, resolve)
    await expect(changeVisitIssue(db, resolve)).rejects.toMatchObject({ status: 409 })
    expect((await getInstallerInstallationCardData(db, orderId, viewer))?.issues[0].resolution).toBe(
      body.message,
    )
    expect((await sign()).status).toBe('INSTALLER_SIGNED')
    expect((await complete()).status).toBe('COMPLETED')
    expect(await installerTechnicalAnswers(db, orderId, 'crew')).toEqual([])
    await expect(changeVisitIssue(db, report)).rejects.toMatchObject({ status: 409 })
  })
})
