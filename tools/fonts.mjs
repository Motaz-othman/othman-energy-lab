// Self-hosted web fonts + metric-matched fallback faces.
// Writes public/shared/fonts/*.woff2 and public/shared/css/fonts.css from the same Google Fonts files the site used
// (Manrope 400-800 variable; Barlow 400/500/600/700; Barlow Semi Condensed 500/600/700), latin + latin-ext
// (+ greek for Manrope: Δ, μ in content pages). Fallback faces ("<family> Fallback") scale a local system font with
// size-adjust / ascent / descent / line-gap overrides so text keeps its width and line height while the web font
// loads, which removes the reflow (layout shift) at the font swap. Arial (Windows, macOS, iOS; Liberation Sans and
// Helvetica are metric-compatible) first, then Roboto (Android).
//   node tools/fonts.mjs <dir with arial.ttf, arialbd.ttf, roboto.woff2, roboto-700.woff2>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromBuffer } from '@capsizecss/unpack';
import { create } from 'fontkitten';

const SYS = process.argv[2] || 'C:/Windows/Fonts';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FONTS = path.join(ROOT, 'public/shared/fonts');
const OUT_CSS = path.join(ROOT, 'public/shared/css/fonts.css');
const CSS_URL = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400..800&family=Barlow:wght@400;500;600;700&family=Barlow+Semi+Condensed:wght@500;600;700&display=swap';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const KEEP = { Manrope: ['latin', 'latin-ext', 'greek'], Barlow: ['latin', 'latin-ext'], 'Barlow Semi Condensed': ['latin', 'latin-ext'] };

const css = await (await fetch(CSS_URL, { headers: { 'user-agent': UA } })).text();
const blocks = [...css.matchAll(/\/\* ([\w-]+) \*\/\s*@font-face \{([^}]*)\}/g)].map(([, subset, body]) => ({
  subset, family: body.match(/font-family: '([^']+)'/)[1], weight: body.match(/font-weight: ([\d ]+);/)[1],
  url: body.match(/url\(([^)]+)\)/)[1], range: body.match(/unicode-range: ([^;]+);/)[1],
}));
fs.mkdirSync(OUT_FONTS, { recursive: true });
for (const f of fs.readdirSync(OUT_FONTS)) fs.unlinkSync(path.join(OUT_FONTS, f));

const faces = [], latin = {}, cover = {};
for (const b of blocks.filter(b => KEEP[b.family]?.includes(b.subset))) {
  const buf = Buffer.from(await (await fetch(b.url)).arrayBuffer());
  const ver = b.url.match(/\/v(\d+)\//)[1];
  const name = `${b.family.toLowerCase().replace(/ /g, '-')}-${b.weight.replace(' ', '-')}-${b.subset}-v${ver}.woff2`;
  fs.writeFileSync(path.join(OUT_FONTS, name), buf);
  (cover[b.family] ||= new Set()); for (const c of create(buf).characterSet) cover[b.family].add(c);
  if (b.subset === 'latin') latin[`${b.family}|${b.weight}`] = { name, m: await fromBuffer(buf) };
  faces.push(`@font-face{font-family:"${b.family}";font-style:normal;font-weight:${b.weight};font-display:swap;src:url(/shared/fonts/${name}) format("woff2");unicode-range:${b.range}}`);
}

const sys = async f => fromBuffer(fs.readFileSync(path.join(SYS, f)));
const arial = await sys('arial.ttf'), arialBd = await sys('arialbd.ttf'), rob = await sys('roboto.woff2'), robBd = await sys('roboto-700.woff2');
const pct = v => (v * 100).toFixed(2) + '%';
// capsize / next-font method: match the average character width (English letter frequency), keep the web font's
// ascent, descent and line gap.
// TUNE: width correction measured in Chromium (tools/fonts.mjs output rendered against the web font, a 200-character
// English sample at 16 px), per family and weight group [regular, bold]: the variable Manrope file's metrics describe its
// 400 instance, so its bold group needs the largest correction
const TUNE = { Manrope: [1 / 0.974, 1 / 0.919], Barlow: [1 / 1.008, 1 / 1.0125], 'Barlow Semi Condensed': [1 / 1.008, 1 / 1.0145] };
function override(t, fb, k = 1) {
  const size = k * (t.xWidthAvg / t.unitsPerEm) / (fb.xWidthAvg / fb.unitsPerEm);
  return `size-adjust:${pct(size)};ascent-override:${pct(t.ascent / (t.unitsPerEm * size))};descent-override:${pct(Math.abs(t.descent) / (t.unitsPerEm * size))};line-gap-override:${pct(t.lineGap / (t.unitsPerEm * size))}`;
}
// each fallback face covers exactly the characters its web font has (from the font files' cmap): a character the web
// font lacks (→, for example) keeps falling through to the system fonts after the stack, as it did before, so the
// rendering after the swap is unchanged
const range = set => { const c = [...set].sort((a, b) => a - b), out = []; for (let i = 0; i < c.length; i++) { let j = i; while (j + 1 < c.length && c[j + 1] === c[j] + 1) j++; const h = n => n.toString(16).toUpperCase().padStart(4, '0'); out.push(j > i ? `U+${h(c[i])}-${h(c[j])}` : `U+${h(c[i])}`); i = j; } return out.join(','); };
const fallbacks = [];
for (const fam of Object.keys(KEEP)) {
  const w = Object.keys(latin).filter(k => k.startsWith(fam + '|')).map(k => k.split('|')[1]);
  const reg = latin[`${fam}|${w.includes('400') ? '400' : w.includes('400 800') ? '400 800' : w[0]}`].m;
  const bold = latin[`${fam}|${w.includes('700') ? '700' : w.includes('400 800') ? '400 800' : w[w.length - 1]}`].m;
  // variable Manrope: one set of metrics (its default instance) for both weight groups
  for (const [fb, local, weights, t, k] of [
    [arial, 'local("Arial"),local("ArialMT"),local("Liberation Sans"),local("Helvetica")', '100 500', reg, TUNE[fam][0]],
    [arialBd, 'local("Arial Bold"),local("Arial-BoldMT"),local("Liberation Sans Bold"),local("Helvetica Bold")', '600 900', bold, TUNE[fam][1]],
  ]) fallbacks.push(`@font-face{font-family:"${fam} Fallback";font-weight:${weights};src:${local};${override(t, fb, k)};unicode-range:${range(cover[fam])}}`);
  for (const [fb, local, weights, t, k] of [
    [rob, 'local("Roboto"),local("Roboto-Regular")', '100 500', reg, TUNE[fam][0]],
    [robBd, 'local("Roboto Bold"),local("Roboto-Bold")', '600 900', bold, TUNE[fam][1]],
  ]) fallbacks.push(`@font-face{font-family:"${fam} Fallback R";font-weight:${weights};src:${local};${override(t, fb, k)};unicode-range:${range(cover[fam])}}`);
}

fs.writeFileSync(OUT_CSS, `/* generated by tools/fonts.mjs: self-hosted web fonts (same files as Google Fonts) and metric-matched fallbacks */\n${faces.join('\n')}\n${fallbacks.join('\n')}\n`);
console.log(`fonts: ${faces.length} faces, ${fallbacks.length} fallback faces ->`, path.relative(ROOT, OUT_CSS));
console.log(Object.entries(latin).map(([k, v]) => `${k} ${v.name} ${fs.statSync(path.join(OUT_FONTS, v.name)).size}`).join('\n'));
