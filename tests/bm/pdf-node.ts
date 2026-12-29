// Node 20 lacks a few browser features pdf.js expects at load time; a correct 2D DOMMatrix is enough for reading
// vector operators and text (no rendering happens in these tests).
class M2 {
  a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
  constructor(m?: number[] | string) { if (Array.isArray(m) && m.length >= 6) [this.a, this.b, this.c, this.d, this.e, this.f] = m; }
  get is2D() { return true; } get isIdentity() { return this.a === 1 && !this.b && !this.c && this.d === 1 && !this.e && !this.f; }
  private set(x: M2) { this.a = x.a; this.b = x.b; this.c = x.c; this.d = x.d; this.e = x.e; this.f = x.f; return this; }
  multiply(o: any) { const r = new M2(); const m = this; r.a = m.a * o.a + m.c * o.b; r.b = m.b * o.a + m.d * o.b; r.c = m.a * o.c + m.c * o.d; r.d = m.b * o.c + m.d * o.d; r.e = m.a * o.e + m.c * o.f + m.e; r.f = m.b * o.e + m.d * o.f + m.f; return r; }
  multiplySelf(o: any) { return this.set(this.multiply(o)); }
  preMultiplySelf(o: any) { return this.set(new M2([o.a, o.b, o.c, o.d, o.e, o.f]).multiply(this)); }
  translate(x = 0, y = 0) { return this.multiply(new M2([1, 0, 0, 1, x, y])); }
  translateSelf(x = 0, y = 0) { return this.set(this.translate(x, y)); }
  scale(x = 1, y = x) { return this.multiply(new M2([x, 0, 0, y, 0, 0])); }
  scaleSelf(x = 1, y = x) { return this.set(this.scale(x, y)); }
  inverse() { const { a, b, c, d, e, f } = this, k = a * d - b * c; return new M2([d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]); }
  invertSelf() { return this.set(this.inverse()); }
  transformPoint(p: any) { return { x: this.a * p.x + this.c * p.y + this.e, y: this.b * p.x + this.d * p.y + this.f, z: 0, w: 1 }; }
}
(globalThis as any).DOMMatrix ??= M2;
(Promise as any).try ??= function (f: any, ...a: any[]) { return new Promise((res) => res(f(...a))); };
(Promise as any).withResolvers ??= function () { let resolve: any, reject: any; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
export {};
