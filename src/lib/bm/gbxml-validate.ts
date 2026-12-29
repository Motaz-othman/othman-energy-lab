// Schema validation of a written gbXML against the official gbXML schema, release 7.03 (it accepts version="0.37"),
// with libxml2 compiled to WebAssembly (xmllint-wasm, MIT). The schema is not redistributed by this site: it is fetched
// from the official gbXML repository at a pinned commit and accepted only if its SHA-256 matches the tested file.
export const SCHEMA_URL = 'https://raw.githubusercontent.com/GreenBuildingXML/gbXML_Schemas/8bf0aaf0380cb1589a1ba3fdeb1eb0c7cceb1392/GreenBuildingXML_Ver7.03.xsd';
export const SCHEMA_SHA256 = '74d29fcd38d31dfa1906518c1cbfcc8a9999f2b88e4808d021a92b3e0a9c03ea';

export interface SchemaResult { ran: boolean; errors: string[]; why?: string }
let cached: Promise<string> | null = null;

async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function loadSchema(fetcher: typeof fetch = fetch): Promise<string> {
  cached ??= (async () => {
    const r = await fetcher(SCHEMA_URL, { cache: 'force-cache' });
    if (!r.ok) throw new Error(`schema download failed (${r.status})`);
    const t = await r.text();
    if ((await sha256(t)) !== SCHEMA_SHA256) throw new Error('schema download did not match the tested schema');
    return t;
  })().catch((e) => { cached = null; throw e; });
  return cached;
}

// libxml2 reports one line per problem; the same problem on many surfaces is grouped so the message stays readable
export function groupErrors(errors: string[]) {
  const m = new Map<string, number>();
  for (const e of errors) { const k = e.replace(/^.*?Schemas validity error : /, '').replace(/\{http:\/\/www\.gbxml\.org\/schema\}/g, '').replace(/line \d+/gi, '').trim(); m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => (n > 1 ? `${n} × ${k}` : k));
}

export async function validateSchema(xml: string, schema?: string): Promise<SchemaResult> {
  let xsd = schema;
  if (!xsd) { try { xsd = await loadSchema(); } catch (e) { return { ran: false, errors: [], why: (e as Error).message }; } }
  const { validateXML } = await import('xmllint-wasm');
  const r = await validateXML({ xml: [{ fileName: 'building-model.xml', contents: xml }], schema: [{ fileName: 'gbxml.xsd', contents: xsd }] });
  return { ran: true, errors: r.errors.map((e: any) => e.message || e.rawMessage) };
}
