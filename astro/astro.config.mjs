// Astro proof: builds the Cooling Plant Selector (React island, engineering style) into ../lab/,
// served by the existing static site at /lab/cooling-plant/ (not linked, noindex).
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  integrations: [react()],
  outDir: '../lab',
  base: '/lab',
  build: { format: 'directory', assets: '_assets' },
});
