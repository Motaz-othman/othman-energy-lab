// Automatic AI workflow: what the status indicator shows, how an AI refusal is classified (the user's own credits used
// up vs the service unavailable for a while), when the structured reading escalates to a visual one, when the
// advanced investigation runs, and the trace of one generation (which stages ran, which were skipped and why).
// Pure functions: the page wires them to its requests; nothing here calls the AI.

export type AiFailure = 'exhausted' | 'unavailable' | 'busy' | 'auth' | 'failed';
// the user's own allowance (theirs to wait for) vs the service or the site budget (temporary, not theirs)
const EXHAUSTED = new Set(['daily-allowance', 'monthly-credits', 'user-month-cap', 'project-month-cap']);
const UNAVAILABLE = new Set(['ai-switched-off', 'product-month-cap', 'day-cap', 'unverified-budget']);
export function classifyAiFailure(status: number, code?: string): AiFailure {
  if (code && EXHAUSTED.has(code)) return 'exhausted';
  if (code === 'busy') return 'busy';
  if (status === 401 || code === 'sign-in-required') return 'auth';
  if ((code && UNAVAILABLE.has(code)) || status === 503 || status >= 500 || status === 0) return 'unavailable';
  return 'failed';
}

export interface Allow { state?: string; paused?: boolean; month?: { usedPct: number }; resets?: { daily?: string; monthly?: string }; quick?: { used: number; limit: number } }
export type IndicatorState = 'active' | 'analysing' | 'low' | 'exhausted' | 'unavailable' | 'declined' | 'signin' | 'checking';
export interface Indicator { state: IndicatorState; label: string; tip: string }
// the one status line the engineer sees instead of AI options
export function aiIndicator(o: { enabled: boolean | null; allow?: Allow | null; consent: boolean | null; analysing: boolean; unavailable?: boolean; exhausted?: boolean; signedIn: boolean }): Indicator {
  const reset = resetDate(o.allow);
  if (o.enabled === null) return { state: 'checking', label: 'Checking AI…', tip: 'Checking whether the AI service is available.' };
  // the site's monthly check (paused) or the service switched off is not the user's allowance
  if (o.enabled === false || o.unavailable || (o.allow?.state === 'exhausted' && o.allow.paused)) return { state: 'unavailable', label: 'AI temporarily unavailable', tip: 'The AI service is not available at the moment. Standard modelling works fully without it; AI resumes automatically when the service is back.' };
  if (o.exhausted || o.allow?.state === 'exhausted') return { state: 'exhausted', label: 'AI off — credits exhausted', tip: `Your AI allowance is used up${reset ? `; it resets on ${reset}` : ''}. Standard modelling continues.` };
  if (!o.signedIn) return { state: 'signin', label: 'AI needs sign-in', tip: 'Sign in to use AI on your drawings. Standard modelling works without it.' };
  if (o.consent === false) return { state: 'declined', label: 'AI off for this project', tip: 'You chose standard modelling for this project. Nothing is sent to the AI provider. You can allow AI at any time.' };
  if (o.analysing) return { state: 'analysing', label: 'AI analysing', tip: 'AI is reviewing the drawings and the model. You can keep working.' };
  if (o.allow?.state === 'low') return { state: 'low', label: 'AI credits running low', tip: `Few AI credits are left${reset ? ` until ${reset}` : ''}. The costly investigation steps are skipped to keep the rest working.` };
  return { state: 'active', label: 'AI active', tip: 'AI reviews the drawings and the model automatically after Generate model, within your allowance.' };
}
export function resetDate(a?: Allow | null): string {
  if (!a?.resets) return '';
  const iso = (a.month?.usedPct ?? 0) >= 100 ? a.resets.monthly : a.resets.daily || a.resets.monthly;
  if (!iso) return '';
  const d = new Date(iso); return Number.isFinite(+d) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
}
export const exhaustedText = (a?: Allow | null) => { const r = resetDate(a); return `AI credits exhausted. Standard modelling continues.${r ? ` Your allowance resets on ${r}.` : ''}`; };
export const unavailableText = 'AI is temporarily unavailable. Standard modelling continues; completed AI results are kept.';

