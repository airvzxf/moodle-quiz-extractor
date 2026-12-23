// Smoke test in Chromium with the real built extension (WXT_SMOKE=1).
// The texts are written here and not taken from the catalogs: this is what is read.
// Usage: pnpm smoke:chrome   (optional variable CHROMIUM_PATH)
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { check } from './check.mjs';
import { PNG, SESSION_COOKIE, startFakeMoodle } from './fake-moodle.mjs';

const EXTENSION_DIR = realpathSync(join(process.cwd(), '.output-smoke', 'chrome-mv3'));
const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable'];
const executablePath = CANDIDATES.find((p) => p && existsSync(p));
if (!executablePath) throw new Error('Chromium was not found; set CHROMIUM_PATH.');

// Id of an unpacked extension: SHA-256 of its absolute path, 32 nibbles → a..p.
const extensionId = [...createHash('sha256').update(EXTENSION_DIR).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + Number.parseInt(c, 16)))
  .join('');
const POPUP_URL = `chrome-extension://${extensionId}/popup.html?target=${encodeURIComponent('http://127.0.0.1/mod/quiz/attempt.php*')}`;

const temporary = [];
function temporaryDir(name) {
  const dir = mkdtempSync(join(tmpdir(), name));
  temporary.push(dir);
  return dir;
}

/**
 * Chromium with a new profile and the extension. On Linux the language of the
 * browser comes from LANGUAGE: this way it does not depend on the computer. (The
 * `locale` of Playwright only changes the pages, not browser.i18n.)
 */
async function launch(language) {
  const context = await chromium.launchPersistentContext(temporaryDir('mqx-smoke-chrome-'), {
    executablePath,
    headless: false,
    acceptDownloads: true,
    downloadsPath: temporaryDir('mqx-smoke-dl-'),
    env: { ...process.env, LANGUAGE: language },
    args: [
      '--headless=new',
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
    ],
  });
  await context.addCookies([{ ...SESSION_COOKIE, domain: '127.0.0.1', path: '/' }]);
  const page = await context.newPage();
  await page.goto(moodle.attemptUrl);
  return { context, page };
}

async function openPopup(context) {
  const popup = await context.newPage();
  await popup.goto(POPUP_URL);
  // The status is the last thing it knows; while it reads the tab it ends in "…".
  await popup.waitForFunction(() => !document.getElementById('status').textContent.endsWith('…'));
  return { popup, status: await popup.textContent('#status') };
}

/** Clicks the button and returns the message and what the ZIP has inside. */
async function exportZip(context, popup) {
  const download = context.waitForEvent('download', { timeout: 20_000 });
  await popup.click('#export-btn');
  const event = await download;
  await popup.waitForFunction(() => !document.getElementById('export-result').textContent.endsWith('…'));
  const files = unzipSync(new Uint8Array(readFileSync(await event.path())));
  const file = (suffix) => Object.entries(files).find(([name]) => name.endsWith(suffix))?.[1];
  return {
    result: await popup.textContent('#export-result'),
    md: strFromU8(file('/quiz.md')),
    json: strFromU8(file('/quiz.json')),
    png: file('/quiz/A2_Examen_U1.png'),
  };
}

