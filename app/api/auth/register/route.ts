import { hash } from 'bcrypt'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { initialData } from '@/lib/account-defaults'
import { limit, retry, sameOrigin, tooLarge } from '@/lib/account-guard'

const registration = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(12).max(72).refine(value => Buffer.byteLength(value) <= 72),
}).strict()

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ message: 'Forbidden' }, { status: 403 })
  if (await tooLarge(req, 4096)) return Response.json({ message: 'Payload too large' }, { status: 413 })
  const wait = limit('registration', 'global', 10)
  if (wait) return retry(wait)
  const input = registration.safeParse(await req.json().catch(() => null))
  if (!input.success) return Response.json({
    message: 'Periksa nama dan email. Password minimal 12 karakter dan maksimal 72 byte.',
  }, { status: 400 })
  const { name, email, password } = input.data
  try {
    await prisma.user.create({ data: { name, email, password: await hash(password, 12), ...initialData() } })
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
      return Response.json({ message: 'Pendaftaran gagal' }, { status: 500 })
    }
  }
  return Response.json({ message: 'Silakan masuk dengan akun Anda.' }, { status: 201 })
}
