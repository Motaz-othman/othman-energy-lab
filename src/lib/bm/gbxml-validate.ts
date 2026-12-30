// Schema validation of a written gbXML against the official gbXML schema, release 7.03 (it accepts version="0.37"),
// with libxml2 compiled to WebAssembly (xmllint-wasm, MIT). The schema is not redistributed by this site: it is fetched
// from the official gbXML repository at a pinned commit and accepted only if its SHA-256 matches the tested file.
export const SCHEMA_URL = 'https://raw.githubusercontent.com/GreenBuildingXML/gbXML_Schemas/8bf0aaf0380cb1589a1ba3fdeb1eb0c7cceb1392/GreenBuildingXML_Ver7.03.xsd';
export const SCHEMA_SHA256 = '74d29fcd38d31dfa1906518c1cbfcc8a9999f2b88e4808d021a92b3e0a9c03ea';

// The documents declare version="0.37", so they are also validated against the gbXML 0.37 schema itself (Autodesk,
// 12/2008), published by gbxml.org. That site does not allow cross-origin downloads, so the 0.37 check runs where the
// schema can be fetched (tests, local tools); the browser runs the 7.03 check. Pinned by SHA-256 like 7.03.
export const SCHEMA_037_URL = 'https://www.gbxml.org/schema/0-37/GreenBuildingXML.xsd';
export const SCHEMA_037_SHA256 = '36cd5eaf5f3c59ca5041e590e88a7ba973f2ac585e536bf5cbc1f457cf6231b5';
export const SCHEMAS = { '7.03': { url: SCHEMA_URL, sha256: SCHEMA_SHA256 }, '0.37': { url: SCHEMA_037_URL, sha256: SCHEMA_037_SHA256 } } as const;
export type SchemaEdition = keyof typeof SCHEMAS;

export interface SchemaResult { ran: boolean; errors: string[]; why?: string }
const cache = new Map<SchemaEdition, Promise<string>>();

async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function loadSchema(fetcher: typeof fetch = fetch, edition: SchemaEdition = '7.03'): Promise<string> {
  let p = cache.get(edition);
  if (!p) {
    const { url, sha256: want } = SCHEMAS[edition];
    p = (async () => {
      const r = await fetcher(url, { cache: 'force-cache' });
      if (!r.ok) throw new Error(`gbXML ${edition} schema download failed (${r.status})`);
      const t = await r.text();
      if ((await sha256(t)) !== want) throw new Error(`gbXML ${edition} schema download did not match the tested schema`);
      return t;
    })().catch((e) => { cache.delete(edition); throw e; });
    cache.set(edition, p);
  }
  return p;
}

// libxml2 reports one line per problem; the same problem on many surfaces is grouped so the message stays readable
export function groupErrors(errors: string[]) {
  const m = new Map<string, number>();
  for (const e of errors) { const k = e.replace(/^.*?Schemas validity error : /, '').replace(/\{http:\/\/www\.gbxml\.org\/schema\}/g, '').replace(/line \d+/gi, '').trim(); m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => (n > 1 ? `${n} × ${k}` : k));
}

export async function validateSchema(xml: string, schema?: string, edition: SchemaEdition = '7.03'): Promise<SchemaResult> {
  let xsd = schema;
  if (!xsd) { try { xsd = await loadSchema(fetch, edition); } catch (e) { return { ran: false, errors: [], why: (e as Error).message }; } }
  const { validateXML } = await import('xmllint-wasm');
  const r = await validateXML({ xml: [{ fileName: 'building-model.xml', contents: xml }], schema: [{ fileName: 'gbxml.xsd', contents: xsd }] });
  return { ran: true, errors: r.errors.map((e: any) => e.message || e.rawMessage) };
}
