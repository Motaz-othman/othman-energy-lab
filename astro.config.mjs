// Othman Energy Lab: Astro site. public/ holds the pages not yet rebuilt in Astro (served as they are);
// src/pages holds the Astro pages and React tools. Build output: out/ (deployed by Vercel).
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  site: 'https://www.oenergylab.com',
  integrations: [react()],
  outDir: './out',
  build: { format: 'directory', assets: '_assets' },
  // module workers (the Airflow Simulation solver worker imports the WASI shim)
  vite: { worker: { format: 'es' } },
});
