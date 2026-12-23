#!/usr/bin/env node
// Turns a Moodle attempt page saved from the browser into a minimal and safe
// fixture for tests:
//   - keeps only what the extension reads: <title>, breadcrumbs, header,
//     #responseform and the navigation block of the quiz;
//   - removes <script>, <noscript> and <style>;
//   - replaces the sesskey and the real domain.
// Usage: node tools/make-fixture.mjs <input.html> <output.html>
import { readFileSync, writeFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: node tools/make-fixture.mjs <input.html> <output.html>');
  process.exit(2);
}

const raw = readFileSync(input, 'utf8');
const { document } = new JSDOM(raw, { virtualConsole: new VirtualConsole() }).window;

const sesskey = document.querySelector('input[name="sesskey"]')?.getAttribute('value') ?? null;
const parts = [
  document.querySelector('ol.breadcrumb')?.closest('nav'),
  document.querySelector('.page-header-headings'),
  document.querySelector('form#responseform'),
  document.querySelector('#mod_quiz_navblock'),
].filter((el) => el != null);

for (const el of parts) {
  el.querySelectorAll('script, noscript, style').forEach((s) => s.remove());
}

const title = document.title.trim();
let html = [
  '<!DOCTYPE html>',
  '<html lang="es-mx"><head><meta charset="utf-8">',
  `<title>${title}</title></head>`,
  '<body id="page-mod-quiz-attempt" class="path-mod-quiz">',
  ...parts.map((el) => el.outerHTML),
  '</body></html>',
  '',
].join('\n');

if (sesskey) html = html.split(sesskey).join('SESSKEY_REDACTED');
html = html.replace(/[a-z0-9.-]*unadmexico\.mx/g, 'moodle.example.test');

writeFileSync(output, html);
console.log(`${output}: ${html.length} bytes`);
