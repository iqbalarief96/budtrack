import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { limit, retry } from '@/lib/account-guard'
import prisma from '@/lib/prisma'

function cell(value: string) {
  const text = /^\s*[=+@-]/.test(value) ? "'" + value : value
  return `"${text.replace(/"/g, '""')}"`
}

export async function GET(
  request: Request, { params }: { params: Promise<{ groupId: string }> },
) {
  const userId = (await getServerSession(authOptions))?.user?.id
  if (!userId) return new Response(null, { status: 401 })
  const { groupId } = await params
  const wait = limit('group-export', userId, 5)
  if (wait) return retry(wait)
  const where = { groupId, userId, role: { in: ['OWNER', 'ADMIN', 'MEMBER'] } }
  const denied = () => Response.json({ error: 'Group not found' }, { status: 404 })
  try {
    const member = await prisma.userGroup.findFirst({ where, select: { id: true, role: true } })
    if (!member) return denied()
    const rows = await prisma.groupTransaction.findMany({
      where: { groupWallet: { groupId, group: { members: { some: { ...where, id: member.id } } } } },
      select: { groupWallet: { select: { name: true } }, date: true, description: true,
        amount: true, type: true, category: { select: { name: true } } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }], take: 10001,
    })
    if (rows.length > 10000) return Response.json({ error: 'Export limit exceeded' }, { status: 413 })
    const csv = ['Wallet Name,Date,Description,Amount,Category', ...rows.map(row => [
      cell(row.groupWallet.name), row.date.toISOString(), cell(row.description ?? ''),
      row.type === 'EXPENSE' ? -row.amount : row.amount, cell(row.category?.name ?? ''),
    ].join(','))].join('\r\n')
    if (!await prisma.userGroup.findFirst({ where: { ...where, ...member }, select: { id: true } })) return denied()
    return new Response(csv, { headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="group-${encodeURIComponent(groupId)}-export.csv"`,
    } })
  } catch {
    return Response.json({ error: 'Export failed' }, { status: 500 })
  }
}
