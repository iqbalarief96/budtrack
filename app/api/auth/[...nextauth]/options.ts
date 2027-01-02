import { PrismaAdapter } from '@next-auth/prisma-adapter'
import { compare } from 'bcrypt'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import { NextAuthOptions } from 'next-auth'
import type { AdapterAccount, AdapterUser } from 'next-auth/adapters'
import prisma from '@/lib/prisma'

import { initialData } from '@/lib/account-defaults'
import { decodeSession, issue, lifetime, revoke, verifiedGoogle } from '@/lib/account-guard'
import { z } from 'zod'

const credentialsSchema = z.object({ email: z.string().trim().email().max(254).toLowerCase(), password: z.string().min(1).max(1024) })

export const authOptions: NextAuthOptions = {
  jwt: { decode: decodeSession },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      allowDangerousEmailAccountLinking: false,
    }),
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' }
      },
      async authorize(credentials) {
        const parsed = credentialsSchema.safeParse(credentials)
        if (!parsed.success) return null
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email } })
        if (!user?.password || !await compare(parsed.data.password, user.password)) return null

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
        }
      }
    })
  ],
  session: {
    strategy: 'jwt',
    maxAge: lifetime,
  },
  cookies: {
    sessionToken: {
      name: `next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
    callbackUrl: {
      name: `next-auth.callback-url`,
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
    csrfToken: {
      name: `next-auth.csrf-token`,
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },
  callbacks: {
    async signIn({ account, profile }) {
      return account?.provider === 'credentials' || (account?.provider === 'google' &&
        verifiedGoogle(profile, account.providerAccountId))
    },
    async session({ session, token }) {
      return {
        ...session,
        expires: new Date(Number(token.deadline)).toISOString(),
        user: {
          ...session.user,
          id: token.sub!,
        }
      }
    }
  },
  events: {
    async signOut({ token }) {
      if (token?.sub && typeof token.sid === 'string') await revoke(token.sub, token.sid)
    },
  },
  pages: {
    signIn: '/auth/signin',
  },
  debug: false,
  secret: process.env.NEXTAUTH_SECRET,
}

// Per-request state: a profile validated for one OAuth callback cannot authorize another.
export function requestOptions(agent = ''): NextAuthOptions {
  let google: { sub: string; email: string } | undefined
  let current: Awaited<ReturnType<typeof decodeSession>> = null
  return {
    ...authOptions,
    jwt: { async decode(params) {
      current = await decodeSession(params)
      return current
    } },
    callbacks: {
      ...authOptions.callbacks,
      async jwt({ token, user }) {
        if (!user) return token
        const next = await issue(token, user.id, agent)
        if (current?.sub === user.id && typeof current.sid === 'string') await revoke(user.id, current.sid)
        return next
      },
      async signIn(args) {
        if (!await authOptions.callbacks!.signIn!(args)) return false
        if (args.account?.provider === 'google' && args.profile?.email) {
          google = { sub: args.account.providerAccountId, email: args.profile.email.toLowerCase() }
        }
        return true
      },
    },
    adapter: {
      ...PrismaAdapter(prisma),
      async createUser({ name, image, email }: Omit<AdapterUser, 'id'>) {
        if (!google || google.email !== email) throw new Error('Invalid identity')
        return prisma.user.create({ data: {
          name, image, email, emailVerified: new Date(), ...initialData(),
          accounts: { create: { type: 'oauth', provider: 'google', providerAccountId: google.sub } },
        } })
      },
      async linkAccount({ userId, provider, providerAccountId, type }: AdapterAccount) {
        const proof = google
        if (!proof || provider !== 'google' || providerAccountId !== proof.sub) throw new Error('Invalid identity')
        const sid = current?.sid
        const subject = current?.sub
        await prisma.$transaction(async db => {
          const existing = await db.account.findUnique({ where: {
            provider_providerAccountId: { provider, providerAccountId },
          } })
          if (existing?.userId === userId) return // atomic first sign-up
          if (existing || subject !== userId || typeof sid !== 'string') throw new Error('Confirmation required')
          const now = new Date()
          const active = await db.session.findFirst({ where: {
            id: sid, userId, expires: { gt: now }, user: { email: proof.email },
          } })
          if (!active) throw new Error('Confirmation required')
          if (await db.account.count({ where: { userId, provider } })) throw new Error('Already linked')
          const permission = await db.session.deleteMany({ where: {
            id: `google:${sid}`, userId, expires: { gt: now },
          } })
          if (permission.count !== 1) throw new Error('Confirmation required')
          await db.account.create({ data: { userId, provider, providerAccountId, type } })
        })
      },
    },
  }
}
