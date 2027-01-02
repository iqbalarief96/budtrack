import prisma from '@/lib/prisma'
import { privacyOptions, purposes, type Purpose, type Choices } from './privacy-options'

export async function readChoices(userId: string): Promise<Choices> {
  const row = await prisma.privacyConsent.findUnique({ where: { userId } })
  return Object.fromEntries(purposes.map(key => [key, row?.[key] === true])) as Choices
}

export async function consentRequired(userId: string, purpose: Purpose) {
  if ((await readChoices(userId))[purpose]) return null
  return Response.json({ success: false, code: 'CONSENT_REQUIRED', purpose,
    error: `Aktifkan “${privacyOptions[purpose][0]}” di Settings → Security terlebih dahulu.` },
    { status: 403, headers: { 'Cache-Control': 'private, no-store' } })
}
