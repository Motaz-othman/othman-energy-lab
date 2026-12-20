// Writes docs/seo/search-intent.md: the primary search intent and secondary queries of every indexable page, with the
// title and description read from the build (run npm run build first). Fails if an indexable page has no intent.
// Usage: npm run seo:intent
import fs from 'node:fs';
const root = process.cwd().replace(/\\/g, '/');
const { readPages } = await import('file:///' + root + '/scripts/seo/pages.mjs');
const P = Object.fromEntries(readPages('out').map((p) => [p.url, p]));
// [url, primary intent (the engineering question), secondary queries]
const I = [
 ['/data-centers/cooling-plant/', 'Which cooling plant suits a data center in this climate, and what does it cost to run?', 'data center cooling plant comparison; air-cooled vs water-cooled chillers data center; cooling tower vs dry cooler data center energy; data center pPUE by city; ASHRAE 90.4 MLC calculator; data center WUE calculation; free cooling hours data center'],
 ['/data-centers/low-carbon-cooling/', 'What is the carbon footprint of a data center cooling system, and which plant has the lowest?', 'data center cooling CO2 emissions; cooling plant carbon footprint calculator; refrigerant leakage CO2e chiller; R-1234ze vs R-134a GWP; grid emission factor data center; desalinated water energy kWh/m3'],
 ['/data-centers/peak-shaving-tank/', 'Can chilled-water storage lower the chiller and electrical rating set by the hottest hours?', 'chilled water storage peak shaving; thermal energy storage tank sizing data center; reduce chiller plant rated power; TES tank recharge time; design temperature chiller sizing'],
 ['/data-centers/ride-through-tank/', 'How big a chilled-water tank keeps a data center cooled through a power failure and chiller restart?', 'ride-through tank sizing; chilled water buffer tank data center; thermal storage power outage data center; chiller restart time ride-through; stratified tank volume calculation'],
 ['/data-centers/rack-cooling/', 'What coolant flow, supply temperature and CDU response does a liquid-cooled GPU rack need?', 'GB300 NVL72 coolant flow; GB200 NVL72 cooling requirements; direct-to-chip liquid cooling flow rate; CDU minimum flow; ASHRAE W45 supply temperature; liquid-cooled rack pump trip'],
 ['/data-centers/airflow-simulation/', 'Will my data hall layout keep rack inlet temperatures within ASHRAE limits?', 'data center CFD online; data hall airflow simulation; fan wall data center airflow; hot aisle containment simulation; RCI RTI calculation; rack inlet temperature ASHRAE A1'],
 ['/hvac/duct-sizing/', 'What size round or rectangular duct carries this airflow at the design friction rate or velocity?', 'duct sizing calculator; equal friction duct sizing; rectangular duct equivalent diameter; duct friction loss calculator Pa/m; cfm duct size calculator; duct velocity calculator'],
 ['/data-centers/benchmarks/', 'What cooling energy, pPUE and water use should a data center cooling plant achieve in a given city?', 'data center pPUE benchmark; cooling plant energy by climate; data center water use by city; WUE benchmark'],
 ['/', 'Free engineering tools for data center cooling, HVAC design and energy performance.', 'data center cooling tools; HVAC engineering calculators; data center energy simulation'],
 ['/data-centers/', 'Which tools help design a data center cooling system?', 'data center cooling design tools; data center cooling calculator'],
 ['/hvac/', 'HVAC design calculations done with the ASHRAE equations.', 'HVAC design tools; ASHRAE duct design'],
 ['/articles/', 'Worked engineering guides for data center cooling and HVAC.', 'data center cooling guide; worked examples data center cooling'],
 ['/articles/how-to-use-cooling-plant-selector/', 'How to compare data center cooling plants hour by hour, with a 100 MW Dubai example.', 'best cooling system for data center in hot climate; data center cooling Dubai; cooling plant selection example'],
 ['/articles/how-to-use-low-carbon-cooling-selector/', 'How to calculate the yearly CO2e of a data center cooling system.', 'data center cooling emissions calculation; eGRID factor data center'],
 ['/articles/how-to-use-peak-shaving-tank/', 'How to size chilled-water storage for peak shaving and check the night recharge.', 'peak shaving tank sizing example; TES tank data center'],
 ['/articles/how-to-use-duct-sizing-calculator/', 'How to size ducts by equal friction or velocity, with typical design values.', 'duct design friction rate values; supply duct velocity recommended; Colebrook duct friction'],
 ['/articles/how-the-airflow-simulation-works/', 'How a browser-based data hall CFD model works, and how far its results can be trusted.', 'fast fluid dynamics data center; rack model CFD; RCI Herrlin; data center CFD validation'],
 ['/articles/ride-through-tank-sizing/', 'How to size a chilled-water ride-through tank: equation, restart times and a worked example.', 'ride-through tank calculation; how many minutes ride-through data center; NFPA 110 generator start time'],
 ['/articles/ashrae-90-4-mlc/', 'What the ASHRAE 90.4 MLC is, how to calculate it and the limit for each climate zone.', 'ASHRAE 90.4 MLC limits; mechanical load component calculation; ASHRAE 90.4-2025 Table 6.5'],
 ['/articles/cooling-towers-vs-adiabatic-vs-dry-coolers/', 'Which heat rejection suits a hot-climate data center: cooling towers, adiabatic or dry coolers?', 'cooling tower vs dry cooler; adiabatic cooler data center; hybrid cooler water savings'],
 ['/articles/gb300-nvl72-liquid-cooling/', 'What an NVIDIA GB300 NVL72 rack needs from the liquid cooling system.', 'GB300 NVL72 flow rate; GB300 supply temperature; NVL72 CDU sizing'],
 ['/learn/', 'Learning paths for data center cooling design.', 'learn data center cooling design'],
 ['/learn/data-center-cooling-roadmap/', 'The steps to design a data center cooling system, from brief to construction package.', 'data center cooling design process; data center mechanical design steps'],
 ['/learn/data-center-cooling-roadmap/step-1-basis-of-design/', 'What goes into a data center cooling basis of design.', 'data center basis of design; data center cooling design criteria; rack density air liquid split'],
 ['/learn/data-center-cooling-roadmap/step-2-air-distribution-containment/', 'How to size data hall air distribution and containment.', 'hot and cold aisle containment design; fan wall sizing N+1; data center bypass and recirculation airflow'],
 ['/learn/data-center-cooling-roadmap/step-3-liquid-cooling-at-the-rack/', 'How to size direct-to-chip liquid cooling and CDUs for AI racks.', 'direct-to-chip liquid cooling design; CDU sizing; rack coolant flow and pressure drop'],
 ['/learn/data-center-cooling-roadmap/step-4-facility-water-plant/', 'How to design a data center facility water plant and choose its heat rejection.', 'data center chilled water plant design; hybrid dry cooler cooling tower; free cooling hours data center'],
 ['/learn/data-center-cooling-roadmap/step-5-calculations-verification/', 'How to calculate data center cooling loads, pipe sizes, pressure drops and pump heads.', 'data center pump head calculation; chilled water pipe sizing Darcy-Weisbach; data center cooling load calculation'],
 ['/learn/data-center-cooling-roadmap/step-6-controls-monitoring/', 'How to control and monitor a data center cooling plant and its CDUs.', 'data center chiller plant sequence of operation; CDU control; differential pressure reset pump staging'],
 ['/learn/data-center-cooling-roadmap/step-7-design-deliverables/', 'What a data center cooling design package contains and how to check submittals against it.', 'data center cooling design deliverables; basis of design report; equipment schedule; cause and effect matrix; submittal review'],
 ['/about/', 'Who is behind Othman Energy Lab.', 'Othman Energy Lab; Mutaz Othman'],
 ['/contact/', 'How to contact Othman Energy Lab.', 'Othman Energy Lab contact'],
];
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|');
let md = `# Search intent map\n\nOne primary search intent (the engineering question the page answers) and the secondary queries it should rank\nfor, per indexable page. Titles and descriptions below are read from the build (\`npm run build\`, then\n\`npm run seo:intent\`), so they show what is published. Lengths are guidelines, not limits.\n\nThree focus areas: **data center cooling**, **HVAC design**, **energy performance** (pPUE, WUE, MLC, CO₂e).\n\n| Page | Primary intent | Secondary queries | Title (published) | Description (published) |\n|---|---|---|---|---|\n`;
const missing = Object.keys(P).filter((u) => !P[u].noindex && !I.some(([x]) => x === u) && u !== '/404.html');
if (missing.length) throw new Error('no intent for ' + missing);
for (const [u, pi, sq] of I) { const p = P[u]; if (!p) throw new Error('no page ' + u); md += `| ${u} | ${esc(pi)} | ${esc(sq)} | ${esc(p.title)} | ${esc(p.desc)} |\n`; }
fs.writeFileSync('docs/seo/search-intent.md', md); console.log('docs/seo/search-intent.md', I.length, 'pages');
