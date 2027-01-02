// Never parse, log or forward CSP report bodies: document URLs can be private.
export async function POST() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}
