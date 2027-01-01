// After the website build: writes the rendered website into dist/index.html, so search engines and
// the first paint get the real page. dist/app.html (the app's empty shell) is left alone.
// The Android build skips this step.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const OUT = 'dist-ssr';
await build({ logLevel: 'warn', build: { ssr: 'src/website/prerender-entry.jsx', outDir: OUT, emptyOutDir: true } });
const { render } = await import(pathToFileURL(`${OUT}/prerender-entry.js`).href);
const { FAQ } = await import('../src/website/faq.js');
const markup = render();
rmSync(OUT, { recursive: true, force: true });

const fail = (message) => { throw new Error(`Prerender: ${message}`); };
if (!markup.includes('data-site-root')) fail('the website did not render.');
for (const [, url] of markup.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
  if (!existsSync(`dist${url}`)) fail(`${url} is not in the build.`);
}

const page = readFileSync('dist/index.html', 'utf8');
if (!page.includes('<div id="root"></div>')) fail('dist/index.html has no empty #root.');
// The questions in the structured data are written by hand in index.html; they must match the page.
for (const [question, answer] of FAQ) {
  if (!page.includes(JSON.stringify(question)) || !page.includes(JSON.stringify(answer))) fail(`structured data is missing "${question}".`);
}
// The Content-Security-Policy in vercel.json names each inline script by its hash.
const policy = readFileSync('vercel.json', 'utf8');
for (const [, code] of page.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  const hash = createHash('sha256').update(code.replace(/\r\n/g, '\n')).digest('base64');
  if (!policy.includes(`'sha256-${hash}'`)) fail(`vercel.json's policy is missing 'sha256-${hash}' for an inline script.`);
}
writeFileSync('dist/index.html', page.replace('<div id="root"></div>', () => `<div id="root" data-prerendered="">${markup}</div>`));
console.log(`Prerendered the website: ${Math.round(markup.length / 1024)} KB of HTML.`);
