// No provider or service credentials on this route. Never accept browser-supplied identities or ledgers.
const off = (status: number) => Response.json({ enabled: false, model: null, reason: 'local-only' },
  { status, headers: { 'Cache-Control': 'no-store' } });
export function GET() { return off(200); }
export function POST() { return off(503); }
