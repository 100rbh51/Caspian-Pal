// Writes public/terms.html from the Terms of Service and the creator terms in
// src/legal/legalDocs.js, so the website shows exactly what the app shows.
// Run it after changing either text: node scripts/legal-pages.mjs
import { writeFileSync } from 'node:fs';
import { LEGAL_DOCS, LEGAL_UPDATED } from '../src/legal/legalDocs.js';

const escape = (text) => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const block = (item) => (typeof item === 'string'
  ? `      <p>${escape(item)}</p>`
  : `      <ul>\n${item.list.map((line) => `        <li>${escape(line)}</li>`).join('\n')}\n      </ul>`);

const part = (doc, anchor, number) => [
  `  <section id="${anchor}">`,
  `    <h2 class="part">${number ? `${number}. ` : ''}${escape(doc.title)}</h2>`,
  `    <p>${escape(doc.intro)}</p>`,
  '    <div class="card summary">',
  '      <h3>In short</h3>',
  `      <ul>\n${doc.summary.map((line) => `        <li>${escape(line)}</li>`).join('\n')}\n      </ul>`,
  '    </div>',
  ...doc.sections.map((section) => [
    `    <div class="card" id="${anchor === 'terms' ? '' : `${anchor}-`}${section.id}">`,
    `      <h3>${escape(section.heading)}</h3>`,
    ...section.blocks.map(block),
    '    </div>'
  ].join('\n')),
  '  </section>'
].join('\n');

const terms = LEGAL_DOCS.terms;
const creator = LEGAL_DOCS['creator-terms'];

const html = `<!DOCTYPE html>
<html lang="en-IN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Terms of Service - Caspian Pal</title>
  <meta name="description" content="The Terms of Service for Caspian Pal, including the creator monetization and Caspian Coins terms." />
  <link rel="canonical" href="https://caspianpal.me/terms.html" />
  <link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" />
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #09090b; color: #e4e4e7; max-width: 760px; margin: 0 auto; padding: 32px 20px; line-height: 1.65; }
    h1, h2, h3 { color: #ffffff; }
    h1 { border-bottom: 1px solid #27272a; padding-bottom: 12px; }
    h2.part { font-size: 1.35rem; margin-top: 40px; }
    h3 { font-size: 1.1rem; margin-top: 0; }
    .card { background: #18181b; border: 1px solid #27272a; border-radius: 12px; padding: 20px; margin: 20px 0; }
    .summary { border-color: #1e3a8a; }
    ul { padding-left: 20px; margin: 8px 0; }
    li { margin: 4px 0; }
    a { color: #60a5fa; }
    nav a { margin-right: 16px; }
  </style>
</head>
<body>
  <!-- Written by scripts/legal-pages.mjs from src/legal/legalDocs.js. Edit those, not this file. -->
  <nav><a href="/">Caspian Pal</a><a href="/privacy.html">Privacy Policy</a><a href="#creator-terms">Creator terms</a></nav>
  <h1>Terms of Service: Caspian Pal</h1>
  <p><strong>Last updated:</strong> ${escape(LEGAL_UPDATED)} | <strong>Website:</strong> <a href="https://caspianpal.me">https://caspianpal.me</a></p>
  <p>This page follows the Terms of Service in the Caspian Pal app. In the app, open the menu, then <strong>More information → Terms of Service</strong>. The creator monetization and Caspian Coins terms below are part of these terms.</p>

${part(terms, 'terms', 1)}

${part(creator, 'creator-terms', 2)}

  <div class="card">
    <h3>Contact us</h3>
    <p>Caspian Pal, Ghaziabad, Uttar Pradesh, India. Email <a href="mailto:support@caspianpal.me">support@caspianpal.me</a> or call <a href="tel:+916391801434">+91 6391801434</a>.</p>
  </div>
</body>
</html>
`;

const target = new URL('../public/terms.html', import.meta.url);
writeFileSync(target, html.replace(/\n/g, '\r\n'));
console.log(`Wrote public/terms.html (${terms.sections.length} + ${creator.sections.length} sections, updated ${LEGAL_UPDATED}).`);
