import crypto from 'crypto'
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { detectSavingsBucket } from './savings-detection'
import { findSavingsRuleDestination } from './savings-rules'

export async function resolveAutoSavingsWallet(
  userId: string,
  description: string,
  categoryName?: string | null,
  db: Prisma.TransactionClient = prisma,
) {
  const text = `${description} ${categoryName || ''}`
  const isSavings = /saving|savings|tabungan|menabung/i.test(text)
  if (!isSavings) return null

  const rule = await findSavingsRuleDestination(userId, text, db)
  if (rule) return rule.destinationWallet

  const detected = detectSavingsBucket(description, categoryName || '')
  const existing = await db.wallet.findFirst({ where: { userId, name: detected.label, type: 'SAVINGS' } })
  if (existing) return existing

  return db.wallet.create({
    data: {
      userId,
      name: detected.label,
      type: 'SAVINGS',
      balance: 0,
      icon: detected.icon,
      color: detected.color,
      isDefault: false,
    },
  })
}

export async function createAutoSavingsTransfer(input: {
  userId: string
  sourceTransactionId: string
  sourceWalletId: string
  categoryId?: string | null
  amount: number
  date: Date
  description?: string | null
  categoryName?: string | null
}, db: Prisma.TransactionClient = prisma) {
  const destinationWallet = await resolveAutoSavingsWallet(input.userId, input.description || '', input.categoryName, db)
  if (!destinationWallet) return null

  const existing = await db.transaction.findFirst({
    where: {
      userId: input.userId,
      walletId: destinationWallet.id,
      migrationSourceTransactionId: input.sourceTransactionId,
    },
    select: { id: true, transferPairId: true },
  })
  if (existing) return { wallet: destinationWallet, transactionId: existing.id, created: false, transferPairId: existing.transferPairId }

  const transferPairId = crypto.randomUUID()
  await db.transaction.update({ where: { id: input.sourceTransactionId }, data: { transferPairId } })

  const savingsTransaction = await db.transaction.create({
    data: {
      amount: input.amount,
      type: 'INCOME',
      date: input.date,
      description: `${input.description || ''} (auto-saved)`,
      userId: input.userId,
      walletId: destinationWallet.id,
      categoryId: input.categoryId || undefined,
      migrationSourceTransactionId: input.sourceTransactionId,
      transferPairId,
    },
  })

  await db.wallet.update({ where: { id: destinationWallet.id }, data: { balance: { increment: input.amount } } })

  return { wallet: destinationWallet, transactionId: savingsTransaction.id, created: true, transferPairId }
}
