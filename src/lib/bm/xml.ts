// Small XML reader (elements, attributes, text) for gbXML; works in the browser and in Node without a DOM.
export interface XNode { tag: string; attrs: Record<string, string>; children: XNode[]; text: string }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);
const local = (t: string) => t.replace(/^[^:]+:/, '');

export function parseXml(src: string): XNode {
  const root: XNode = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack: XNode[] = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { const t = local(m[2]); while (stack.length > 1 && stack[stack.length - 1].tag !== t) stack.pop(); if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const n: XNode = { tag: local(m[3]), attrs: {}, children: [], text: '' };
      const ar = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a: RegExpExecArray | null;
      while ((a = ar.exec(m[4] || ''))) n.attrs[local(a[1])] = decode(a[3] ?? a[4] ?? '');
      top.children.push(n);
      if (!m[5]) stack.push(n);
    } else if (m[6] !== undefined) { const t = m[6]; if (t.trim()) top.text += decode(t); }
  }
  return root;
}
export const kids = (n: XNode | undefined, tag: string) => (n ? n.children.filter((c) => c.tag === tag) : []);
export const kid = (n: XNode | undefined, tag: string) => n?.children.find((c) => c.tag === tag);
export function all(n: XNode, tag: string, out: XNode[] = []): XNode[] { for (const c of n.children) { if (c.tag === tag) out.push(c); all(c, tag, out); } return out; }
export const txt = (n: XNode | undefined) => (n ? n.text.trim() : '');
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
