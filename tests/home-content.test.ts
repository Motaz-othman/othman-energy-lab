// Home page content discovery: the home page lists what is published, so a new tool, article or lesson appears
// without editing the page (src/lib/home/content.mjs).
import { describe, it, expect } from 'vitest';
import { loadTools, loadArticles, loadLearning, loadBenchmarks, searchIndex, imageSize } from '../src/lib/home/content.mjs';
import fs from 'node:fs';

describe('home page content', () => {
  const tools = loadTools(), articles = loadArticles(tools), learning = loadLearning(), bench = loadBenchmarks();

  it('finds every tool page, plain or Astro, with a name, type, group and link', () => {
    const hrefs = tools.map(t => t.href);
    for (const h of ['/data-centers/airflow-simulation/', '/hvac/duct-sizing/', '/data-centers/cooling-plant/', '/data-centers/rack-cooling/', '/data-centers/benchmarks/'])
      expect(hrefs).toContain(h);
    for (const t of tools) { expect(t.name).toBeTruthy(); expect(['Simulation', 'Calculator', 'Benchmark']).toContain(t.type); expect(t.group).toBeTruthy(); expect(t.blurb).not.toMatch(/\{cities\}/); }
    expect(hrefs.some(h => /^\/(shared|articles|learn|about|contact)\//.test(h))).toBe(false);
  });

  it('lists every published article with a reading time, group and image', () => {
    const slugs = fs.readdirSync('public/articles').filter(d => fs.existsSync(`public/articles/${d}/index.html`));
    expect(articles.map(a => a.slug).sort()).toEqual(slugs.sort());
    for (const a of articles) { expect(a.minutes).toBeGreaterThan(0); expect(a.group).toBeTruthy(); expect(a.href).toBe(`/articles/${a.slug}/`); }
    for (const a of articles.filter(a => a.img)) { expect(a.w).toBeGreaterThan(0); expect(a.h).toBeGreaterThan(0); }
  });

  it('reads the roadmap steps and links the published lessons', () => {
    const p = learning.find(l => l.id === 'data-center-cooling-roadmap')!;
    expect(p.roadmap.length).toBe(7);
    expect(p.roadmap[0].lesson?.href).toBe('/learn/data-center-cooling-roadmap/step-1-basis-of-design/');
    expect(p.lessons[0].topics.map(t => t.id)).toEqual(['it-load', 'rack-density', 'climate', 'redundancy', 'bod']);
  });

  it('has an energy value for each plant in each benchmark city', () => {
    expect(bench.cities.length).toBeGreaterThanOrEqual(33);
    for (const c of bench.cities) expect(c.E.length).toBe(bench.plants.length);
  });

  it('builds a search index covering tools, chapters, sections and articles', () => {
    const idx = searchIndex({ tools, articles, learning });
    expect(idx.filter(r => r.t === 'Article').length).toBe(articles.length);
    expect(idx.some(r => r.h.includes('#rack-density'))).toBe(true);
  });

  it('reads image sizes from webp and jpeg files', () => {
    expect(imageSize('/shared/img/home/airflow-3d.webp')).toEqual([1400, 929]);
    expect(imageSize('/shared/img/articles/ashrae-90-4-mlc.jpg')).toEqual([960, 640]);
  });
});
