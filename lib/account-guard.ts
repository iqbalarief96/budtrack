import { createHash, randomUUID } from 'node:crypto'
import { decode, type JWT } from 'next-auth/jwt'
import prisma from '@/lib/prisma'

export const lifetime = 7 * 24 * 60 * 60
const digest = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')

// Single Node process. Expire buckets lazily; never trust forwarded IPs from clients.
const buckets = new Map<string, { count: number; until: number }>()
export function limit(action: string, actor: string, max: number, windowMs = 60000) {
  const now = Date.now()
  const key = digest(action, actor)
  let slot = buckets.get(key)
  if (!slot || slot.until <= now) {
    if (buckets.size >= 4096) {
      for (const [id, entry] of buckets) if (entry.until <= now) buckets.delete(id)
      if (buckets.size >= 4096) return 60
    }
    slot = { count: 0, until: now + windowMs }
    buckets.set(key, slot)
  }
  return ++slot.count > max ? Math.ceil((slot.until - now) / 1000) : 0
}

export function retry(seconds: number) {
  return Response.json({ message: 'Terlalu banyak permintaan. Coba lagi nanti.' }, {
    status: 429, headers: { 'Retry-After': String(seconds), 'Cache-Control': 'no-store' },
  })
}

export function sameOrigin(req: Request) {
  const url = process.env.NEXTAUTH_URL
  return !!url && req.headers.get('origin') === new URL(url).origin
}

export async function tooLarge(req: Request, bytes: number) {
  if (Number(req.headers.get('content-length')) > bytes) return true
  const reader = req.clone().body?.getReader()
  if (!reader) return false
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return false
      total += value.byteLength
      if (total > bytes) return true
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}

// The database holds only a verifier, not the JWT or its random nonce.
function deviceLabel(agent: string) {
  const platform = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android'
    : /Windows/.test(agent) ? 'Windows' : /Macintosh/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : ''
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox|FxiOS/.test(agent) ? 'Firefox'
    : /Chrome|CriOS/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'Browser'
  return [browser, platform].filter(Boolean).join(' · ')
}

export async function issue(token: JWT, userId: string, agent = '') {
  const { password } = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { password: true } })
  const sid = randomUUID()
  const nonce = randomUUID()
  const expires = new Date(Date.now() + lifetime * 1000)
  await prisma.session.deleteMany({ where: { userId, expires: { lte: new Date() } } })
  await prisma.session.create({ data: { id: sid, userId, expires, sessionToken: `${digest(sid, nonce, password)}:${deviceLabel(agent)}` } })
  return { ...token, sub: userId, id: userId, sid, nonce, deadline: expires.getTime() }
}

export async function validate(token: JWT | null) {
  if (!token?.sub || token.id !== token.sub || typeof token.sid !== 'string' || typeof token.nonce !== 'string') return null
  const row = await prisma.session.findUnique({ where: { id: token.sid }, select: {
    userId: true, sessionToken: true, expires: true, user: { select: { password: true } },
  } })
  if (!row || row.userId !== token.sub || row.expires.getTime() <= Date.now() ||
      row.sessionToken.split(':', 1)[0] !== digest(token.sid, token.nonce, row.user.password)) return null
  return token
}

export const decodeSession: typeof decode = async params => validate(await decode(params))
export async function revoke(userId: string, id?: string) {
  await prisma.session.deleteMany({ where: { userId, ...(id === undefined ? {} : { id: { in: [id, `google:${id}`] } }) } })
}

export function verifiedGoogle(profile: unknown, subject: string) {
  const claims = profile as { sub?: unknown; email_verified?: unknown; email?: unknown } | null
  return typeof subject === 'string' && !!subject.trim() && claims?.sub === subject && claims.email_verified === true &&
    typeof claims.email === 'string' && !!claims.email.trim()
}
