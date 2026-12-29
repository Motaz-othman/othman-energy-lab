import { expect, it, vi, afterEach } from 'vitest';
afterEach(() => {
  vi.unstubAllEnvs();
});
const db = vi.hoisted(() => {
  const files = new Map(),
    rows = new Map();
  const who = 'A';
  const api = {
    auth: { getSession: async () => ({ data: { session: { user: { id: who } } } }) },
    from: () => {
      let patch: any,
        id = '1',
        newRow = false;
      const q = {
        insert(o: any) {
          newRow = true;
          patch = o;
          return q;
        },
        update(o: any) {
          patch = o;
          return q;
        },
        eq(_: any, i: string) {
          id = i;
          return q;
        },
        select() {
          return q;
        },
        async single() {
          if (!newRow && rows.get(id)?.owner !== who) return { error: { message: 'row-level' } };
          if (patch) rows.set(id, { id, owner: who, version: 1, ...rows.get(id), ...patch });
          return { data: rows.get(id) };
        },
      };
      return q;
    },
    storage: {
      from: () => ({
        upload: async (k: string, b: Blob) => {
          files.set(k, b);
          return {};
        },
        download: async (k: string) => ({ data: files.get(k) }),
        list: async (k: string) => ({
          data: Array.from(files.keys())
            .filter((p) => p.startsWith(k + '/'))
            .map((p) => ({ name: p.slice(k.length + 1) })),
        }),
        remove: async (paths: string[]) => {
          paths.forEach((k) => files.delete(k));
          return {};
        },
      }),
    },
  };
  return { api, files };
});
vi.mock('@supabase/supabase-js', () => ({ createClient: () => db.api }));
it('retains original after reopening and saving only the model', async () => {
  vi.stubEnv('PUBLIC_SUPABASE_URL', 'https://test.invalid');
  vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'fixture');
  const c = await import('../../src/lib/bm/cloud');
  const row = await c.saveProject({
    name: 'Sample',
    text: 'first',
    originals: [new File(['mock'], 'sample.dxf')],
    includeOriginals: true,
  });
  const key = 'A/1/originals/sample.dxf';
  expect(db.files.has(key)).toBe(true);
  const reopened = await c.openProject(row.id);
  expect(reopened.text).toBe('first');
  const saved = await c.saveProject({
    id: row.id,
    version: row.version,
    name: row.name,
    text: 'second',
    originals: [],
    includeOriginals: false,
  });
  expect(saved.include_originals).toBe(true);
  expect(saved.originals_bytes).toBe(4);
  expect(saved.version).toBe(2);
  expect((await c.openProject(row.id)).text).toBe('second');
  expect(db.files.has(key), 'previously saved original still in cloud').toBe(true);
});
