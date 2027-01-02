import { approvedEndpoint } from '@/lib/approved-endpoint'
import { publicSettings, resolveChanges } from '@/lib/settings-privacy'
import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import prisma from '@/lib/prisma'

// GET /api/settings
export async function GET() {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const settings = await prisma.userSettings.findUnique({
      where: {
        userId: session.user.id
      }
    })

    return NextResponse.json(publicSettings(settings))
  } catch (error) {
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

// PUT /api/settings
export async function PUT(request: Request) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const body = await resolveChanges(session.user.id, await request.json()).catch(() => null)
    if (!body) return NextResponse.json({ error: 'Periksa provider dan isi ulang kunci bila tujuan berubah.' }, { status: 400 })
    const { currency, language, theme, colorTheme, provider, apiKey, deepseekApiKey, openrouterApiKey, zaiApiKey, customApiKey, openaiApiKey, geminiApiKey, googleVisionCredentials, customEndpoint, selectedModel } = body as Partial<import('@prisma/client').UserSettings>
    const normalizedCustomEndpoint = typeof customEndpoint === 'string' ? customEndpoint.trim() : ''
    const effectiveProvider = normalizedCustomEndpoint ? 'custom' : provider
    const effectiveCustomApiKey = effectiveProvider === 'custom' ? (customApiKey || apiKey) : customApiKey
    const savedCustomEndpoint = effectiveProvider === 'custom' ? normalizedCustomEndpoint : null

    if (effectiveProvider === 'custom') {
      try { approvedEndpoint(savedCustomEndpoint) } catch {
        return NextResponse.json({ error: 'Endpoint AI belum disetujui.' }, { status: 400 })
      }
    }
    // First check if user exists
    const user = await prisma.user.findUnique({
      where: {
        id: session.user.id
      }
    })

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      )
    }

    // Then try to update or create settings
    const settings = await prisma.$transaction(async tx => {
      const previous = await tx.userSettings.findUnique({ where: { userId: user.id } })
      if (previous && (previous.provider !== effectiveProvider || previous.customEndpoint !== savedCustomEndpoint)) {
        await tx.privacyConsent.deleteMany({ where: { userId: user.id } })
      }
      return tx.userSettings.upsert({
      where: {
        userId: session.user.id
      },
      update: {
        currency,
        language,
        theme,
        colorTheme,
        provider: effectiveProvider,
        apiKey,
        deepseekApiKey,
        openrouterApiKey,
        zaiApiKey,
        customApiKey: effectiveCustomApiKey,
        openaiApiKey,
        geminiApiKey,
        googleVisionCredentials,
        customEndpoint: savedCustomEndpoint,
        selectedModel
      },
      create: {
        userId: session.user.id,
        currency,
        language,
        theme,
        colorTheme,
        provider: effectiveProvider,
        apiKey,
        deepseekApiKey,
        openrouterApiKey,
        zaiApiKey,
        customApiKey: effectiveCustomApiKey,
        openaiApiKey,
        geminiApiKey,
        googleVisionCredentials,
        customEndpoint: savedCustomEndpoint,
        selectedModel
      }
      })
    })

    return NextResponse.json(publicSettings(settings))
  } catch (error) {
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}