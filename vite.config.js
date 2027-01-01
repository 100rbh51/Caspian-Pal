import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { ROUTES, driveHours, splitEstimate } from './src/website/routeData.js';
import { FAQ } from './src/website/faq.js';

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
      .filter((fileName) => /\.(?:js|css)$/.test(fileName) && !fileName.startsWith('kyc/'))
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

// The on-device ID check engines (kyc/), copied from node_modules at build time so the large files
// stay out of the repository. Only loaded when a member starts an ID check; never precached.
const KYC_FILES = {
  'worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'tesseract-core-simd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  // Unpacked from the .gz: Android's packager strips a .gz ending from app assets, so a packed
  // file would not be found under its name on a phone.
  'eng.traineddata': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'vision_wasm_internal.js': 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js',
  'vision_wasm_internal.wasm': 'node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm'
};
const KYC_TYPES = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const readKycFile = (name) => {
  const data = readFileSync(new URL(`./${KYC_FILES[name]}`, import.meta.url));
  return KYC_FILES[name].endsWith('.gz') && !name.endsWith('.gz') ? gunzipSync(data) : data;
};

const kycAssetsPlugin = () => ({
  name: 'caspian-kyc-assets',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const match = /\/kyc\/([^/?#]+)/.exec(request.url || '');
      const source = match && Object.hasOwn(KYC_FILES, match[1]) ? KYC_FILES[match[1]] : null;
      if (!source) return next();
      response.setHeader('Content-Type', KYC_TYPES[match[1].slice(match[1].lastIndexOf('.'))] || 'application/octet-stream');
      response.end(readKycFile(match[1]));
      return undefined;
    });
  },
  generateBundle() {
    for (const name of Object.keys(KYC_FILES)) {
      this.emitFile({ type: 'asset', fileName: `kyc/${name}`, source: readKycFile(name) });
    }
  }
});

// The Android download on caspianpal.me (/download/caspian-pal.apk). The signed release APK is kept in
// downloads/ and added only to website builds on Vercel (VERCEL is set there), never to the build the
// Android app ships, so the app doesn't carry a copy of itself. CASPIAN_SITE_DOWNLOADS=1 adds it to
// a local build for testing.
const SITE_APK = new URL('./downloads/caspian-pal.apk', import.meta.url);
const siteDownloadsPlugin = () => ({
  name: 'caspian-site-downloads',
  apply: 'build',
  generateBundle() {
    if (!process.env.VERCEL && process.env.CASPIAN_SITE_DOWNLOADS !== '1') return;
    if (!existsSync(SITE_APK)) {
      this.warn('downloads/caspian-pal.apk is missing, so the website has no Android download.');
      return;
    }
    this.emitFile({ type: 'asset', fileName: 'download/caspian-pal.apk', source: readFileSync(SITE_APK) });
  }
});

// The website's words as plain HTML inside #root, for search engines and for the first paint. The
// page's own code replaces it when it starts. Built from the same data the page shows.
const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
const sitePrerender = () => [
  '<main id="site-static">',
  '<h1>Find your people for the road.</h1>',
  '<p>Verified travel companions for weekend road trips across India. Plan the stops together, chat as a group and split costs by UPI.</p>',
  '<p><a href="/app">Open web app</a> · <a href="/download/caspian-pal.apk">Download Android APK</a></p>',
  '<h2>Where from, and where to?</h2>',
  '<p>Rough costs per person for a group of 4. Tolls and tickets are extra.</p>',
  ...ROUTES.map((city) => `<h3>Weekend trips from ${escapeHtml(city.from)}</h3><ul>${city.routes.map((route) => `<li>${escapeHtml(city.from)} to ${escapeHtml(route.to)}: ${route.km} km, about ${driveHours(route)} hours by road, ${route.days} day${route.days === 1 ? '' : 's'}, about ₹${splitEstimate(route, 4).total.toLocaleString('en-IN')} each. ${escapeHtml(route.line)}</li>`).join('')}</ul>`),
  '<h2>Questions people ask</h2>',
  ...FAQ.map(([question, answer]) => `<h3>${escapeHtml(question)}</h3><p>${escapeHtml(answer)}</p>`),
  '<p>Caspian Pal, Ghaziabad, Uttar Pradesh, India. <a href="mailto:support@caspianpal.me">support@caspianpal.me</a> · <a href="/privacy.html">Privacy Policy</a> · <a href="/terms.html">Terms of Service</a></p>',
  '</main>'
].join('');
const sitePrerenderPlugin = () => ({
  name: 'caspian-site-prerender',
  transformIndexHtml: (html) => html.replace('<!--site-prerender-->', sitePrerender())
});

const { version: APP_VERSION } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig(({ mode }) => {
  // Server push needs Firebase in the Android app, which Gradle sets up only when
  // android/app/google-services.json is there, so the app registers for push only then.
  // VITE_FCM_ENABLED=false turns it off anyway.
  const fcmEnabled = existsSync(new URL('./android/app/google-services.json', import.meta.url))
    && loadEnv(mode, process.cwd(), 'VITE_').VITE_FCM_ENABLED !== 'false';

  return {
    plugins: [react(), tailwindcss(), sitePrerenderPlugin(), kycAssetsPlugin(), siteDownloadsPlugin(), serviceWorkerPlugin()],
    // Root paths: a trip link (/t/<code>) is two segments deep, so relative asset paths would miss.
    // The Android app serves the build from the root of its own origin, where these work too.
    base: '/',
    define: {
      // Shown at the foot of Settings and privacy.
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __FCM_ENABLED__: JSON.stringify(fcmEnabled)
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: { groups: vendorGroups }
        }
      }
    }
  };
});