const moodle = await startFakeMoodle();
const { context, page } = await launch('en');
let spanish;
try {
  let { popup, status } = await openPopup(context);
  check(status === 'Actividad 1. Cuestionario — Page 1 of 2 · 5 of 10 questions here', `the popup recognizes the attempt and its 2 pages (${status})`);

  const english = await exportZip(context, popup);
  check(english.result.startsWith('Done: 10 questions in '), `exports the 10 questions of the 2 pages (${english.result})`);
  check((english.md.match(/^### \d+\. /gm) ?? []).length === 10, 'quiz.md has 10 questions');
  check(/^Select one:$/m.test(english.md) && !english.md.includes('Selecciona'), 'quiz.md is in English');
  check(JSON.stringify(JSON.parse(english.json).pages) === '[0,1]', 'quiz.json includes pages 0 and 1');
  check(english.png !== undefined && Buffer.from(english.png).equals(PNG), 'the image was downloaded with the session of the page');
  check(moodle.log.gets.some((g) => g.includes('page=1')), 'page 2 was requested with GET');

  await popup.fill('#answers', '1. a, c\n2. c\n7. b');
  await popup.click('#apply-btn');
  await popup.waitForFunction(() => (document.getElementById('fill-result')?.textContent ?? '') !== '');
  const fill = await popup.textContent('#fill-result');
  check(fill === 'Applied on this page: 1, 2.', `autofill applies the ones on this page (${fill})`);
  const messages = await popup.textContent('#fill-messages');
  check(messages === 'Question 7: it is on page 2. Go to that page and apply again.', `warns that question 7 is on page 2 (${messages})`);
  const state = await page.evaluate(() =>
    ['q13963:10_choice0', 'q13963:10_choice2', 'q13963:2_answer2'].map((id) => document.getElementById(id).checked),
  );
  check(state.every(Boolean), 'the controls are checked on the page');

  // Language: with the keyboard, as a person would.
  const requests = moodle.log.gets.length;
  await popup.focus('#language');
  await popup.keyboard.type('Es');
  await popup.waitForFunction(() => document.documentElement.lang === 'es');
  const texts = await popup.$$eval('#status, #export-btn, #export-result, #fill-result, #fill-messages', (nodes) => nodes.map((n) => n.textContent));
  check(
    texts[0] === 'Actividad 1. Cuestionario — Página 1 de 2 · 5 de 10 preguntas aquí' &&
      texts[1] === 'Descargar ZIP' &&
      texts[2].startsWith('Listo: 10 preguntas en ') &&
      texts[3] === 'Aplicadas en esta página: 1, 2.' &&
      texts[4] === 'Pregunta 7: está en la página 2. Ve a esa página y vuelve a aplicar.',
    `the selector changes to Spanish what was on the screen (${texts.join(' | ')})`,
  );
  check((await popup.inputValue('#answers')) === '1. a, c\n2. c\n7. b' && moodle.log.gets.length === requests, 'the list is still there and nothing was requested again');
  const translated = await exportZip(context, popup);
  check(translated.result.startsWith('Listo: 10 preguntas en '), `exports in Spanish (${translated.result})`);
  check(/^Selecciona una opción:$/m.test(translated.md) && !translated.md.includes('Select one'), 'quiz.md is in Spanish');
  // The answers that were just applied are in the page: they are the only difference.
  const data = (json) => json.replaceAll('"selected": true', '"selected": false');
  check(data(translated.json) === data(english.json), 'quiz.json is the same in both languages');

  await popup.close();
  ({ popup, status } = await openPopup(context));
  check(status.includes('Página 1 de 2') && (await popup.inputValue('#language')) === 'es', `the language is still chosen when the popup opens again (${status})`);
  await popup.selectOption('#language', 'auto');
  status = await popup.textContent('#status');
  check(status.includes('Page 1 of 2'), `with "Automatic" it goes back to the language of the browser (${status})`);

  await context.clearCookies();
  await popup.click('#export-btn');
  await popup.waitForFunction(() => /Done|could not/.test(document.getElementById('export-result')?.textContent ?? ''));
  const partial = await popup.textContent('#export-result');
  const warnings = await popup.textContent('#export-warnings');
  check(partial.startsWith('Done: 5 questions in ') && warnings.startsWith('Page 2 could not be read.'), `without a session, page 2 counts as unavailable (${partial} ${warnings})`);

  // If main.ts could not run, style.css shows the popup anyway, in English.
  const broken = await context.newPage();
  await (await context.newCDPSession(broken)).send('Emulation.setScriptExecutionDisabled', { value: true });
  await broken.goto(POPUP_URL);
  await broken.waitForSelector('#status', { state: 'visible', timeout: 5_000 });
  check((await broken.textContent('#status')) === 'Reading the tab…', 'the popup never stays hidden, not even without its script');

  spanish = await launch('es_MX');
  ({ popup, status } = await openPopup(spanish.context));
  check(status.includes('Página 1 de 2') && (await popup.inputValue('#language')) === 'auto', `with the browser in Spanish it opens in Spanish (${status})`);

  check(moodle.log.posts.length === 0, 'the extension never made a POST (it never submitted the attempt)');
  console.log('SMOKE CHROME OK');
} finally {
  await context.close();
  await spanish?.context.close();
  await moodle.close();
  for (const dir of temporary) {
    if (dir.startsWith(tmpdir())) rmSync(dir, { recursive: true, force: true });
  }
}
