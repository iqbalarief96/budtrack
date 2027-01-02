import prisma from '@/lib/prisma'
import { z } from 'zod'

const splitList = z.array(z.object({
  userId: z.string().min(1), isPaid: z.boolean().optional(),
  amount: z.union([z.number(), z.string()]).pipe(z.coerce.number().finite().nonnegative()),
})).max(100)

export async function groupLinks(groupId: string, userId: string, categoryId: unknown, splits: unknown) {
  if (categoryId && (typeof categoryId !== 'string' || !await prisma.category.findFirst({
    where: { id: categoryId, userId }, select: { id: true },
  }))) return false
  const parsed = splitList.safeParse(splits ?? [])
  if (!parsed.success || parsed.data.some(s => s.isPaid && s.userId !== userId)) return false
  const ids = parsed.data.map(s => s.userId)
  return !ids.length || await prisma.userGroup.count({ where: { groupId, userId: { in: ids } } }) === ids.length
}
