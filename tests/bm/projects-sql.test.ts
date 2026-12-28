// Cloud projects (db/bm/0002) on an embedded Postgres with Supabase's auth/storage stubbed as in Studio's own tests:
// owner-only access, guests refused, 5 projects and 250 MB per user, stale saves refused, files only in own projects.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222';
let db: PGlite;
const as = async (u: string | null, sql: string, p: any[] = []) => {
  await db.exec(u ? `set role authenticated; set request.jwt.claim.sub = '${u}'` : `set role anon; reset request.jwt.claim.sub`);
  try { return (await db.query<any>(sql, p)).rows; } finally { await db.exec('reset role; reset request.jwt.claim.sub'); }
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema public, auth, storage to authenticated, anon, service_role;
grant select, insert, update, delete on storage.objects to authenticated;
insert into auth.users values ('${U1}', 'a@example.test'), ('${U2}', 'b@example.test');
-- as on Supabase: new public tables and functions are granted to anon and authenticated by default
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  for (const f of ['0001_bm_ai_ledger.sql', '0002_bm_projects.sql', '0003_bm_revoke_defaults.sql','0004_bm_admission.sql','0005_bm_project_permissions.sql']) await db.exec(fs.readFileSync('db/bm/' + f, 'utf8'));
});

describe('Building Model cloud projects (SQL)', () => {
  it('despite Supabase default grants, only the server can use the AI ledger', async () => {
    for (const u of [null, U1]) {
      await expect(as(u, "select bm_ai_count('x','quick',10)")).rejects.toThrow(/permission denied/);
      await expect(as(u, "select bm_ai_reserve('key-12345678','u','p',0.01,1,1,1)")).rejects.toThrow(/permission denied/);
      await expect(as(u, 'select * from bm_ai_reservations')).rejects.toThrow(/permission denied/);
    }
  });
  it('restricts the admission function to the backend and limits project table privileges', async()=>{
    for(const u of [null,U1]){
      await expect(as(u,"select bm_ai_admit('request#0','u','p',0.01,1,1,1,'quick','registered',1)")).rejects.toThrow(/permission denied/);
    }
    expect((await as(U1,"select has_table_privilege(current_user, 'bm_projects','TRUNCATE') as allowed"))[0].allowed).toBe(false);
  });
  let p1: string;
  it('a user creates and reads their own project; another user and guests see nothing', async () => {
    p1 = (await as(U1, `insert into bm_projects (name, model_bytes) values ('Tower A', 1000) returning id`))[0].id;
    expect((await as(U1, 'select id from bm_projects')).length).toBe(1);
    expect((await as(U2, 'select id from bm_projects')).length).toBe(0);
    expect(await as(U2, `update bm_projects set name = 'x', version = 2 where id = $1 returning id`, [p1])).toEqual([]);
    expect(await as(U2, `delete from bm_projects where id = $1 returning id`, [p1])).toEqual([]);
    await expect(as(null, 'select id from bm_projects')).rejects.toThrow(/permission denied/);
    await expect(as(U2, `insert into bm_projects (owner, name) values ('${U1}', 'planted')`)).rejects.toThrow(/row-level security/);
  });
  it('a stale save is refused; the newer version is kept', async () => {
    expect((await as(U1, `update bm_projects set version = 2, model_bytes = 1200 where id = $1 and version = 1 returning version`, [p1]))[0].version).toBe(2);
    expect(await as(U1, `update bm_projects set version = 2, model_bytes = 900 where id = $1 and version = 1 returning version`, [p1])).toEqual([]);   // other device, old base
    await expect(as(U1, `update bm_projects set model_bytes = 900 where id = $1`, [p1])).rejects.toThrow(/bm-stale-save/);
    expect(Number((await as(U1, 'select model_bytes from bm_projects where id = $1', [p1]))[0].model_bytes)).toBe(1200);
  });
  it('five projects per user; a sixth is refused, and the other user is unaffected', async () => {
    for (let k = 2; k <= 5; k++) await as(U1, `insert into bm_projects (name) values ('P${k}')`);
    await expect(as(U1, `insert into bm_projects (name) values ('P6')`)).rejects.toThrow(/bm-quota-projects/);
    expect((await as(U2, `insert into bm_projects (name) values ('B1') returning id`)).length).toBe(1);
  });
  it('250 MB per user across model and included originals', async () => {
    await expect(as(U1, `update bm_projects set version = 3, originals_bytes = 249999000 where id = $1 and version = 2`, [p1])).rejects.toThrow(/bm-quota-storage/);
    expect((await as(U1, `update bm_projects set version = 3, include_originals = true, originals_bytes = 200000000 where id = $1 and version = 2 returning version`, [p1])).length).toBe(1);
  });
  it('files: only into a project of your own, in your own folder, and not past 250 MB', async () => {
    const put = (u: string, name: string, size: number) => as(u, `insert into storage.objects (bucket_id, name, owner, metadata) values ('bm-projects', $1, $2, $3) returning id`, [name, u, JSON.stringify({ size })]);
    expect((await put(U1, `${U1}/${p1}/model.oelbm`, 1200)).length).toBe(1);
    await expect(put(U2, `${U1}/${p1}/x.oelbm`, 10)).rejects.toThrow(/row-level security/);
    const b1 = (await as(U2, 'select id from bm_projects'))[0].id;
    await expect(put(U2, `${U2}/${p1}/x.oelbm`, 10)).rejects.toThrow(/row-level security/);   // someone else's project id
    expect((await put(U2, `${U2}/${b1}/model.oelbm`, 249_999_999)).length).toBe(1);
    await expect(put(U2, `${U2}/${b1}/more.dxf`, 10)).rejects.toThrow(/row-level security/);   // at the limit
    expect((await as(U2, 'select name from storage.objects')).every((r: any) => r.name.startsWith(U2))).toBe(true);
  });
  it('deleting a project or an account removes the rows; nothing of Studio is touched', async () => {
    expect((await as(U1, `delete from bm_projects where name = 'P5' returning id`)).length).toBe(1);
    await db.exec(`delete from auth.users where id = '${U2}'`);
    expect((await db.query<any>(`select count(*)::int n from bm_projects where owner = '${U2}'`)).rows[0].n).toBe(0);
    const t = (await db.query<any>("select table_name from information_schema.tables where table_schema = 'public'")).rows.map((r) => r.table_name);
    expect(t.sort()).toEqual(['bm_ai_counts', 'bm_ai_reservations', 'bm_ai_settings', 'bm_projects']);
  });
});

// A missing migration must fail by name here, not only as a hook error that marks the other tests skipped.
it('every live migration file is present and revokes the default grants', () => {
  const files = fs.readdirSync('db/bm').filter((f) => f.endsWith('.sql')).sort();
  expect(files.slice(0, 5)).toEqual(['0001_bm_ai_ledger.sql', '0002_bm_projects.sql', '0003_bm_revoke_defaults.sql', '0004_bm_admission.sql', '0005_bm_project_permissions.sql']);
  expect(fs.readFileSync('db/bm/0003_bm_revoke_defaults.sql', 'utf8')).toMatch(/revoke[\s\S]+from[\s\S]*anon/i);
});
