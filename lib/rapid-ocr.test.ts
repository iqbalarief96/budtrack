import { expect, it } from 'vitest'
import { localReceipt, localScale, validScale } from './rapid-ocr'

const rows = (...texts: string[]) => texts.map(text => ({ text, score: 0.95 }))
const report = rows('IMT 21,4', 'Berat Badan 59,6 kg', 'Body Fat % 25.3', 'Visceral Fat Index 0')

it('reads scale labels independently of order and preserves zero', () => {
  expect(localScale(report)).toEqual({ weight: 59.6, bmi: 21.4, bodyFat: 25.3, visceralFat: 0 })
})
it('rejects duplicate, uncertain, incomplete and implausible results', () => {
  expect(localScale([...report, ...rows('Weight kg 69')])).toBeNull()
  expect(localScale([...report, { text: 'BMR 1590', score: 0.4 }])).toBeNull()
  expect(localScale(rows('Weight 58 kg'))).toBeNull()
  expect(localScale([...report, ...rows('Bone mass % 322')])).toBeNull()
  expect(validScale({ bmi: 23, weight: 54, leanBodyMass: 60 })).toBe(false)
})
it('checks each item and grand total before preview', () => {
  const receipt = rows('TOKO UJI', '17/11/2026', 'KOPI SUSU 2 5.000 10.000')
  expect(localReceipt([...receipt, ...rows('TOTALRP 10.000')])?.transaction).toMatchObject({ total_amount: 10000, date: '2026-11-17' })
  expect(localReceipt([...receipt, ...rows('TOTAL 8.000')])).toBeNull()
  expect(localReceipt(rows('KOPI 3 5.000 10.000', 'TOTAL 10.000'))).toBeNull()
  expect(localReceipt([])).toBeNull()
})
