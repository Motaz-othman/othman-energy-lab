// SEO configuration: the one place for the site origin, hosts, legacy URLs, llms.txt layout and check limits.
// Page titles, descriptions, canonicals and structured data live in the pages themselves; the build reads
// them from out/ (scripts/seo/pages.mjs), so sitemap.xml and llms.txt cannot drift from the pages.

export const ORIGIN = 'https://www.oenergylab.com';
export const PROD_HOST = 'www.oenergylab.com';

// Production aliases that serve the same deployment and must redirect to ORIGIN in one hop.
// Only these exact hosts are redirected: preview deployments (other *.vercel.app hosts) are left alone.
export const ALIAS_HOSTS = ['othman-energy-lab1.vercel.app'];

// Pages that moved. [old path, new path, options], both without a trailing slash. { retired: true } marks a tool
// that was removed and folded into another page: files under its old folder go to the new page, not a matching path.
export const LEGACY = [
  ['/data-centers/cooling-co2', '/data-centers/cooling-plant', { retired: true }],
  ['/data-centers/low-carbon-cooling', '/data-centers/cooling-plant', { retired: true }],
  ['/lab/cooling-plant', '/data-centers/cooling-plant'],
  ['/data-centers/duct-sizing', '/hvac/duct-sizing'],
];

// Long-lived immutable caching applies to this folder only (astro.config.mjs build.assets).
// Every file in it must carry a content hash in its name; the build fails otherwise.
export const IMMUTABLE_DIR = '_assets';
export const HASHED_NAME = /[.-][A-Za-z0-9_-]{8}\.[a-z0-9]+$/;
export const IMMUTABLE_VALUE = 'public, max-age=31536000, immutable';

// Engine binaries, numerical datasets and unhashed scripts: they keep their names between releases, so they
// must be revalidated on every load. The check simulates the deployed rules on each of these files (they must
// exist in out/) and fails if any would be cached as immutable or redirected.
export const ENGINE_SAMPLES = [
  '/airflow/ffd.wasm',
  '/airflow/example-quick.bin.gz',
  '/shared/data/weather/dubai.js',
  '/shared/data/home-cities.json',
  '/shared/js/cooling-model.js',
  '/data-centers/cooling-plant/js/app.js',
  '/search-index.json',
];

// Pages whose title differs from its H1 on purpose, and how they are named in llms.txt.
export const LLMS_NAME = { '/': 'Home: tools, benchmarks, learning roadmap and articles', '/about/': 'About OEnergy Lab' };

// llms.txt sections, in order. A page goes into the first section whose test matches its path.
export const SECTIONS = [
  { title: 'Data center tools', test: (u) => /^\/data-centers\/(?!benchmarks\/)[^/]+\/$/.test(u), tool: true },
  { title: 'HVAC tools', test: (u) => /^\/hvac\/[^/]+\/$/.test(u), tool: true },
  { title: 'Benchmarks and data', test: (u) => u === '/data-centers/benchmarks/' },
  { title: 'Learning paths', test: (u) => u.startsWith('/learn/') },
  { title: 'Articles', test: (u) => /^\/articles\/[^/]+\/$/.test(u) },
  { title: 'Site sections', test: (u) => ['/', '/tools/', '/benchmarks/', '/data-centers/', '/hvac/', '/articles/'].includes(u) },
  { title: 'About', test: (u) => ['/about/', '/contact/'].includes(u) },
];
export const isToolPage = (u) => SECTIONS.some((s) => s.tool && s.test(u));
// tool pages whose engineering documentation is a separate article (the airflow tool runs full-screen)
export const DOC_ELSEWHERE = { '/data-centers/airflow-simulation/': '/articles/how-the-airflow-simulation-works/', '/data-centers/peak-shaving-tank/': '/articles/how-to-use-peak-shaving-tank/', '/data-centers/ride-through-tank/': '/articles/ride-through-tank-sizing/', '/hvac/duct-sizing/': '/articles/how-to-use-duct-sizing-calculator/', '/data-centers/rack-cooling/': '/articles/gb300-nvl72-liquid-cooling/' };

export const LLMS_HEADER = `# OEnergy Lab

> Free, code-based engineering tools that guide engineers and clients to the right cooling and energy system for data centers and other critical and high-demand buildings: less energy, lower cost and a cleaner planet. Founded by Eng. Mutaz Othman, a mechanical design engineer with 11 years of experience in the GCC (data centers, healthcare, malls and high-rise towers).

Focus areas: data center cooling (cooling plant selection, carbon footprint, chilled-water storage for peak shaving and ride-through, liquid-cooled rack requirements, data hall airflow simulation), HVAC design (duct sizing with the ASHRAE duct design equations) and energy performance (cooling energy, pPUE, WUE, the ASHRAE 90.4 MLC and CO₂e). Each tool states its method, inputs, outputs, validation status and limitations in plain HTML, on its page or in its method article.

Methods and data draw on published standards and datasets, including ASHRAE 90.1-2025, ASHRAE 90.4-2025, AHRI 551/591, the ASHRAE 2025 Handbook of Fundamentals climatic design conditions and EPA eGRID. Weather: measured typical-year hourly data (TMYx 2011–2025) for 33 data center cities. Results are screening-level; confirm with vendor selections and a detailed design.`;

export const LLMS_FOOTER = `Founder profile: https://www.linkedin.com/in/mutaz-othman-48aa1556/`;

// Warning thresholds (never build-blocking).
export const LIMITS = { titleMax: 70, descMin: 70, descMax: 170, toolMinWords: 300 };
