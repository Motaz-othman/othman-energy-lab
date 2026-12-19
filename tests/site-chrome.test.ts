// Shared site header, footer and breadcrumb (public/shared/js/chrome.js): every page gets the same destinations.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';
import { loadTools } from '../src/lib/home/content.mjs';

// loaded the way scripts/site-chrome.mjs loads it (a plain script, not a module)
const box: { module: { exports: any } } = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync('public/shared/js/chrome.js', 'utf8'), box);
const C = box.module.exports;
const tools = loadTools();
const disciplines = C.disciplines(tools, { 'data-centers': 'Data Centers', hvac: 'HVAC' });
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);

describe('site header', () => {
  const h = C.header({ kind: 'content', path: '/about/', active: 'about', disciplines });
  it('links the logo home and every main destination to its own page', () => {
    const l = hrefs(h);
    expect(l[0]).toBe('/');
    for (const p of ['/tools/', '/benchmarks/', '/learn/', '/articles/', '/about/']) expect(l).toContain(p);
    expect(l.some(x => x.startsWith('#'))).toBe(false);      // no in-page anchors in the main navigation
  });
  it('lists every tool in the Tools menu, grouped by discipline, with the discipline pages', () => {
    for (const t of tools) expect(hrefs(h)).toContain(t.href);
    expect(hrefs(h)).toContain('/data-centers/');
    expect(hrefs(h)).toContain('/hvac/');
    expect(disciplines.map((d: { href: string }) => d.href)).toEqual(['/data-centers/', '/hvac/']);
  });
  it('marks the active section, and only that one', () => {
    expect(h.match(/aria-current="page"/g)?.length).toBe(1);
    expect(h).toMatch(/<a href="\/about\/" aria-current="page">About<\/a>/);
    const t = C.header({ kind: 'tool', path: '/hvac/duct-sizing/', active: 'tools', disciplines, crumbs: [{ name: 'Home', href: '/' }, { name: 'HVAC', href: '/hvac/' }, { name: 'Duct Sizing Calculator' }] });
    expect(t).toMatch(/class="oel-ddb"[^>]*data-current/);
    expect(t).toMatch(/<a href="\/hvac\/duct-sizing\/" aria-current="page">/);
  });
  it('puts the breadcrumb inside the compact header of a tool, ending with the current page', () => {
    const t = C.header({ kind: 'tool', path: '/hvac/duct-sizing/', active: 'tools', disciplines, crumbs: [{ name: 'Home', href: '/' }, { name: 'HVAC', href: '/hvac/' }, { name: 'Duct Sizing Calculator' }] });
    expect(t).toContain('oel-tool');
    expect(t).toMatch(/<nav class="oel-crumbs" aria-label="Breadcrumb"><ol><li><a href="\/">Home<\/a><\/li><li><a href="\/hvac\/">HVAC<\/a><\/li><li aria-current="page">Duct Sizing Calculator<\/li><\/ol><\/nav>/);
    expect(h).not.toContain('oel-crumbs');                  // content pages keep the breadcrumb in the page
  });
  it('has a search button and an accessible phone menu', () => {
    expect(h).toMatch(/class="oel-search"[^>]*aria-label="Search all resources"/);
    expect(h).toMatch(/class="oel-menu"[^>]*aria-expanded="false"[^>]*aria-controls="oel-nav"/);
    expect(h).toMatch(/class="oel-ddb" aria-expanded="false" aria-controls="oel-tools"/);
  });
});

describe('site footer', () => {
  it('has Contact, the disciplines, all tools and benchmarks', () => {
    const l = hrefs(C.footer({ disciplines, year: 2026 }));
    for (const p of ['/contact/', '/data-centers/', '/hvac/', '/tools/', '/benchmarks/', '/about/', '/learn/', '/articles/']) expect(l).toContain(p);
  });
});

describe('escaping', () => {
  it('escapes names in the breadcrumb', () => {
    expect(C.crumbs([{ name: 'A & <B>' }], 'crumbs')).toContain('A &amp; &lt;B&gt;');
  });
});
