import { describe, expect, it, vi } from 'vitest'
import { issue, limit, revoke, sameOrigin, tooLarge, validate, verifiedGoogle } from './account-guard'
import prisma from './prisma'

vi.mock('./prisma', () => ({ default: {
  user: { findUniqueOrThrow: vi.fn() },
  session: { create: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
} }))

describe('identity boundaries', () => {
  it('requires a verified Google profile and matching subject', () => {
    const claims = { sub: '123', email: 'example@example.test', email_verified: true }
    expect(verifiedGoogle(claims, '123')).toBe(true)
    expect(verifiedGoogle(claims, '456')).toBe(false)
    expect(verifiedGoogle({ ...claims, email_verified: 'true' }, '123')).toBe(false)
    expect(verifiedGoogle({ ...claims, email: '' }, '123')).toBe(false)
  })

  it('rejects legacy, missing, expired, revoked and password-stale sessions', async () => {
    const user = { password: 'synthetic' }
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue(user as never)
    const token = await issue({}, 'owner')
    const row = vi.mocked(prisma.session.create).mock.calls[0][0].data
    const lookup = vi.mocked(prisma.session.findUnique)
    lookup.mockResolvedValue({ ...row, user } as never)
    expect(await validate(token)).toEqual(token)
    expect(await validate({ id: 'owner', sub: 'owner' })).toBeNull()
    expect(await validate({ ...token, id: 'other' })).toBeNull()
    lookup.mockResolvedValue({ ...row, user: { password: 'updated' } } as never)
    expect(await validate(token)).toBeNull()
    lookup.mockResolvedValue({ ...row, user, expires: new Date(0) } as never)
    expect(await validate(token)).toBeNull()
    await revoke('owner', token.sid)
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [token.sid, `google:${token.sid}`] }, userId: 'owner' } })
    lookup.mockResolvedValue(null)
    expect(await validate(token)).toBeNull()
  })

  it('separates actors and lets the window expire', () => {
    vi.useFakeTimers()
    try {
      expect(limit('test', 'a', 1)).toBe(0)
      expect(limit('test', 'a', 1)).toBe(60)
      expect(limit('test', 'b', 1)).toBe(0)
      vi.advanceTimersByTime(60000)
      expect(limit('test', 'a', 1)).toBe(0)
    } finally { vi.useRealTimers() }
  })

  it('checks the actual byte count without consuming the original request', async () => {
    const req = new Request('https://example.test/', { method: 'POST', body: 'é' })
    expect(await tooLarge(req, 1)).toBe(true)
    expect(await tooLarge(req, 2)).toBe(false)
    expect(await req.text()).toBe('é')
  })

  it('requires the configured browser origin, not just the request host', () => {
    vi.stubEnv('NEXTAUTH_URL', 'https://example.test/')
    try {
      const req = (origin: string) => new Request('https://example.test/', { headers: { origin } })
      expect(sameOrigin(req('https://example.test'))).toBe(true)
      expect(sameOrigin(req('https://another.test'))).toBe(false)
    } finally { vi.unstubAllEnvs() }
  })
})
