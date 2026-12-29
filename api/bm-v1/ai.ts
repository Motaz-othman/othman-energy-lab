// Building Model AI endpoint (Vercel function). Off unless BM_AI_ENABLED=1 and the key, database and sign-in settings
// are present; the database switch (bm_ai_settings.killed / verified_month) must also allow it. Keys stay on the server.
// Identity comes only from a verified sign-in token; the browser never supplies identities or ledgers.
import postgres from 'postgres';
import { handle, handleUsage, type Deps } from '../../src/lib/bm/ai/endpoint.js';
import { PostgresLedger, connectionUrl } from '../../src/lib/bm/agents/postgres.js';
import { anthropicAdapter, MODELS } from '../../src/lib/bm/ai/anthropic.js';

const E = process.env;
const ready = () => E.BM_AI_ENABLED === '1' && !!E.ANTHROPIC_API_KEY && !!E.BM_DATABASE_URL && !!E.PUBLIC_SUPABASE_URL && !!E.PUBLIC_SUPABASE_ANON_KEY;
let sql: ReturnType<typeof postgres> | null = null;
const db = () => (sql ||= postgres(connectionUrl(E.BM_DATABASE_URL!), { ssl: 'require', max: 1, prepare: false, idle_timeout: 10, connect_timeout: 8 }));
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 24);

const deps = (): Deps => ({
  enabled: ready(),
  verifyToken: async (token) => {
    const r = await fetch(`${E.PUBLIC_SUPABASE_URL}/auth/v1/user`, { headers: { apikey: E.PUBLIC_SUPABASE_ANON_KEY!, authorization: 'Bearer ' + token } });
    if (!r.ok) return null; const u = await r.json(); return typeof u?.id === 'string' ? u.id : null;
  },
  guestId: (r) => sha([r.headers.get('x-real-ip') || (r.headers.get('x-forwarded-for') || '').split(',')[0].trim(), E.PUBLIC_SUPABASE_ANON_KEY || ''].join('|')),
  ledger: new PostgresLedger({ query: async (q, args) => ({ rows: await db().unsafe(q, args as any[]) }) }),
  adapter: (role) => anthropicAdapter(E.ANTHROPIC_API_KEY!, role === 'architect' ? 'medium' : 'low'),
  // the owner's automated evaluation runs on preview deployments only, with their own secret (never on production); they
  // are an ordinary registered user for the ledger, caps and allowances
  evalUser: (req) => {
    const want = E.BM_EVAL_TOKEN || '', got = req.headers.get('x-bm-eval') || '';
    if (E.VERCEL_ENV !== 'preview' || want.length < 32 || got.length !== want.length) return null;
    let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
    return diff === 0 ? 'eval-owner' : null;
  },
  log: (o) => console.log(JSON.stringify(o)),
});
// status and the caller's own allowance (a database read; no AI call, nothing is spent)
export async function GET(req: Request) {
  if (!ready()) return Response.json({ enabled: false, models: null }, { headers: { 'cache-control': 'no-store' } });
  const r = await handleUsage(req, deps()).catch(() => null);
  const body = r ? await r.json() : { enabled: true };
  return Response.json({ ...body, models: MODELS }, { headers: { 'cache-control': 'no-store' } });
}
// browsers send Origin on cross-site POSTs: only this site's pages (and its previews) may drive the agents
const originOk = (o: string | null) => !o || /^https:\/\/(www\.)?oenergylab\.com$/.test(o) || /^https:\/\/[a-z0-9-]+-mutaz-othmans-projects\.vercel\.app$/.test(o) || /^http:\/\/localhost:\d+$/.test(o);
export async function POST(req: Request) {
  if (!originOk(req.headers.get('origin'))) return Response.json({ error: 'Not allowed.' }, { status: 403 });
  return handle(req, deps());
}
