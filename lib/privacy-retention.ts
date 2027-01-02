import prisma from '@/lib/prisma'

// Strip duplicate payloads, never financial entries, undo links or replay keys.
export async function purgeCopies(userId: string, before: Date) {
  const createdAt = { lt: before }
  await prisma.$transaction([
    prisma.captureOperation.updateMany({
      where: { userId, createdAt, status: 'COMPLETED', resultJson: { not: null } }, data: { resultJson: null },
    }),
    prisma.telegramCaptureLog.updateMany({
      where: { actor: { userId }, createdAt, rawText: { not: '' } }, data: { rawText: '' },
    }),
    prisma.healthMetric.updateMany({
      where: { userId, createdAt, rawPayload: { not: null } }, data: { rawPayload: null },
    }),
  ])
}
let timer: NodeJS.Timeout | undefined
export function schedulePrivacyCleanup() {
  if (timer) return
  const run = async () => {
    try {
      const before = new Date(Date.now() - 30 * 86400000)
      const users = await prisma.user.findMany({ select: { id: true } })
      for (const user of users) await purgeCopies(user.id, before)
    } catch {
      console.warn('[privacy] cleanup failed')
    } finally {
      timer = setTimeout(run, 86400000)
      timer.unref()
    }
  }
  timer = setTimeout(run, 60000)
  timer.unref()
}
