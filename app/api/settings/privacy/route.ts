import { purgeCopies } from '@/lib/privacy-retention'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { sameOrigin, tooLarge } from '@/lib/account-guard'
import { readChoices } from '@/lib/privacy-consent'
import { purposes } from '@/lib/privacy-options'
import prisma from '@/lib/prisma'

export async function GET() {
  const id = (await getServerSession(authOptions))?.user?.id
  if (!id) return new Response(null, { status: 401 })
  return Response.json(await readChoices(id), { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PUT(req: Request) {
  const userId = (await getServerSession(authOptions))?.user?.id
  if (!userId) return new Response(null, { status: 401 })
  if (!sameOrigin(req)) return new Response(null, { status: 403 })
  if (await tooLarge(req, 1024)) return new Response(null, { status: 413 })
  const body = await req.json().catch(() => null)
  if (!body || !purposes.includes(body.purpose) || typeof body.enabled !== 'boolean' || Object.keys(body).length !== 2) {
    return new Response(null, { status: 400 })
  }
  const change = { [body.purpose]: body.enabled }
  await prisma.privacyConsent.upsert({ where: { userId }, create: { userId, ...change }, update: change })
  return Response.json(await readChoices(userId))
}
export async function DELETE(req: Request) {
  const id = (await getServerSession(authOptions))?.user?.id
  if (!id) return new Response(null, { status: 401 })
  if (!sameOrigin(req)) return new Response(null, { status: 403 })
  await purgeCopies(id, new Date())
  return new Response(null, { status: 204 })
}
