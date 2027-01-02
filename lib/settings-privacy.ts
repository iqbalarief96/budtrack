import prisma from '@/lib/prisma'
import type { UserSettings } from '@prisma/client'
import { approvedEndpoint } from './approved-endpoint'

const fields = { custom: 'customApiKey', deepseek: 'deepseekApiKey', openrouter: 'openrouterApiKey',
  zai: 'zaiApiKey', openai: 'openaiApiKey', gemini: 'geminiApiKey' } as const
const mask = '••••••••'
export function publicSettings(row: UserSettings | null) {
  if (!row) return {}
  const { currency, language, theme, colorTheme, provider, selectedModel, customEndpoint } = row
  return { currency, language, theme, colorTheme, provider, selectedModel,
    customEndpoint: provider === 'custom' ? customEndpoint : null,
    ...Object.fromEntries(['apiKey', ...Object.values(fields), 'googleVisionCredentials'].map(k =>
      [k, row[k as keyof UserSettings] ? mask : ''])) }
}

export function visionPath(id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid owner')
  return `credentials/vision-${id}.json`
}

export async function providerSecret(id: string, provider: string, submitted: string, base?: string) {
  if (submitted !== mask) return typeof submitted === 'string' ? submitted : ''
  const row = await prisma.userSettings.findUnique({ where: { userId: id } })
  if (!row || !Object.hasOwn(fields, provider)) return ''
  if (provider === 'custom' && approvedEndpoint(row.customEndpoint) !== approvedEndpoint(base)) return ''
  return row[fields[provider as keyof typeof fields]] || (row.provider === provider ? row.apiKey : '')
}

export async function resolveChanges(userId: string, body: Record<string, unknown>) {
  const row = await prisma.userSettings.findUnique({ where: { userId } })
  const saved = { ...body }
  const provider = body.customEndpoint ? 'custom' : body.provider
  if (typeof provider !== 'string' || !Object.hasOwn(fields, provider)) throw new Error('Invalid provider')
  for (const key of [...Object.values(fields), 'googleVisionCredentials'] as const) {
    if (saved[key] === mask) saved[key] = row?.[key] ?? ''
    if (saved[key] != null && typeof saved[key] !== 'string') throw new Error('Invalid setting')
  }
  if (saved.googleVisionCredentials && saved.googleVisionCredentials !== visionPath(userId)) saved.googleVisionCredentials = null
  const field = fields[provider as keyof typeof fields]
  if (body.apiKey === mask) saved.apiKey = saved[field] || (row?.provider === provider ? row.apiKey : '')
  if (saved.apiKey != null && typeof saved.apiKey !== 'string') throw new Error('Invalid key')
  if (provider === 'custom' && (body.apiKey === mask || body.customApiKey === mask) &&
      approvedEndpoint(body.customEndpoint) !== approvedEndpoint(row?.customEndpoint)) throw new Error('Key required')
  return saved
}
