import prisma from '@/lib/prisma'

export function personalScope(userId: string) {
  return {
    userId, wallet: { userId },
    AND: [
      { OR: [{ categoryId: null }, { category: { userId } }] },
      { OR: [{ goalId: null }, { goal: { userId } }] },
    ],
  }
}

type Links = { walletId?: string; categoryId?: string | null; goalId?: string | null }

export async function ownsLinks(userId: string, { walletId, categoryId, goalId }: Links) {
  if (!userId) return false
  const select = { id: true }
  if (walletId && !await prisma.wallet.findFirst({ where: { id: walletId, userId }, select })) return false
  if (categoryId && !await prisma.category.findFirst({ where: { id: categoryId, userId }, select })) return false
  if (goalId && !await prisma.goal.findFirst({ where: { id: goalId, userId }, select })) return false
  return true
}
