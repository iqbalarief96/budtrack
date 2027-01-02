import { NextResponse, NextRequest } from 'next/server'
import prisma from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { createQuickCaptureTransaction, createSignedLedgerCapture } from '@/lib/quick-capture'
import {
  CaptureOperationConflictError,
  CaptureOperationPendingError,
  captureRequestHash,
  normalizeOperationId,
  runCaptureOperation,
} from '@/lib/capture-operation'

export const dynamic = 'force-dynamic'

/**
 * API-key authenticated quick capture (iOS Shortcuts, automation).
 *
 * The user is resolved from QUICK_CAPTURE_DEFAULT_USER, never from the
 * request body. Parsing and transaction creation live in lib/quick-capture.ts
 * so the session-authenticated web route behaves identically.
 */
export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization')
    const queryKey = req.nextUrl.searchParams.get('key')
    const expectedKey = process.env.QUICK_CAPTURE_API_KEY

    let providedKey = ''
    if (authHeader && authHeader.startsWith('Bearer ')) {
      providedKey = authHeader.substring(7).trim()
    } else if (queryKey) {
      providedKey = queryKey.trim()
    }

    if (!expectedKey || !providedKey || providedKey !== expectedKey) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: API Key salah atau tidak ditemukan.' },
        { status: 401 }
      )
    }

    const defaultEmail = process.env.QUICK_CAPTURE_DEFAULT_USER || 'muhamad.iqbal70@gmail.com'
    const user = await prisma.user.findFirst({
      where: { OR: [{ id: defaultEmail }, { email: defaultEmail }] },
      select: { id: true },
    })

    if (!user) {
      return NextResponse.json(
        { success: false, error: `User dengan email ${defaultEmail} tidak ditemukan.` },
        { status: 404 }
      )
    }

    let rawText = ''
    let operationId: string | null = null
    const headerOperation = req.headers.get('x-operation-id') ?? req.headers.get('idempotency-key')
    const contentType = req.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      const body = await req.json()
      rawText = body.text || body.input || body.query || ''
      operationId = normalizeOperationId(body.operationId ?? body.idempotencyKey ?? headerOperation)
    } else {
      rawText = await req.text()
      operationId = normalizeOperationId(headerOperation)
    }

    if (typeof rawText !== 'string' || !rawText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Payload kosong. Kirim teks atau json {"text": "DESKRIPSI-KATEGORI-DOMPET-JUMLAH"}' },
        { status: 400 }
      )
    }

    const capture = async () =>
      await createSignedLedgerCapture(user.id, rawText) ?? await createQuickCaptureTransaction(user.id, rawText)

    let result
    let replayed = false
    if (operationId) {
      const operation = await runCaptureOperation({
        key: `shortcut:${user.id}:${operationId}`,
        userId: user.id,
        source: 'shortcut',
        requestHash: captureRequestHash({ text: rawText }),
        run: capture,
      })
      result = operation.result
      replayed = operation.replayed
    } else {
      result = await capture()
    }

    if (!replayed) {
      try {
        revalidatePath('/dashboard')
        revalidatePath('/transactions')
      } catch (_) {}
    }

    return NextResponse.json({
      success: true,
      replayed,
      message: result.message,
      data: result.data,
      ...(result.items ? { items: result.items, count: result.items.length } : {}),
    })
  } catch (error: any) {
    console.error('Quick capture error:', error)
    const status = error instanceof CaptureOperationConflictError || error instanceof CaptureOperationPendingError
      ? 409
      : 400
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Terjadi kesalahan sistem saat memproses transaksi.',
      },
      { status }
    )
  }
}
