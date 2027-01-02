import { approvedEndpoint } from './approved-endpoint'
import { parseScaleReportImage } from './health-scale-parser'
import { afterEach, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { csvCell } from './csv-cell'
import { cleanOcrImage } from './ocr-image'
import { generateAIResponse, generateVisionResponse } from './ai'

afterEach(() => { vi.unstubAllGlobals() })

it('preserves signed numbers and escapes formula-like text and CSV delimiters', () => {
  expect(csvCell(-45)).toBe('-45')
  for (const prefix of ['=', '+', '-', '@', '＝', '\ufeff\u200b  =']) {
    expect(csvCell(prefix + '1')).toBe("'" + prefix + '1')
  }
  expect(csvCell('Kopi, "teh"\rbaru')).toBe('"Kopi, ""teh""\rbaru"')
  expect(csvCell('Nasi 🍚')).toBe('Nasi 🍚')
})

const png = (width: number) => sharp({ create: { width, height: 12, channels: 3, background: 'white' } })
  .withMetadata().png().toBuffer()

it('re-encodes valid images without metadata', async () => {
  const bytes = await png(16)
  expect((await sharp(bytes).metadata()).exif).toBeDefined()
  const image = await cleanOcrImage('data:image/png;base64,' + bytes.toString('base64'))
  expect(image).toMatch(/^data:image\/jpeg;base64,/)
  const meta = await sharp(Buffer.from(image!.split(',')[1], 'base64')).metadata()
  expect(meta.exif).toBeUndefined()
  expect(meta.width).toBe(16)
})

it('rejects malformed, mislabeled and oversized images', async () => {
  for (const raw of ['data:image/jpeg;base64,' + (await png(12)).toString('base64'),
    'bad!', 'YQ==', (await png(12001)).toString('base64'), 'A'.repeat(12 * 1024 * 1024 + 1)]) {
    expect(await cleanOcrImage(raw)).toBeNull()
  }
})

it('does not send a non-vision provider key to another service', async () => {
  const send = vi.fn()
  vi.stubGlobal('fetch', send)
  await expect(generateVisionResponse({ provider: 'deepseek', apiKey: 'fixture', model: 'test',
    prompt: 'test', imageBase64: 'YQ==' })).rejects.toThrow('Unsupported vision provider')
  expect(send).not.toHaveBeenCalled()
})

it('does not follow redirects or reflect provider bodies', async () => {
  const send = vi.fn(async (_url: string, _init: RequestInit) => new Response('private fixture', { status: 403 }))
  vi.stubGlobal('fetch', send)
  await expect(generateAIResponse({ provider: 'openrouter', apiKey: 'fixture', model: 'test', prompt: 'test' }))
    .rejects.toThrow(/HTTP 403$/)
  expect(send.mock.calls[0][1].redirect).toBe('error')
})

it('restricts gateways to the pinned base and explicitly approved HTTPS addresses', () => {
  vi.stubEnv('BUDTRACK_AI_BASES', 'https://approved.example/v1')
  try {
    expect(approvedEndpoint('https://approved.example/v1/')).toBe('https://approved.example/v1')
    for (const value of [null, '', 'https://other.example/v1', 'https://approved.example/other']) {
      expect(() => approvedEndpoint(value)).toThrow()
    }
  } finally { vi.unstubAllEnvs() }
})

it('sends a synthetic scale fixture to the configured gateway only, with no fallback', async () => {
  const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json({
    choices: [{ message: { content: JSON.stringify({ weight: 70, bodyFat: 0 }) } }],
  }))
  vi.stubGlobal('fetch', send)
  const settings = { provider: 'custom', customEndpoint: 'http://127.0.0.1:20128/v1',
    customApiKey: 'fixture', selectedModel: 'test-model' }
  const result = await parseScaleReportImage('data:image/jpeg;base64,YQ==', settings)
  expect(result).toMatchObject({ weight: 70, bodyFat: 0 })
  expect(send).toHaveBeenCalledOnce()
  const [url, request] = send.mock.calls[0]
  expect(url).toBe(settings.customEndpoint + '/chat/completions')
  expect(request.redirect).toBe('error')
  expect(JSON.parse(String(request.body)).model).toBe(process.env.BUDTRACK_SCALE_MODEL || 'ag/gemini-3.8-flash-high')
  await expect(parseScaleReportImage('YQ==', { ...settings, customEndpoint: '' })).rejects.toThrow()
  expect(send).toHaveBeenCalledOnce()
})
