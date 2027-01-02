export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return
  const { schedulePrivacyCleanup } = await import('./lib/privacy-retention')
  schedulePrivacyCleanup()
}
