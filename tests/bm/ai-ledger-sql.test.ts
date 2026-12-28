// The proposed Building Model ledger (db/bm/0001_bm_ai_ledger.sql) on an embedded Postgres: starts switched off, reserves
// atomically under the caps, settles once, keeps Studio's tables untouched, counts the daily allowance.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

let db: PGlite;
const q = async (sql: string, p: any[] = []) => (await db.query<any>(sql, p)).rows;
const reserve = async (key: string, max: number, user = 'u1', project = 'p1') => (await q('select bm_ai_reserve($1,$2,$3,$4,0.5,5,3) r', [key, user, project, max]))[0].r;
beforeAll(async () => { db = new PGlite(); await db.exec(fs.readFileSync('db/bm/0001_bm_ai_ledger.sql', 'utf8')); });

describe('Building Model AI ledger (SQL)', () => {
  it('starts switched off: nothing can be reserved until the owner enables it', async () => {
    expect((await reserve('first-key-1', 0.01)).error).toBe('ai-switched-off');
    await q('update bm_ai_settings set killed = false');
  });
  it('reserves, refuses a duplicate charge, settles once', async () => {
    expect((await reserve('req-aaaa#0', 0.05)).ok).toBe(true);
    expect((await reserve('req-aaaa#0', 0.05)).duplicate).toBe(true);
    await q("select bm_ai_settle('req-aaaa#0', 0.01)"); await q("select bm_ai_settle('req-aaaa#0', 0.04)");
    expect((await q("select actual_usd from bm_ai_reservations where key='req-aaaa#0'"))[0].actual_usd).toBe('0.01');
  });
  it('enforces request, user, project and product caps (open reservations at worst case)', async () => {
    expect((await reserve('big-request-1', 0.6)).error).toBe('request-cap');
    for (let k = 0; k < 6; k++) expect((await reserve('proj-fill-' + k, 0.5, 'u2', 'p2')).ok).toBe(true);   // p2 reaches exactly 3.0 (allowed)
    expect((await reserve('proj-over-1', 0.5, 'u2', 'p2')).error).toBe('project-month-cap');
    await q('update bm_ai_settings set product_month_usd = 3');
    expect((await reserve('prod-over-1', 0.5, 'u3', 'p3')).error).toBe('product-month-cap');
    await q("select bm_ai_release('proj-fill-0')");
    expect((await reserve('prod-ok-1', 0.4, 'u3', 'p3')).ok).toBe(true);
    await q('update bm_ai_settings set product_month_usd = 200');
  });
  it('counts the daily allowance atomically', async () => {
    const r = []; for (let k = 0; k < 6; k++) r.push((await q("select bm_ai_count('u9','advanced',5) r"))[0].r.ok);
    expect(r).toEqual([true, true, true, true, true, false]);
  });
  it('creates only bm_ai_* objects (Studio tables are not touched)', async () => {
    const t = (await q("select table_name from information_schema.tables where table_schema='public'")).map((x) => x.table_name).sort();
    expect(t.every((n: string) => n.startsWith('bm_ai_'))).toBe(true);
  });
});
