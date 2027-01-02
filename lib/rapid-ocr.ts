import { request } from 'node:http'
import { z } from 'zod'
import type { ParsedScaleReport } from './health-scale-parser'
import type { ReceiptData } from './receipt-scanner'

const rows = z.array(z.object({ text: z.string().max(1024), score: z.number().min(0).max(1) })).max(400)
type Rows = z.infer<typeof rows>

// Only called with the re-encoded JPEG. Transport failure never triggers cloud fallback.
export function recognize(image: string): Promise<Rows> {
  const bytes = Buffer.from(image.split(',')[1], 'base64')
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: process.env.BUDTRACK_OCR_SOCKET || '/run/budtrack-ocr/worker.sock',
      method: 'POST', path: '/ocr', agent: false, headers: { 'Content-Length': bytes.length } }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('error', reject)
      res.on('data', chunk => {
        body += chunk
        if (body.length > 256 * 1024) res.destroy(new Error('OCR response too large'))
      })
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) throw new Error('OCR unavailable')
          resolve(rows.parse(JSON.parse(body)))
        } catch (err) { reject(err) }
      })
    })
    const deadline = setTimeout(() => req.destroy(new Error('OCR timeout')), 20000)
    req.on('close', () => clearTimeout(deadline))
    req.on('error', reject)
    req.end(bytes)
  })
}

const metrics = {
  weight: ['weight|beratbadan|berat', 15, 350, 'kg'], bmi: ['bmi|imt', 8, 90, ''],
  bodyFat: ['bodyfat|lemaktubuh', 1, 80, '%'], bodyWater: ['bodywater|airtubuh', 10, 90, '%'],
  skeletalMuscle: ['skeletalmuscle|ototrangka', 1, 90, '%'], boneMass: ['bonemass|massatulang', 0, 15, '%'],
  protein: ['protein', 0, 50, '%'], muscleRate: ['musclerate|persentaseotot', 1, 100, '%'],
  visceralFat: ['visceralfat|lemakviseral', 0, 60, 'index'], subcutaneousFat: ['subcutaneousfat|lemaksubkutan', 0, 150, 'kg'],
  leanBodyMass: ['leanbodymass|massatubuhtanpalemak', 5, 300, 'kg'], bmr: ['bmr|metabolismebasal', 400, 6000, 'kcal'],
  bodyAge: ['bodyage|usiatubuh', 1, 120, 'years'], bodyScore: ['bodyscore|skortubuh', 0, 100, ''],
} as const

export function validScale(data: ParsedScaleReport) {
  let n = 0
  for (const [key, [, min, max]] of Object.entries(metrics)) {
    const value = data[key as keyof typeof metrics]
    if (value == null) continue
    if (!Number.isFinite(value) || value < min || value > max ||
      (['bodyAge', 'bodyScore', 'bmr', 'visceralFat'].includes(key) && !Number.isInteger(value))) return false
    n++
  }
  return n >= 3 && data.weight != null && data.bmi != null &&
    (data.leanBodyMass ?? 0) <= data.weight && (data.subcutaneousFat ?? 0) <= data.weight
}

export function localScale(lines: Rows): ParsedScaleReport | null {
  const out: ParsedScaleReport = {}
  for (const { text, score } of lines) {
    const match = /^([^\d+\-]+?)\s*(\d+(?:[.,]\d{1,2})?)\s*([a-z%]*)$/i.exec(text.trim())
    if (!match) continue
    const label = match[1].toLowerCase().replace(/[\s:()]/g, '')
    for (const [name, [aliases,,, unit]] of Object.entries(metrics)) {
      const key = name as keyof typeof metrics
      const labels = aliases.split('|')
      if (!labels.some(l => label === l || label === l + unit)) continue
      if (match[3] && match[3].toLowerCase() !== unit) return null
      if (score < 0.8 || out[key] != null) return null
      out[key] = Number(match[2].replace(',', '.'))
    }
  }
  return validScale(out) ? out : null
}

function rupiah(s: string) {
  if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)$/.test(s)) return 0
  const value = Number(s.replace(/\./g, ''))
  return value <= 1e10 ? value : 0
}

export function localReceipt(lines: Rows): ReceiptData | null {
  const items: ReceiptData['items'] = []
  let total = 0
  let date = ''
  for (const { text, score } of lines) {
    const d = /\b(\d{2})[/-](\d{2})[/-](20\d\d)\b/.exec(text)
    if (d && score >= 0.8) {
      const iso = `${d[3]}-${d[2]}-${d[1]}`
      if (Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso)) date = iso
    }
    const sum = /^(?:grand\s*)?total(?:\s*belanja)?[\s:]*(?:rp\.?)?\s*([\d.]+)$/i.exec(text.trim())
    if (sum) {
      if (score < 0.8 || total) return null
      total = rupiah(sum[1])
      continue
    }
    const item = /^(.{1,100}?)\s+(\d{1,3})\s+(?:[x@]\s*)?([\d.]+)\s+([\d.]+)$/i.exec(text.trim())
    if (!item) continue
    const quantity = Number(item[2]), unit_price = rupiah(item[3]), total_price = rupiah(item[4])
    if (score < 0.8 || !total_price || quantity * unit_price !== total_price) return null
    items.push({ name: item[1], quantity, unit_price, total_price })
  }
  if (!total || total !== items.reduce((sum, i) => sum + i.total_price, 0)) return null
  const store = lines[0].text.slice(0, 100)
  return { transaction: { store_name: store, date, total_amount: total, category: 'Belanja', description: store }, items }
}
