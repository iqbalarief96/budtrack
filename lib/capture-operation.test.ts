import { describe, expect, it } from 'vitest'
import {
  CAPTURE_OPERATION_ID_MAX,
  CaptureOperationConflictError,
  captureRequestHash,
  normalizeOperationId,
} from './capture-operation'

describe('capture operation idempotency keys', () => {
  it('accepts the characters produced by UUIDs and forwarders', () => {
    expect(normalizeOperationId('b7e2c9a1-0f0f-4d7e-9a13-2f4f0a8e9c11')).toBe(
      'b7e2c9a1-0f0f-4d7e-9a13-2f4f0a8e9c11',
    )
    expect(normalizeOperationId('telegram:123456:778899')).toBe('telegram:123456:778899')
    expect(normalizeOperationId('  gmail_abc-123  ')).toBe('gmail_abc-123')
  })

  it('returns null for missing ids so callers can require them', () => {
    expect(normalizeOperationId(undefined)).toBeNull()
    expect(normalizeOperationId(null)).toBeNull()
    expect(normalizeOperationId('   ')).toBeNull()
  })

  it('rejects overlong ids and whitespace', () => {
    expect(() => normalizeOperationId('x'.repeat(CAPTURE_OPERATION_ID_MAX + 1)))
      .toThrow(CaptureOperationConflictError)
    expect(() => normalizeOperationId('two words')).toThrow(CaptureOperationConflictError)
    expect(() => normalizeOperationId('bad/slash')).toThrow(CaptureOperationConflictError)
  })

  it('hashes identical payloads identically and different payloads apart', () => {
    const first = captureRequestHash({ text: 'Kopi-Makanan-Dompet Utama-28000' })
    const second = captureRequestHash({ text: 'Kopi-Makanan-Dompet Utama-28000' })
    const third = captureRequestHash({ text: 'Kopi-Makanan-Dompet Utama-29000' })
    expect(first).toBe(second)
    expect(first).not.toBe(third)
    expect(first).toMatch(/^[a-f0-9]{64}$/)
  })
})
