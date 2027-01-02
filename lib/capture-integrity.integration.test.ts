import { describe, it, expect, beforeAll } from 'vitest'
import prisma from '@/lib/prisma'
import { createSignedLedgerCapture, createQuickCaptureTransaction } from '@/lib/quick-capture'
import { handleTelegramUpdate } from '@/lib/telegram-bot'
import { autoTrackTransactionToGoals } from '@/app/api/transactions/auto-track-goals'
import {
  CaptureOperationConflictError,
  captureRequestHash,
  runCaptureOperation,
} from '@/lib/capture-operation'

let userId: string
let mainWalletId: string
let actorId: string

beforeAll(async () => {
  const user = await prisma.user.create({ data: { email: 'phase-e-test@example.local', name: 'Phase E' } })
  userId = user.id
  const wallet = await prisma.wallet.create({
    data: { userId, name: 'Dompet Utama', type: 'MAIN', balance: 1_000_000, isDefault: true },
  })
  mainWalletId = wallet.id
  await prisma.category.createMany({
    data: [
      { userId, name: 'Makanan', type: 'EXPENSE' },
      { userId, name: 'Gaji', type: 'INCOME' },
    ],
  })
  const actor = await prisma.telegramActor.create({
    data: { userId, telegramId: '990001', role: 'OWNER', defaultWalletName: 'Dompet Utama' },
  })
  actorId = actor.id
})

async function snapshot() {
  const [wallet, txCount, savings] = await Promise.all([
    prisma.wallet.findUniqueOrThrow({ where: { id: mainWalletId } }),
    prisma.transaction.count({ where: { userId } }),
    prisma.wallet.count({ where: { userId, type: 'SAVINGS' } }),
  ])
  return { balance: wallet.balance, txCount, savings }
}

const enabled = process.env.PHASE_E_TEST_DB === '1' && Boolean(process.env.DATABASE_URL)

