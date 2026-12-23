#!/usr/bin/env node
// Captures real pages of the Moodle lab (issue #12) as fixtures.
//
// It logs in as the student of the lab, opens each attempt (attempt.php, all
// its pages) and each review (review.php), and saves in tests/fixtures/lab/
// only the parts that the extension reads, without <script> or <style>, with
// the sesskey and the origin replaced. The content is made up (questions.xml):
// there is no personal data.
//
// Usage: node tools/moodle-lab/capture.mjs   (requires `lab.sh up`, in Spanish)
// Variables: MQX_LAB_DIR, CHROMIUM_PATH.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { chromium } from 'playwright-core';
import { loginAsStudent } from './login.mjs';

const LAB_DIR = process.env.MQX_LAB_DIR ?? join(homedir(), '.cache', 'mqx-moodle-lab');
const OUT_DIR = join(process.cwd(), 'tests', 'fixtures', 'lab');
const FAKE_ORIGIN = 'https://moodle.example.test';

const seed = JSON.parse(readFileSync(join(LAB_DIR, 'seed.json'), 'utf8'));
// The fixtures and the tests that use them are in Spanish.
if (seed.lang === 'en') throw new Error('The lab is in English and the fixtures are in Spanish: run MQX_LAB_LANG=es tools/moodle-lab/lab.sh seed');
const origin = new URL(seed.wwwroot).origin;

const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable'];
const executablePath = CANDIDATES.find((p) => p && existsSync(p));
if (!executablePath) throw new Error('Chromium was not found; set CHROMIUM_PATH.');

function clean(raw) {
  const { document } = new JSDOM(raw, { virtualConsole: new VirtualConsole() }).window;
  const sesskey = document.querySelector('input[name="sesskey"]')?.getAttribute('value');
  // Only what the extension reads (like tools/make-fixture.mjs): breadcrumbs,
  // header, main content (form of the attempt or summary of the review) and the
  // navigation block of the quiz.
  const parts = [
    document.querySelector('ol.breadcrumb')?.closest('nav'),
    document.querySelector('#page-header'),
    document.querySelector('#region-main'),
    document.querySelector('#mod_quiz_navblock'),
  ].filter((el) => el != null);
  for (const el of parts) {
    el.querySelectorAll('script, style, noscript, link').forEach((s) => s.remove());
  }
  const body = document.body;
  const bodyAttrs = ['id', 'class'].map((a) => `${a}="${body.getAttribute(a) ?? ''}"`).join(' ');
  let html = [
    '<!DOCTYPE html>',
    `<html lang="${document.documentElement.lang}"><head><meta charset="utf-8">`,
    `<title>${document.title}</title></head>`,
    `<body ${bodyAttrs}>`,
    ...parts.map((el) => el.outerHTML),
    '</body></html>',
    '',
  ].join('\n');
  if (sesskey) html = html.replaceAll(sesskey, 'SESSKEY');
  const fake = new URL(FAKE_ORIGIN);
  const real = new URL(origin);
  return html
    .replaceAll(origin, FAKE_ORIGIN)
    .replaceAll(encodeURIComponent(origin), encodeURIComponent(FAKE_ORIGIN))
    .replaceAll(origin.replaceAll('/', '\\/'), FAKE_ORIGIN.replaceAll('/', '\\/')) // JSON with escaped slashes
    .replaceAll(`${real.hostname.replaceAll('.', '-')}--${real.port}`, fake.hostname.replaceAll('.', '-')); // class of <body>
}

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
// The HTML comes complete from the server; there is no need to wait for CSS or JS
// (the first load after purging the caches recompiles the theme and is slow).
page.setDefaultTimeout(120_000);
mkdirSync(OUT_DIR, { recursive: true });
/** name → URL with which it was opened (fake origin), for the tests. */
const manifest = {};

async function save(name, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).pathname !== new URL(url).pathname) {
    throw new Error(`${name}: Moodle redirected to ${page.url()}`);
  }
  writeFileSync(join(OUT_DIR, `${name}.html`), clean(await page.content()));
  manifest[name] = url.replace(origin, FAKE_ORIGIN);
  console.log(`ok - ${name}`);
}

try {
  await loginAsStudent(page, origin);

  const pages = { 'una-pagina': 1, libre: 3, secuencial: 1, imagenes: 1, 'no-soportadas': 1 };
  for (const [key, count] of Object.entries(pages)) {
    const { cmid, attempt } = seed.quizzes[key];
    for (let p = 0; p < count; p++) {
      const suffix = count > 1 ? `-p${p}` : '';
      await save(`attempt-${key}${suffix}`, `${origin}/mod/quiz/attempt.php?attempt=${attempt}&cmid=${cmid}${p ? `&page=${p}` : ''}`);
    }
  }
  for (const key of ['revision', 'revision-limitada']) {
    const { cmid, attempt } = seed.quizzes[key];
    await save(`review-${key}`, `${origin}/mod/quiz/review.php?attempt=${attempt}&cmid=${cmid}`);
  }
  // The review of a quiz of several pages, one page at a time and complete.
  const rev = seed.quizzes.revision;
  await save('review-revision-p1', `${origin}/mod/quiz/review.php?attempt=${rev.attempt}&cmid=${rev.cmid}&page=1`);
  await save('review-revision-showall', `${origin}/mod/quiz/review.php?attempt=${rev.attempt}&cmid=${rev.cmid}&showall=1`);
  writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
} finally {
  await browser.close();
}
