// Cloud projects with the OEnergy Studio account (same Supabase users). The database enforces everything that matters:
// owner-only rows and files, 5 projects and 250 MB per user, version = old + 1 on every save (a stale save is refused).
// This module only calls it. The project file is the same .oelbm saved to the device; original drawings are uploaded only
// when the user ticks "Include original drawings in cloud storage" (unticked by default).
import { PROJECT_EXT } from './projectfile';

const URL_ = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.PUBLIC_SUPABASE_ANON_KEY as string | undefined;
export const cloudConfigured = () => !!(URL_ && KEY);
export const LIMITS = { projects: 5, bytes: 250e6 };
const BUCKET = 'bm-projects';

let client: Promise<any> | null = null;
export function sb() {
  if (!cloudConfigured()) throw new Error('Cloud projects are not available on this site yet.');
  client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(URL_!, KEY!, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true, autoRefreshToken: true } }));
  return client;
}
export interface CloudRow { id: string; name: string; version: number; model_bytes: number; originals_bytes: number; include_originals: boolean; updated_at: string }

// sign-in always returns to the Building Model page (the address registered with the sign-in service); a sign-in
// started elsewhere on the site (the account page) is sent back there once the session exists
const RETURN = '/hvac/building-model/', AFTER = 'oel-after-signin';
const here = () => { if (location.pathname !== RETURN) try { localStorage.setItem(AFTER, JSON.stringify({ p: location.pathname, t: Date.now() })); } catch {} return location.origin + RETURN; };
export function afterSignIn() { try { const raw = localStorage.getItem(AFTER); if (!raw) return; localStorage.removeItem(AFTER); const { p: a, t } = JSON.parse(raw); if (Date.now() - t > 15 * 60e3) return; if (typeof a === 'string' && a !== location.pathname && /^\/(?!\/)[a-z0-9\/-]*$/.test(a)) location.assign(a); } catch {} }
export async function currentUser() { const { data } = await (await sb()).auth.getSession(); return data.session?.user ? { id: data.session.user.id as string, email: (data.session.user.email || '') as string, token: data.session.access_token as string } : null; }
export async function onAuth(cb: (u: { id: string; email: string; token: string } | null) => void) {
  const c = await sb(); const { data } = c.auth.onAuthStateChange((_e: string, s: any) => cb(s?.user ? { id: s.user.id, email: s.user.email || '', token: s.access_token } : null));
  return () => data.subscription.unsubscribe();
}
export async function signInGoogle() { const { error } = await (await sb()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } }); if (error) throw new Error(error.message); }
export async function signInEmail(email: string) { const { error } = await (await sb()).auth.signInWithOtp({ email, options: { emailRedirectTo: here(), shouldCreateUser: true } }); if (error) throw new Error(error.message); }
export async function signOut() { await (await sb()).auth.signOut(); }

const friendly = (e: any) => {
  const m = String(e?.message || e || '');
  if (/bm-stale-save/.test(m)) return 'This project was saved from another tab or device since you opened it. Open it again, then save; your current model is still here.';
  if (/bm-quota-projects/.test(m)) return `You already have ${LIMITS.projects} cloud projects. Delete one, or save this one to your device.`;
  if (/bm-quota-storage|exceeded|too large|413/i.test(m)) return 'Cloud storage limit (250 MB per account) reached. Untick original drawings, delete a project, or save to your device.';
  if (/JWT|session|401|403|row-level/i.test(m)) return 'Your session has expired. Sign in again.';
  return 'Cloud save failed: ' + m.slice(0, 160);
};

export async function listProjects(): Promise<CloudRow[]> {
  const { data, error } = await (await sb()).from('bm_projects').select('id,name,version,model_bytes,originals_bytes,include_originals,updated_at').order('updated_at', { ascending: false });
  if (error) throw new Error(friendly(error)); return data;
}

// new project: the row first (the database checks the quota), then the file; a failed upload removes the new row again
export async function saveProject(o: { id?: string; version?: number; name: string; text: string; originals?: File[]; includeOriginals: boolean }): Promise<CloudRow> {
  const c = await sb(), u = await currentUser(); if (!u) throw new Error('Sign in to save to the cloud.');
  const model = new Blob([o.text], { type: 'application/json' });
  const originals = o.includeOriginals ? (o.originals || []) : [];
  const originalsBytes = originals.reduce((s, f) => s + f.size, 0);
  // Reopening restores the model only. An empty FileList is never a request to
  // delete saved originals or release their quota. Leave those columns untouched.
  const drawingFields = !o.id || originals.length
    ? { originals_bytes: originalsBytes, include_originals: originals.length > 0 }
    : {};
  const fields = { name: o.name.slice(0, 120) || 'Building model', model_bytes: model.size, ...drawingFields, updated_at: new Date().toISOString() };
  const isNew = !o.id;
  const q = isNew ? c.from('bm_projects').insert(fields) : c.from('bm_projects').update({ ...fields, version: (o.version || 1) + 1 }).eq('id', o.id);
  const { data: row, error } = await q.select('id,name,version,model_bytes,originals_bytes,include_originals,updated_at').single();
  if (error) throw new Error(friendly(error));
  const dir = `${u.id}/${row.id}/`;
  try {
    const up = await c.storage.from(BUCKET).upload(dir + 'model' + PROJECT_EXT, model, { upsert: true, contentType: 'application/json' });
    if (up.error) throw up.error;
    if (!originals.length) return row;
    for (const f of originals) { const r = await c.storage.from(BUCKET).upload(dir + 'originals/' + f.name, f, { upsert: true }); if (r.error) throw r.error; }
    const { data: old } = await c.storage.from(BUCKET).list(dir + 'originals', { limit: 100 });
    const keep = new Set(originals.map((f) => f.name));
    const stale = (old || []).filter((x: any) => !keep.has(x.name)).map((x: any) => dir + 'originals/' + x.name);
    if (stale.length) await c.storage.from(BUCKET).remove(stale);
  } catch (e) {
    if (isNew) { await c.storage.from(BUCKET).remove([dir + 'model' + PROJECT_EXT]); await c.from('bm_projects').delete().eq('id', row.id); }
    throw new Error(friendly(e));
  }
  return row;
}
export async function openProject(id: string) {
  const c = await sb(), u = await currentUser(); if (!u) throw new Error('Sign in to open cloud projects.');
  const { data: row, error } = await c.from('bm_projects').select('id,name,version,model_bytes,originals_bytes,include_originals,updated_at').eq('id', id).single();
  if (error) throw new Error(friendly(error));
  const { data, error: e2 } = await c.storage.from(BUCKET).download(`${u.id}/${id}/model${PROJECT_EXT}`);
  if (e2) throw new Error('The project file could not be read: ' + e2.message);
  return { row: row as CloudRow, text: await data.text() };
}
export async function deleteProject(id: string) {
  const c = await sb(), u = await currentUser(); if (!u) throw new Error('Sign in first.');
  const dir = `${u.id}/${id}/`;
  const { data: orig } = await c.storage.from(BUCKET).list(dir + 'originals', { limit: 100 });
  await c.storage.from(BUCKET).remove([dir + 'model' + PROJECT_EXT, ...(orig || []).map((x: any) => dir + 'originals/' + x.name)]);
  const { error } = await c.from('bm_projects').delete().eq('id', id); if (error) throw new Error(friendly(error));
}