describe.skipIf(!enabled)('Phase E capture integrity (scratch DB only)', () => {
  it('commits a multi-line signed ledger atomically', async () => {
    const before = await snapshot()
    const out = await createSignedLedgerCapture(userId, 'Makanan -\n25.000\n\nMakanan -\n15.000')
    expect(out?.items?.length).toBe(2)
    const after = await snapshot()
    expect(after.txCount).toBe(before.txCount + 2)
    expect(after.balance).toBe(before.balance - 40000)
  })

  it('rolls back every parent, savings child, and wallet write on batch failure', async () => {
    const before = await snapshot()
    await expect(createSignedLedgerCapture(
      userId,
      'Roti -\n10.000\n\nTabungan Emas -\n20.000',
      undefined,
      { onCommitted: async () => { throw new Error('forced rollback') } },
    )).rejects.toThrow('forced rollback')
    const after = await snapshot()
    expect(after.txCount).toBe(before.txCount)
    expect(after.balance).toBe(before.balance)
    expect(after.savings).toBe(before.savings)
  })

  it('replays the same Telegram update_id without double booking', async () => {
    const before = await snapshot()
    const update = {
      update_id: 501,
      message: {
        message_id: 11,
        text: 'Kopi-Makanan-Dompet Utama-28000',
        chat: { id: 777, type: 'private' },
        from: { id: 990001, first_name: 'Test' },
      },
    }
    const first = await handleTelegramUpdate(update)
    const second = await handleTelegramUpdate(update)
    expect(first.text).toContain('Tercatat')
    expect(second.text).toBe(first.text)
    const after = await snapshot()
    expect(after.txCount).toBe(before.txCount + 1)
    expect(after.balance).toBe(before.balance - 28000)
    expect(await prisma.telegramCaptureLog.count({ where: { telegramId: '990001' } })).toBe(1)
    expect(await prisma.captureOperation.count({ where: { key: 'telegram:bot:501' } })).toBe(1)

    const conflict = await handleTelegramUpdate({
      ...update,
      message: { ...update.message, message_id: 12, text: 'Nasi-Makanan-Dompet Utama-9000' },
    })
    expect(conflict.text).toBeNull()
    expect((await snapshot()).txCount).toBe(after.txCount)
  })

  it('keeps /batal idempotent and retains the operation proof + reverted log', async () => {
    const cancel = {
      update_id: 502,
      message: {
        message_id: 13,
        text: '/batal',
        chat: { id: 777, type: 'private' },
        from: { id: 990001, first_name: 'Test' },
      },
    }
    const before = await snapshot()
    const first = await handleTelegramUpdate(cancel)
    const second = await handleTelegramUpdate(cancel)
    expect(first.text).toBe(second.text)
    const after = await snapshot()
    expect(after.txCount).toBe(before.txCount - 1)
    expect(after.balance).toBe(before.balance + 28000)
    const logs = await prisma.telegramCaptureLog.findMany({ where: { telegramId: '990001' } })
    expect(logs).toHaveLength(1)
    expect(logs[0].status).toBe('REVERTED')
    expect(await prisma.captureOperation.count({ where: { key: 'telegram:bot:501' } })).toBe(1)
    expect(actorId).toBeTruthy()
  })

  it('dedupes Gmail messageId, replays result, and rejects same id with different payload', async () => {
    const run = () => createQuickCaptureTransaction(userId, 'ignored', {
      amount: 50000,
      description: 'Gmail Test',
      categoryName: 'Gaji',
      walletName: 'Dompet Utama',
      forceType: 'INCOME',
    })
    const key = `gmail:${userId}:msg-abc-1`
    const hash = captureRequestHash({ amount: 50000, description: 'Gmail Test' })
    const before = await snapshot()
    const first = await runCaptureOperation({ key, userId, source: 'gmail', requestHash: hash, run })
    const second = await runCaptureOperation({ key, userId, source: 'gmail', requestHash: hash, run })
    expect(first.replayed).toBe(false)
    expect(second.replayed).toBe(true)
    expect(second.result.data.id).toBe(first.result.data.id)
    const after = await snapshot()
    expect(after.txCount).toBe(before.txCount + 1)
    expect(after.balance).toBe(before.balance + 50000)
    await expect(runCaptureOperation({
      key, userId, source: 'gmail', requestHash: captureRequestHash({ amount: 99000 }), run,
    })).rejects.toBeInstanceOf(CaptureOperationConflictError)
    expect((await snapshot()).txCount).toBe(after.txCount)
  })

  it('does not lose concurrent goal increments or leave status stale', async () => {
    const category = await prisma.category.create({
      data: { userId, name: 'Goal Test', type: 'EXPENSE' },
    })
    const goal = await prisma.goal.create({
      data: { userId, name: 'Race Goal', target: 100000, current: 0, category: 'SAVINGS', status: 'ONGOING' },
    })
    await prisma.goalCategory.create({ data: { goalId: goal.id, categoryId: category.id } })
    const wallet = await prisma.wallet.findUniqueOrThrow({ where: { id: mainWalletId } })
    const makeTx = () => prisma.transaction.create({
      data: { userId, walletId: wallet.id, categoryId: category.id, amount: 60000, type: 'INCOME', description: 'race', date: new Date() },
    })
    const [txA, txB] = await Promise.all([makeTx(), makeTx()])
    await Promise.all([
      autoTrackTransactionToGoals(txA.id, category.id, userId, 60000, 'INCOME', 'race A', txA.date),
      autoTrackTransactionToGoals(txB.id, category.id, userId, 60000, 'INCOME', 'race B', txB.date),
    ])
    const after = await prisma.goal.findUniqueOrThrow({ where: { id: goal.id } })
    expect(after.current).toBe(120000)
    expect(after.status).toBe('COMPLETED')
    expect(await prisma.goalActivity.count({ where: { goalId: goal.id } })).toBe(2)
  })
})
