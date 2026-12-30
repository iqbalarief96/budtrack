import { describe, expect, it } from 'vitest'
import { stripOwnMention } from './telegram-bot'
import { parseSignedLedger } from './signed-ledger'
import { parseAnyCapture, tryParseDateToken } from './quick-capture'

const SAMPLE = `Gaji Bulanan +
5.123.456

CC -
432.100

kontrakan -
1.200.000

alat tulis -
24.000

Buku tulis -
75.250`

describe('parseSignedLedger', () => {
  it('preserves blank lines during Telegram mention removal, including mixed directions', () => {
    const text = SAMPLE.replace(/ [+-]/g, ' 1/1/27')
    for (const raw of [text, `@bud_bot\r\n${text.replace('CC ', 'CC - ').replace(/\n/g, '\r\n')}`]) {
      const entries = parseSignedLedger(stripOwnMention(raw, { username: 'bud_bot' }))
      expect(entries?.map(e => e.amount)).toEqual([5123456, 432100, 1200000, 24000, 75250])
      expect(entries?.[0].description).toBe('Gaji Bulanan')
    }
  })

  it('keeps the sign as the transaction direction and Indonesian thousands intact', () => {
    expect(parseSignedLedger(SAMPLE)).toEqual([
      { description: 'Gaji Bulanan', amount: 5123456, type: 'INCOME' },
      { description: 'CC', amount: 432100, type: 'EXPENSE' },
      { description: 'kontrakan', amount: 1200000, type: 'EXPENSE' },
      { description: 'alat tulis', amount: 24000, type: 'EXPENSE' },
      { description: 'Buku tulis', amount: 75250, type: 'EXPENSE' },
    ])
  })

  it('keeps a date after the sign without putting it in the description', () => {
    const parsed = parseSignedLedger(`Gaji Bulanan + 1/1/27
5.123.456

CC - 1/1/27
432.100`)
    expect(parsed).toEqual([
      { description: 'Gaji Bulanan', amount: 5123456, type: 'INCOME', dateText: '1/1/27' },
      { description: 'CC', amount: 432100, type: 'EXPENSE', dateText: '1/1/27' },
    ])
    const date = tryParseDateToken('1/1/27', new Date(2026, 11, 30, 12))
    expect(date?.getFullYear()).toBe(2027)
    expect(date?.getMonth()).toBe(0)
    expect(date?.getDate()).toBe(1)
  })

  it('accepts a unicode minus and a decimal comma', () => {
    expect(parseSignedLedger('Refund −\n12.500,50')).toEqual([
      { description: 'Refund', amount: 12500.5, type: 'EXPENSE' },
    ])
  })

  it('reads a date without a sign and leaves the direction unset', () => {
    expect(parseSignedLedger(`Gaji Bulanan 1/1/27
5.123.456

CC 1/1/27
432.100`)).toEqual([
      { description: 'Gaji Bulanan', amount: 5123456, dateText: '1/1/27' },
      { description: 'CC', amount: 432100, dateText: '1/1/27' },
    ])
  })

  it('rejects a dangling sign, an unsigned amount, and ordinary capture text', () => {
    expect(parseSignedLedger('Gaji +\n5.123.456\nCC -')).toBeNull()
    expect(parseSignedLedger('5.123.456')).toBeNull()
    expect(parseSignedLedger('Kopi Kenangan-Makanan-Dompet Utama-28000')).toBeNull()
    expect(parseSignedLedger('makan siang 35rb')).toBeNull()
  })
})

describe('existing capture contract', () => {
  it('still owns strict and natural one-line text', () => {
    const strict = parseAnyCapture('Kopi Kenangan-Makanan-Dompet Utama-28000', new Date('2026-12-28T12:00:00+07:00'))
    expect(strict).toMatchObject({ description: 'Kopi Kenangan', rawCategory: 'Makanan', rawWallet: 'Dompet Utama', amount: 28000 })

    const natural = parseAnyCapture('makan siang 35rb', new Date('2026-12-28T12:00:00+07:00'))
    expect(natural.amount).toBe(35000)
    expect(natural.rawWallet).toBe('')
  })
})
