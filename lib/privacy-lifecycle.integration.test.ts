import { expect, it } from 'vitest'
import prisma from './prisma'
import { purgeCopies } from './privacy-retention'
import { readChoices } from './privacy-consent'
import { runCaptureOperation, CaptureOperationConflictError } from './capture-operation'
import { publicSettings, resolveChanges } from './settings-privacy'
import { randomUUID } from 'node:crypto'

it.skipIf(process.env.PHASE_F_TEST_DB !== '1' || !process.env.DATABASE_URL?.endsWith('.fixture.db'))(
  'expires only old copies; preserves proof, pending and other accounts', async () => {
    const make = () => prisma.user.create({ data: { email: `${randomUUID()}@example.invalid` } })
    const [a, b] = await Promise.all([make(), make()])
    const userId = a.id
    const createdAt = new Date(Date.now() - 31 * 86400000)
    expect(Object.values(await readChoices(userId)).every(v => !v)).toBe(true)
    await prisma.privacyConsent.create({ data: { userId, chatbot: true } })
    expect(await readChoices(userId)).toMatchObject({ chatbot: true, healthScan: false })
    expect((await readChoices(b.id)).chatbot).toBe(false)
    const row = await prisma.userSettings.create({ data: { userId, provider: 'custom',
      customEndpoint: 'http://127.0.0.1:20128/v1', customApiKey: 'synthetic-only' } })
    const view = publicSettings(row)
    expect(JSON.stringify(view)).not.toContain('synthetic-only')
    expect((await resolveChanges(userId, view)).customApiKey).toBe('synthetic-only')
    const actor = await prisma.telegramActor.create({ data: { userId, telegramId: randomUUID(), role: 'OWNER' } })
    const log = await prisma.telegramCaptureLog.create({ data: { chatId: 'test', actorId: actor.id,
      telegramId: actor.telegramId, createdAt, rawText: 'fixture' } })
    const health = await prisma.healthMetric.create({ data: { userId, createdAt, date: createdAt,
      source: 'manual', rawPayload: 'fixture', weight: 65 } })
    const base = { userId, createdAt, source: 'web', requestHash: 'fixture', resultJson: '{}', status: 'COMPLETED' }
    const key = randomUUID()
    await prisma.captureOperation.createMany({ data: [ { ...base, key }, { ...base, key: key+'b', userId: b.id },
      { ...base, key: key+'pending', status: 'PENDING' }, { ...base, key: key+'new', createdAt: new Date() } ] })
    await purgeCopies(userId, new Date(Date.now() - 30 * 86400000))
    expect(await prisma.captureOperation.count({ where: { key: { startsWith: key }, resultJson: '{}' } })).toBe(3)
    expect(await prisma.healthMetric.findUnique({ where: { id: health.id } })).toMatchObject({ weight: 65, rawPayload: null })
    expect((await prisma.telegramCaptureLog.findUniqueOrThrow({ where: { id: log.id } })).rawText).toBe('')
    await expect(runCaptureOperation({ key, userId, requestHash: 'fixture', source: 'web',
      run: async () => { throw new Error('must not run') } })).rejects.toThrow(CaptureOperationConflictError)
  })
