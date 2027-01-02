import { randomUUID } from 'node:crypto'
import { compare } from 'bcrypt'
import { getToken } from 'next-auth/jwt'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { decodeSession, lifetime, limit, retry, revoke, sameOrigin, tooLarge } from '@/lib/account-guard'
import prisma from '@/lib/prisma'

const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('revoke-all') }).strict(),
  z.object({ action: z.literal('revoke'), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('confirm-google'), password: z.string().min(1).max(1024), confirm: z.literal(true) }).strict(),
])

async function identity(req: NextRequest) {
  if (req.headers.has('authorization')) return null
  const token = await getToken({ req, cookieName: 'next-auth.session-token', decode: decodeSession })
  return token?.sub && typeof token.sid === 'string' ? { userId: token.sub, sid: token.sid } : null
}

export async function GET(req: NextRequest) {
  const actor = await identity(req)
  if (!actor) return new Response(null, { status: 401 })
  const rows = await prisma.session.findMany({
    where: { userId: actor.userId, expires: { gt: new Date() }, NOT: { id: { startsWith: 'google:' } } },
    orderBy: { expires: 'desc' },
    select: { id: true, expires: true, sessionToken: true },
  })
  const sessions = rows.map(({ id, expires, sessionToken }) => ({
    id, expires, current: id === actor.sid,
    started: new Date(expires.getTime() - lifetime * 1000),
    device: sessionToken.split(':')[1] || 'Browser',
  })).sort((a, b) => Number(b.current) - Number(a.current))
  const google = await prisma.account.findFirst({
    where: { userId: actor.userId, provider: 'google' }, select: { id: true },
  })
  return Response.json(req.nextUrl.searchParams.get('view') === 'security'
    ? { sessions, linked: Boolean(google) } : sessions, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 })
  if (await tooLarge(req, 4096)) return new Response(null, { status: 413 })
  const actor = await identity(req)
  if (!actor) return new Response(null, { status: 401 })
  const input = action.safeParse(await req.json().catch(() => null))
  if (!input.success) return new Response(null, { status: 400 })
  const { userId, sid } = actor
  if (input.data.action === 'confirm-google') {
    const wait = limit('confirm', userId, 5, 300000)
    if (wait) return retry(wait)
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } })
    if (!user?.password || !await compare(input.data.password, user.password)) return new Response(null, { status: 403 })
    if (await prisma.account.count({ where: { userId, provider: 'google' } })) return new Response(null, { status: 409 })
    const id = `google:${sid}`
    const expires = new Date(Date.now() + 300000)
    await prisma.session.upsert({ where: { id }, update: { expires }, create: { id, userId, expires, sessionToken: randomUUID() } })
  } else {
    await revoke(userId, input.data.action === 'revoke' ? input.data.id : undefined)
  }
  return new Response(null, { status: 204 })
}
