import { PrismaAdapter } from '@auth/prisma-adapter'
import { compare } from 'bcrypt'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import { NextAuthOptions } from 'next-auth'
import prisma from '@/lib/prisma'

const DEFAULT_CATEGORIES = [
  { name: 'Makanan', type: 'EXPENSE', color: '#F44336' },
  { name: 'Transportasi', type: 'EXPENSE', color: '#FF9800' },
  { name: 'Hiburan', type: 'EXPENSE', color: '#9C27B0' },
  { name: 'Belanja', type: 'EXPENSE', color: '#4CAF50' },
  { name: 'Tagihan', type: 'EXPENSE', color: '#2196F3' },
  { name: 'Kebutuhan', type: 'EXPENSE', color: '#607D8B' },
  { name: 'Gaji', type: 'INCOME', color: '#4CAF50' },
  { name: 'Bonus', type: 'INCOME', color: '#8BC34A' },
  { name: 'Hadiah', type: 'INCOME', color: '#CDDC39' },
  { name: 'Pendapatan Lain', type: 'INCOME', color: '#009688' },
]

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID ?? '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      // Google selalu verifikasi email; izinkan link ke akun email/password yang sudah ada
      allowDangerousEmailAccountLinking: true,
    }),
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' }
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          return null
        }

        const user = await prisma.user.findUnique({
          where: {
            email: credentials.email
          }
        })

        if (!user || !user.password) {
          return null
        }

        const isPasswordValid = await compare(
          credentials.password,
          user.password
        )

        if (!isPasswordValid) {
          return null
        }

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
    async jwt({ token, user, account }) {
      if (user) {
        return {
          ...token,
          id: user.id,
        }
      }
      return token
    },
    async session({ session, token }) {
      return {
        ...session,
        user: {
          ...session.user,
          id: token.id,
        }
      }
    }
  },
  events: {
    // next-auth v4 memanggil createUser juga saat LINK akun Google ke user email yang sudah ada,
    // jadi bikin idempotent: cuma isi kalau belum punya wallet/kategori.
    async createUser({ user }) {
      if ((await prisma.wallet.count({ where: { userId: user.id } })) === 0) {
        await prisma.wallet.create({
          data: { name: 'Dompet Utama', balance: 0, isDefault: true, userId: user.id },
        })
      }
      if ((await prisma.category.count({ where: { userId: user.id } })) === 0) {
        await prisma.category.createMany({
          data: DEFAULT_CATEGORIES.map((c) => ({ ...c, userId: user.id })),
        })
      }
    },
  },
  pages: {
    signIn: '/auth/signin',
  },
  debug: process.env.NODE_ENV === 'development',
  secret: process.env.NEXTAUTH_SECRET,
  // Trust any host in development (allows localhost and IP addresses)
  // In production, NextAuth will only trust the NEXTAUTH_URL for security
  trustHost: process.env.NODE_ENV === 'development',
} 
