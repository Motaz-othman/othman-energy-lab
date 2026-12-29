import type { Caps, Ledger, Admission } from '../ai/controller.js';

// Bind only to a trusted server connection. Verify rates and allocated non-AI
// costs before setting verified_month to the first UTC day of each month.
// Connection string for the server client: ssl is set as an option, so the sslmode and Supabase pooler tag
// parameters are dropped (left in, a broken strip turned them into the database name).
export function connectionUrl(u: string) {
  const v = new URL(u); v.searchParams.delete('sslmode'); v.searchParams.delete('supa'); return v.toString();
}
export interface Database {
  query(sql: string, args: unknown[]): Promise<{ rows: unknown[] }>;
}
export class PostgresLedger implements Ledger {
  constructor(private db: Database) {}
  private async value(sql: string, args: unknown[] = []) {
    const { rows } = await this.db.query(sql, args);
    if (rows.length !== 1) throw Error('ledger-unavailable');
    return (rows[0] as { result: unknown }).result;
  }
  async killed() {
    return await this.value("select killed or verified_month is distinct from date_trunc('month',now() at time zone 'UTC')::date result from bm_ai_settings where id=1") !== false;
  }
  async reserve(r: Admission, caps: Caps) {
    const result = await this.value('select bm_ai_admit($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) result',
      [r.key, r.user, r.project, r.maxUsd, caps.requestUsd, caps.userMonthUsd, caps.projectMonthUsd, r.kind, r.tier, r.credits]);
    if (!result || typeof result !== 'object' || !('ok' in result)) throw Error('ledger-unavailable');
    if (result.ok === true && !('duplicate' in result)) return { ok: true as const };
    return { ok: false as const, error: 'error' in result && typeof result.error === 'string' ? result.error : 'duplicate' };
  }
  async settle(key: string, usd: number) {
    await this.value('select bm_ai_settle($1,$2) result', [key, usd]);
    if (await this.value("select status='settled' and actual_usd=$2 result from bm_ai_reservations where key=$1", [key, usd]) !== true)
      throw Error('settlement');
  }
  async release(key: string) { await this.value('select bm_ai_release($1) result', [key]); }
}
