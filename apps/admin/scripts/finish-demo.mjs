// GitHub Pages has no SPA fallback: serve the app for deep links via 404.html, and skip Jekyll.
import { copyFileSync, writeFileSync } from 'node:fs';
const out = new URL('../dist-demo/', import.meta.url);
copyFileSync(new URL('index.html', out), new URL('404.html', out));
writeFileSync(new URL('.nojekyll', out), '');
console.log('demo build ready in apps/admin/dist-demo');
