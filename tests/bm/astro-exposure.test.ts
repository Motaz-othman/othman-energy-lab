// Security exposure guard (assessment 2026-12-30). Astro 5.18 carries advisories that are reachable only through features
// this site does not use: server rendering / adapters (SSRF, server islands, image endpoint, base bypass), the image
// pipeline (AVIF RCE), view transitions and request-dependent markup (XSS). The assessment holds while these stay true;
// if one fails, upgrade Astro before publishing.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const src = walk(path.join(root, 'src')).filter((f) => /\.(astro|jsx|tsx|ts|js|mdx?)$/.test(f));
const read = (f: string) => fs.readFileSync(f, 'utf8');

describe('Astro advisories stay unreachable', () => {
  it('static build: no server output, no adapter', () => {
    const cfg = read(fs.readdirSync(root).map((f) => path.join(root, f)).find((f) => /astro\.config\./.test(f))!);
    expect(cfg).not.toMatch(/output\s*:\s*['"](server|hybrid)['"]/);
    expect(cfg).not.toMatch(/adapter\s*:/);
    for (const f of src.filter((x) => x.endsWith('.astro'))) expect(read(f), f).not.toMatch(/export\s+const\s+prerender\s*=\s*false|Astro\.request|server:defer/);
  });
  it('no Astro image pipeline (AVIF optimisation) and no view transitions', () => {
    for (const f of src) { const t = read(f); expect(t, f).not.toMatch(/astro:assets|astro:transitions|<ClientRouter|<ViewTransitions|transition:(name|animate|persist)/); }
  });
  it('define:vars only with build-time data from the repository', () => {
    const uses = src.flatMap((f) => [...read(f).matchAll(/define:vars=\{\{([^}]*)\}\}/g)].map((m) => ({ f: path.basename(f), v: m[1].trim() })));
    expect(uses).toEqual([{ f: 'index.astro', v: 'WXIDS' }]);
  });
});
