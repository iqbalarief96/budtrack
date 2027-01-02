import crypto from 'crypto'
import prisma from '@/lib/prisma'

export const CAPTURE_OPERATION_ID_MAX = 160

export class CaptureOperationConflictError extends Error {
  status = 409
}

export class CaptureOperationPendingError extends Error {
  status = 409
}

export type CaptureOperationResult<T> = { result: T; replayed: boolean }

/** Stable request fingerprint; key order is fixed by the caller's literal. */
export function captureRequestHash(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function normalizeOperationId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value) return null
  if (value.length > CAPTURE_OPERATION_ID_MAX) {
    throw new CaptureOperationConflictError('ID operasi terlalu panjang (maks 160 karakter).')
  }
  if (!/^[A-Za-z0-9._:@-]+$/.test(value)) {
    throw new CaptureOperationConflictError('ID operasi hanya boleh huruf, angka, . _ : @ -')
  }
  return value
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'
}

/**
 * Run a capture operation at most once for a given key.
 *
 * The row is created BEFORE the financial write. Two concurrent retries with
 * the same key therefore race on the unique constraint, not on a SELECT.
 * Same key + different content is rejected without touching transactions.
 * A row that fails before commit is deleted so the caller can retry; a row
 * that stays PENDING is only re-claimable after a stale timeout.
 */
export async function runCaptureOperation<T>(input: {
  key: string
  userId: string
  source: 'telegram' | 'gmail' | 'shortcut' | 'web'
  requestHash: string
  run: () => Promise<T>
}): Promise<CaptureOperationResult<T>> {
  const { key, userId, source, requestHash, run } = input

  let claimed = false
  try {
    await prisma.captureOperation.create({
      data: { key, userId, source, requestHash, status: 'PENDING' },
    })
    claimed = true
  } catch (error) {
    if (!isUniqueViolation(error)) throw error

    const existing = await prisma.captureOperation.findUnique({ where: { key } })
    if (!existing) throw error

    if (existing.userId !== userId || existing.requestHash !== requestHash) {
      throw new CaptureOperationConflictError(
        'ID operasi sudah dipakai untuk isi berbeda. Pakai ID baru untuk transaksi baru.',
      )
    }

    if (existing.status === 'COMPLETED' && !existing.resultJson) {
      throw new CaptureOperationConflictError('Operasi sudah tercatat. Detail respons tidak disimpan lagi.')
    }
    if (existing.status === 'COMPLETED' && existing.resultJson) {
      return { result: JSON.parse(existing.resultJson) as T, replayed: true }
    }

    // Crash recovery: only take over an old PENDING row, never a fresh one.
    const staleBefore = new Date(Date.now() - 120_000)
    const takeover = await prisma.captureOperation.updateMany({
      where: { key, status: 'PENDING', updatedAt: { lt: staleBefore } },
      data: { updatedAt: new Date() },
    })
    if (takeover.count !== 1) {
      throw new CaptureOperationPendingError('Operasi dengan ID ini masih diproses. Coba lagi sebentar.')
    }
    claimed = true
  }

  if (!claimed) throw new CaptureOperationPendingError('Operasi belum bisa diproses.')

  try {
    const result = await run()
    await prisma.captureOperation.update({
      where: { key },
      data: { status: 'COMPLETED', resultJson: JSON.stringify(result) },
    })
    return { result, replayed: false }
  } catch (error) {
    await prisma.captureOperation.deleteMany({ where: { key, status: 'PENDING' } }).catch(() => {})
    throw error
  }
}
