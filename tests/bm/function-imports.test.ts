// Vercel runs api/*.ts as separately compiled ES modules: every relative import reachable from a function needs an
// explicit .js extension, or the function crashes on load (ERR_MODULE_NOT_FOUND) although tests and the build pass.
import { it, expect } from 'vitest';
import fs from 'node:fs'; import path from 'node:path';
it('relative imports reachable from api/bm-v1/ai.ts carry .js extensions', () => {
  const seen = new Set<string>(), bad: string[] = [];
  const walk = (f: string) => {
    if (seen.has(f)) return; seen.add(f);
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]/g)) {
      if (!m[1].endsWith('.js')) { bad.push(`${f}: ${m[1]}`); continue; }
      walk(path.resolve(path.dirname(f), m[1].replace(/\.js$/, '.ts')));
    }
  };
  walk(path.resolve('api/bm-v1/ai.ts'));
  expect(bad).toEqual([]); expect(seen.size).toBeGreaterThan(5);
});
