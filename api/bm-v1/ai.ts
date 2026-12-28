// Building Model AI endpoint (Vercel function). Off unless BM_AI_ENABLED=1 and the key, database and sign-in settings
// are present; the database switch (bm_ai_settings.killed / verified_month) must also allow it. Keys stay on the server.
// Identity comes only from a verified sign-in token; the browser never supplies identities or ledgers.
import postgres from 'postgres';
import { handle } from '../../src/lib/bm/ai/endpoint.js';
import { PostgresLedger } from '../../src/lib/bm/agents/postgres.js';
import { anthropicAdapter, MODELS } from '../../src/lib/bm/ai/anthropic.js';

const E = process.env;
const ready = () => E.BM_AI_ENABLED === '1' && !!E.ANTHROPIC_API_KEY && !!E.BM_DATABASE_URL && !!E.PUBLIC_SUPABASE_URL && !!E.PUBLIC_SUPABASE_ANON_KEY;
let sql: ReturnType<typeof postgres> | null = null;
const db = () => (sql ||= postgres(E.BM_DATABASE_URL!.replace(/[?&]sslmode=[^&]*/, ''), { ssl: 'require', max: 1, prepare: false, idle_timeout: 10, connect_timeout: 8 }));
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 24);

export function GET() {
  return Response.json({ enabled: ready(), models: ready() ? MODELS : null }, { headers: { 'cache-control': 'no-store' } });
}
// browsers send Origin on cross-site POSTs: only this site's pages (and its previews) may drive the agents
const originOk = (o: string | null) => !o || /^https:\/\/(www\.)?oenergylab\.com$/.test(o) || /^https:\/\/[a-z0-9-]+-mutaz-othmans-projects\.vercel\.app$/.test(o) || /^http:\/\/localhost:\d+$/.test(o);
export async function POST(req: Request) {
  if (!originOk(req.headers.get('origin'))) return Response.json({ error: 'Not allowed.' }, { status: 403 });
  return handle(req, {
    enabled: ready(),
    verifyToken: async (token) => {
      const r = await fetch(`${E.PUBLIC_SUPABASE_URL}/auth/v1/user`, { headers: { apikey: E.PUBLIC_SUPABASE_ANON_KEY!, authorization: 'Bearer ' + token } });
      if (!r.ok) return null; const u = await r.json(); return typeof u?.id === 'string' ? u.id : null;
    },
    guestId: (r) => sha([r.headers.get('x-real-ip') || (r.headers.get('x-forwarded-for') || '').split(',')[0].trim(), E.PUBLIC_SUPABASE_ANON_KEY || ''].join('|')),
    ledger: new PostgresLedger({ query: async (q, args) => ({ rows: await db().unsafe(q, args as any[]) }) }),
    adapter: (role) => anthropicAdapter(E.ANTHROPIC_API_KEY!, role === 'architect' ? 'medium' : 'low'),
    log: (o) => console.log(JSON.stringify(o)),
  });
}
