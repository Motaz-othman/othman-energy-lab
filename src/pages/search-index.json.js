// /search-index.json: every tool, learning path, chapter, chapter section and article, built from the published pages
// (src/lib/home/content.mjs). The home page search dialog loads it on first use.
import { loadTools, loadArticles, loadLearning, searchIndex } from '../lib/home/content.mjs';

export function GET() {
  const tools = loadTools();
  const body = JSON.stringify(searchIndex({ tools, articles: loadArticles(tools), learning: loadLearning() }));
  return new Response(body, { headers: { 'Content-Type': 'application/json' } });
}
