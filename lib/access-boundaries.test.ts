import { beforeEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/groups/[groupId]/export/route'
import { ownsLinks } from './transaction-scope'
import { groupLinks } from './group-links'

const db = vi.hoisted(() => ({
  userGroup: { findFirst: vi.fn(), count: vi.fn() }, groupTransaction: { findMany: vi.fn() },
  wallet: { findFirst: vi.fn() }, category: { findFirst: vi.fn() }, goal: { findFirst: vi.fn() },
}))
vi.mock('./prisma', () => ({ default: db }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: { id: 'alice' } }) }))
const download = () => GET(new Request('https://example.test/'), { params: Promise.resolve({ groupId: 'g' }) })
const member = { id: 'membership', role: 'MEMBER' }
beforeEach(() => vi.resetAllMocks())

it('rejects a missing membership before loading rows', async () => {
  expect((await download()).status).toBe(404)
  expect(db.groupTransaction.findMany).not.toHaveBeenCalled()
})
it('does not send the file after membership is removed', async () => {
  db.userGroup.findFirst.mockResolvedValueOnce(member).mockResolvedValueOnce(null)
  db.groupTransaction.findMany.mockResolvedValue([])
  const response = await download()
  expect(response.status).toBe(404)
  expect(response.headers.has('Content-Disposition')).toBe(false)
})
it('exports scoped rows with no store', async () => {
  db.userGroup.findFirst.mockResolvedValue(member)
  db.groupTransaction.findMany.mockResolvedValue([{ groupWallet: { name: 'Shared' }, date: new Date(0), amount: 45, type: 'EXPENSE' }])
  const response = await download()
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.text()).toContain(',-45,')
  expect(db.groupTransaction.findMany.mock.calls[0][0].where.groupWallet).toMatchObject({ groupId: 'g', group: { members: { some: { userId: 'alice' } } } })
})
it.each(['wallet','category','goal'] as const)('checks %s against the current owner', async kind => {
  const input = { [kind + 'Id']: 'link' }
  expect(await ownsLinks('alice', input)).toBe(false)
  expect(db[kind].findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'link', userId: 'alice' } }))
  db[kind].findFirst.mockResolvedValue({ id: 'link' })
  expect(await ownsLinks('alice', input)).toBe(true)
})
it('requires membership and personal consent for paid splits', async () => {
  const split = { userId: 'bob', amount: 50 }
  db.userGroup.count.mockResolvedValue(0)
  expect(await groupLinks('g', 'alice', null, [split])).toBe(false)
  db.userGroup.count.mockResolvedValue(1)
  expect(await groupLinks('g', 'alice', null, [split])).toBe(true)
  expect(await groupLinks('g', 'alice', null, [{ ...split, isPaid: true }])).toBe(false)
})
