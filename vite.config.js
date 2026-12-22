import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Split large, rarely-changing vendor libraries out of the entry chunk so app
// updates don't invalidate them and no single chunk exceeds Vite's 500 kB budget.
const vendorGroups = [
  { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
  { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 20 },
  { name: 'vendor-capacitor', test: /node_modules[\\/]@capacitor[\\/]/, priority: 10 }
];

// Small files from public/ that the installed app needs offline.
const PUBLIC_SHELL_FILES = ['app-logo.png', 'icons/favicon-32.png', 'manifest.webmanifest', 'icons/icon-192.png'];

/**
 * Writes sw.js from src/serviceWorker.js with the list of this build's code files (JS and CSS only,
 * roughly 1 MB), so the installed app opens offline without ever caching media.
 */
const serviceWorkerPlugin = () => ({
  name: 'caspian-service-worker',
  apply: 'build',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const codeFiles = Object.values(bundle)
      .map((file) => file.fileName)
      .filter((fileName) => /\.(?:js|css)$/.test(fileName))
      .sort();
    const precache = ['./', ...PUBLIC_SHELL_FILES, ...codeFiles];
    const hash = createHash('sha256').update(precache.join('\n'));
    const html = bundle['index.html'];
    if (html?.type === 'asset') hash.update(String(html.source));
    for (const file of PUBLIC_SHELL_FILES) hash.update(readFileSync(new URL(`./public/${file}`, import.meta.url)));
    const source = readFileSync(new URL('./src/serviceWorker.js', import.meta.url), 'utf8')
      .replace("'__CACHE_VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
      .replace('/* __PRECACHE__ */ []', JSON.stringify(precache));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  }
});

const { version: APP_VERSION } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorkerPlugin()],
  base: './',
  // Shown at the foot of Settings and privacy.
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: vendorGroups }
      }
    }
  }
});
