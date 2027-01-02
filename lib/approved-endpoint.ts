// Only the operator can extend this list. Compare complete bases, not host prefixes.
export function approvedEndpoint(value: unknown): string {
  const base = typeof value === 'string' ? value.trim().replace(/\/+$/, '') : ''
  const allowed = (process.env.BUDTRACK_AI_BASES ?? '').split(',').map(s => s.trim().replace(/\/+$/, ''))
  if (base === 'http://127.0.0.1:20128/v1') return base
  if (base && allowed.includes(base) && /^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[\w-]+)*$/i.test(base)) {
    const url = new URL(base)
    if (url.href.replace(/\/$/, '') === base) return base
  }
  throw new Error('Endpoint AI belum disetujui administrator.')
}
