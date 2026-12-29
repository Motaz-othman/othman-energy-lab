import { describe, it, expect } from 'vitest';
import { connectionUrl } from '../../src/lib/bm/agents/postgres';

describe('database connection string', () => {
  it('keeps the database name when sslmode and the pooler tag come first', () => {
    const u = new URL(connectionUrl('postgres://usr.ref:pw@host.example:6543/postgres?sslmode=require&supa=base-pooler.x'));
    expect(u.pathname).toBe('/postgres');
    expect(u.search).toBe('');
    expect(u.port).toBe('6543');
  });
  it('keeps other parameters', () => {
    const u = new URL(connectionUrl('postgres://u:p@h:5432/db?application_name=bm&sslmode=require'));
    expect(u.pathname).toBe('/db');
    expect(u.searchParams.get('application_name')).toBe('bm');
    expect(u.searchParams.has('sslmode')).toBe(false);
  });
});

import { toolsFor } from '../../src/lib/bm/ai/controller';
describe('edit tools tell the model the accepted codes', () => {
  it('conditioning and category are enums matching the validator', () => {
    for (const role of ['assistant', 'architect'] as const) {
      const t = toolsFor(role).find((x) => x.name === 'preview_edit' || x.name === 'propose')!;
      const c = (t.input_schema as any).properties.change.properties;
      expect(c.conditioning.enum).toContain('ac');
      expect(c.conditioning.enum).toContain('unconditioned');
      expect(c.category.enum).toContain('other');
    }
  });
});