// ---- escalation: structured reading → visual reading, per drawing ----
export interface PrepLike { file: string; floorKey: string; labels: { text: string }[]; image?: unknown }
export interface ArchLike { floorKey: string; rooms?: { labels: { kind: string; text: string }[] }[] }
export interface RoomLike { floorKey?: string; source?: { file?: string } }
// the deterministic reading is weak where the sheet image can help: nothing closed into rooms, most room labels not
// inside a room, or several rooms holding more than one identity (undrawn or misread boundaries). A drawing the
// structured reading already explains is not sent as an image.
export function needsVisual(p: PrepLike, arch: ArchLike | undefined, rooms: RoomLike[], conventionsOk: boolean): { need: boolean; why: string } {
  if (!p.image) return { need: false, why: 'no sheet image could be rendered' };
  const mine = rooms.filter((r) => r.floorKey === p.floorKey || r.source?.file === p.file).length;
  const labels = p.labels.length;
  if (!mine) return { need: true, why: 'no rooms could be closed from the line work' };
  if (!conventionsOk) return { need: true, why: 'the structured reading failed' };
  const ar = arch?.rooms || [];
  const multi = ar.filter((r) => new Set(r.labels.filter((l) => l.kind === 'name').map((l) => l.text)).size >= 2).length;
  if (labels >= 4 && mine < 0.6 * labels) return { need: true, why: `only ${mine} rooms for ${labels} room labels` };
  if (ar.length >= 4 && multi / ar.length > 0.08) return { need: true, why: `${multi} of ${ar.length} rooms hold more than one name` };
  return { need: false, why: `the structured reading explains the drawing (${mine} rooms, ${labels} labels)` };
}

// ---- advanced investigation: only for discrepancies code and the quick decision left open ----
export type Stop = AiFailure | 'declined';
export const stopText = (s: Stop | null) => (s === 'exhausted' ? 'AI credits exhausted' : s === 'declined' ? 'AI turned off for this project' : 'AI unavailable');
export function investigationPlan(o: { unresolved: number; low: boolean; alreadyFor: boolean; stop: Stop | null }): { run: boolean; why: string } {
  if (o.stop) return { run: false, why: stopText(o.stop) };
  if (!o.unresolved) return { run: false, why: 'no unresolved geometric discrepancy' };
  if (o.alreadyFor) return { run: false, why: 'already investigated for this model' };
  if (o.low) return { run: false, why: 'AI credits running low (costly step skipped)' };
  return { run: true, why: `${o.unresolved} unresolved geometric discrepanc${o.unresolved > 1 ? 'ies' : 'y'}` };
}

// ---- trace of one generation ----
export const STAGES = [
  ['extract', 'Deterministic drawing extraction'],
  ['interpret', 'AI-assisted drawing interpretation'],
  ['visual', 'Visual sheet reading'],
  ['geometry', 'Geometry generation'],
  ['classify', 'Space classification and conditioning'],
  ['verify', 'Independent geometry verification'],
  ['look', 'Targeted visual investigation'],
  ['investigate', 'Advanced AI investigation'],
  ['validate', 'Deterministic validation and recalculation'],
] as const;
export type StageId = (typeof STAGES)[number][0];
export type StageStatus = 'pending' | 'ran' | 'skipped' | 'failed';
export interface StageRow { id: StageId; title: string; status: StageStatus; why: string; calls: number; usd: number }
export class WorkflowTrace {
  rows: StageRow[] = STAGES.map(([id, title]) => ({ id, title, status: 'pending', why: '', calls: 0, usd: 0 }));
  stop: Stop | null = null;
  constructor(public onChange?: (t: WorkflowTrace) => void) {}
  set(id: StageId, status: StageStatus, why: string, calls = 0, usd = 0) { const r = this.rows.find((x) => x.id === id)!; r.status = status; r.why = why; r.calls += calls; r.usd += usd; this.onChange?.(this); }
  // an AI refusal that stops the remaining AI stages of this run (credits used up, service unavailable)
  halt(f: Stop) { if (f === 'exhausted' || f === 'unavailable' || f === 'declined') this.stop = this.stop || f; this.onChange?.(this); }
  get usd() { return this.rows.reduce((t, r) => t + r.usd, 0); }
  get calls() { return this.rows.reduce((t, r) => t + r.calls, 0); }
  done() { return this.rows.every((r) => r.status !== 'pending'); }
  table(): string[][] { return this.rows.map((r) => [r.title, r.status === 'pending' ? 'running…' : r.status, r.why + (r.calls ? ` · ${r.calls} call${r.calls > 1 ? 's' : ''}, US$${r.usd.toFixed(4)}` : '')]); }
  json() { return { stop: this.stop, usd: +this.usd.toFixed(6), calls: this.calls, stages: this.rows.map((r) => ({ ...r, usd: +r.usd.toFixed(6) })) }; }
}
