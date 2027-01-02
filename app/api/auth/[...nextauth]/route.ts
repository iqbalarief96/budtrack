import NextAuth from 'next-auth'
import type { NextRequest } from 'next/server'
import { limit, retry, sameOrigin, tooLarge } from '@/lib/account-guard'
import { requestOptions } from './options'

type Context = { params: Promise<{ nextauth: string[] }> }

export function GET(req: NextRequest, context: Context) {
  return NextAuth(req, context, requestOptions(req.headers.get('user-agent') ?? ''))
}

export async function POST(req: NextRequest, context: Context) {
  if (!sameOrigin(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })
  if (await tooLarge(req, 16384)) return Response.json({ error: 'Payload too large' }, { status: 413 })
  const [action, provider] = (await context.params).nextauth
  if (action === 'callback' && provider === 'credentials') {
    const busy = limit('login', 'global', 60)
    if (busy) return retry(busy)
    try {
      const body = req.clone()
      const email = req.headers.get('content-type')?.startsWith('application/json')
        ? (await body.json()).email : (await body.formData()).get('email')
      if (typeof email !== 'string') throw new Error()
      const wait = limit('credentials', email.trim().toLowerCase(), 8, 300000)
      if (wait) return retry(wait)
    } catch {
      return Response.json({ error: 'Invalid request' }, { status: 400 })
    }
  }
  return NextAuth(req, context, requestOptions(req.headers.get('user-agent') ?? ''))
}
