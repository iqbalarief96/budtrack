import { NextResponse, NextRequest } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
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
 * Session-authenticated quick capture for the web UI.
 *
 * Same one-line format as the iOS Shortcut route, but the user is taken from
 * the logged-in session instead of an API key, so no secret ever reaches the
 * browser. The client-supplied body only carries the text.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: silakan login dulu.' },
        { status: 401 }
      )
    }

    const body = await req.json().catch(() => ({}))
    const rawText = body?.text
    const operationId = normalizeOperationId(
      body?.operationId ?? body?.idempotencyKey ?? req.headers.get('x-operation-id') ?? req.headers.get('idempotency-key'),
    )

    if (typeof rawText !== 'string' || !rawText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Teks kosong. Contoh: Kopi Kenangan-Makanan-Dompet Utama-28000' },
        { status: 400 }
      )
    }

    const capture = async () =>
      await createSignedLedgerCapture(session.user.id, rawText) ?? await createQuickCaptureTransaction(session.user.id, rawText)

    let result
    let replayed = false
    if (operationId) {
      const operation = await runCaptureOperation({
        key: `web:${session.user.id}:${operationId}`,
        userId: session.user.id,
        source: 'web',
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
    console.error('Quick text capture error:', error)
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
