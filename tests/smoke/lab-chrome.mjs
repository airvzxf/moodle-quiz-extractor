// Test in Chromium with the real extension against the Moodle 5.3 lab
// (issue #12): several pages, images with a session, multiple choice,
// sequential navigation and unsupported types. It does not run in CI: it needs
// `tools/moodle-lab/lab.sh up`.
// The lab must be in Spanish and the extension runs in English, on purpose: this is
// the only test with a real Moodle in one language and the extension in the other.
// Only our part of each text is in English.
// Usage: pnpm smoke:lab   (optional variables MQX_LAB_DIR, CHROMIUM_PATH)
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { loginAsStudent } from '../../tools/moodle-lab/login.mjs';

const LAB_DIR = process.env.MQX_LAB_DIR ?? join(homedir(), '.cache', 'mqx-moodle-lab');
const seed = JSON.parse(readFileSync(join(LAB_DIR, 'seed.json'), 'utf8'));
if (seed.lang === 'en') throw new Error('The lab is in English and this test needs it in Spanish: run MQX_LAB_LANG=es tools/moodle-lab/lab.sh seed');
const origin = new URL(seed.wwwroot).origin;
const attemptUrl = (key, page = 0) => {
  const { attempt, cmid } = seed.quizzes[key];
  return `${origin}/mod/quiz/attempt.php?attempt=${attempt}&cmid=${cmid}${page ? `&page=${page}` : ''}`;
};

const EXTENSION_DIR = realpathSync(join(process.cwd(), '.output-smoke', 'chrome-mv3'));
const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable'];
const executablePath = CANDIDATES.find((p) => p && existsSync(p));
if (!executablePath) throw new Error('Chromium was not found; set CHROMIUM_PATH.');
const extensionId = [...createHash('sha256').update(EXTENSION_DIR).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + Number.parseInt(c, 16)))
  .join('');

function check(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`ok - ${message}`);
}

const profile = mkdtempSync(join(tmpdir(), 'mqx-lab-chrome-'));
const downloads = mkdtempSync(join(tmpdir(), 'mqx-lab-dl-'));
const context = await chromium.launchPersistentContext(profile, {
  executablePath,
  headless: false,
  acceptDownloads: true,
  downloadsPath: downloads,
  // Language of the browser on Linux, and so of the extension: not the one of the computer.
  env: { ...process.env, LANGUAGE: 'en' },
  args: ['--headless=new', `--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
});
context.setDefaultTimeout(60_000);

// Any submission of the attempt goes through these Moodle pages.
const forbidden = [];
context.on('request', (r) => {
  if (/\/mod\/quiz\/(processattempt|summary)\.php/.test(r.url())) forbidden.push(`${r.method()} ${r.url()}`);
});

const page = await context.newPage();
const popup = await context.newPage();

async function openPopup(script = 'attempt.php') {
  await popup.goto(`chrome-extension://${extensionId}/popup.html?target=${encodeURIComponent(`http://127.0.0.1/mod/quiz/${script}*`)}`);
  // While it reads the tab, the popup shows "Reading the tab…".
  await popup.waitForFunction(() => !/^(Reading|\s*$)/.test(document.getElementById('status')?.textContent ?? ''));
  return popup.textContent('#status');
}

async function exportZip() {
  // Playwright saves the downloads under a random name: the event is used.
  const download = context.waitForEvent('download', { timeout: 30_000 }).catch(() => null);
  await popup.click('#export-btn');
  await popup.waitForFunction(() => /Done|could not/.test(document.getElementById('export-result')?.textContent ?? ''));
  const result = await popup.textContent('#export-result');
  const warnings = await popup.$$eval('#export-warnings li', (lis) => lis.map((li) => li.textContent));
  const event = await download;
  const path = event ? await event.path() : null;
  const files = path ? unzipSync(new Uint8Array(readFileSync(path))) : {};
  const entry = (suffix) => Object.entries(files).find(([n]) => n.endsWith(suffix))?.[1];
  return { result, warnings, files, md: entry('/quiz.md') && strFromU8(entry('/quiz.md')), json: entry('/quiz.json') && JSON.parse(strFromU8(entry('/quiz.json'))) };
}

try {
  await loginAsStudent(page, origin);

  // Several pages, free navigation.
  await page.goto(attemptUrl('libre'), { waitUntil: 'domcontentloaded' });
  const freeStatus = await openPopup();
  check(freeStatus.includes('Page 1 of 3 · 2 of 6 questions here'), `free: the popup recognizes 3 pages (${freeStatus})`);
  let out = await exportZip();
  check(out.result.startsWith('Done: 6 questions in '), `free: exports the 6 questions of the 3 pages (${out.result})`);
  check(JSON.stringify(out.json?.pages) === '[0,1,2]', 'free: quiz.json includes pages 0, 1 and 2');
  check((out.md.match(/^### \d+\. /gm) ?? []).length === 6, 'free: quiz.md has 6 questions');
  const diagramUrl = out.json.questions.find((q) => q.images.length > 0)?.images[0]?.url;
  const served = Buffer.from(await (await context.request.get(diagramUrl)).body());
  const zipped = Object.entries(out.files).find(([n]) => /\/quiz\/[^/]+\.png$/.test(n))?.[1];
  check(zipped && served.subarray(0, 4).toString('hex') === '89504e47' && Buffer.from(zipped).equals(served),
    'free: the image of page 2 was downloaded with the session (bytes identical to Moodle)');
  check(out.warnings.length === 0, `free: no warnings (${out.warnings.join(' | ')})`);

  // Autofill: single and multiple choice on the current page; question 5 is on another one.
  await popup.fill('#answers', '1. a\n2. a, c\n5. a, c');
  await popup.click('#apply-btn');
  await popup.waitForFunction(() => (document.getElementById('fill-result')?.textContent ?? '') !== '');
  check((await popup.textContent('#fill-result')) === 'Applied on this page: 1, 2.', 'free: autofill applies 1 and 2');
  check((await popup.textContent('#fill-messages')).includes('Question 5: it is on page 3.'), 'free: warns that question 5 is on page 3');
  const checked = await page.$$eval('#responseform input:checked[type="radio"], #responseform input:checked[type="checkbox"]',
    (inputs) => inputs.filter((i) => !i.name.endsWith(':flagged')).map((i) => i.closest('.que').querySelector('.qno').textContent + ':' + i.closest('[class^="r"]').querySelector('.answernumber').textContent.trim()));
  check(JSON.stringify(checked) === JSON.stringify(['1:a.', '2:a.', '2:c.']), `free: 1a, 2a and 2c are checked (${checked.join(', ')})`);

  // True/false (#18): question 3 is answered with "Falso"; question 4 suggests its choices.
  await page.goto(attemptUrl('libre', 1), { waitUntil: 'domcontentloaded' });
  await openPopup();
  await popup.fill('#answers', '3. Falso\n4. z');
  await popup.click('#apply-btn');
  await popup.waitForFunction(() => (document.getElementById('fill-result')?.textContent ?? '') !== '');
  check((await popup.textContent('#fill-result')) === 'Applied on this page: 3.', 'true/false: "3. Falso" is applied');
  check((await popup.textContent('#fill-messages')).includes('Question 4: option “z” does not exist. Options: a. Topología de estrella · b. Topología de anillo · c. Topología de bus.'),
    'true/false: the choice that does not exist suggests the choices of question 4');
  const truth = await page.$$eval('input[id$="_answertrue"], input[id$="_answerfalse"]', (inputs) => inputs.filter((i) => i.checked).map((i) => i.id.replace(/^q\d+:/, '')));
  check(JSON.stringify(truth) === JSON.stringify(['3_answerfalse']), `true/false: "Falso" is checked in question 3 (${truth.join(', ')})`);

  // Sequential navigation: only the current page, but it knows how many there are.
  await page.goto(attemptUrl('secuencial'), { waitUntil: 'domcontentloaded' });
  const seqStatus = await openPopup();
  check(seqStatus.includes('Page 1 of 2') && seqStatus.includes('sequential navigation'), `sequential: the popup says so (${seqStatus})`);
  out = await exportZip();
  check(out.result.startsWith('Done: 2 questions in '), `sequential: exports only the current page (${out.result})`);

  // Images in the question text and in the choices.
  await page.goto(attemptUrl('imagenes'), { waitUntil: 'domcontentloaded' });
  await openPopup();
  out = await exportZip();
  const pngs = Object.keys(out.files).filter((n) => n.endsWith('.png'));
  check(pngs.length === 3, `images: the ZIP has the 3 images (${pngs.join(', ')})`);
  check(out.warnings.length === 0, `images: no warnings (${out.warnings.join(' | ')})`);

  // Unsupported types: they are exported with a warning, one per question.
  await page.goto(attemptUrl('no-soportadas'), { waitUntil: 'domcontentloaded' });
  await openPopup();
  out = await exportZip();
  check(out.result.startsWith('Done: 7 questions in '), `unsupported: exports all 7 (${out.result})`);
  check(out.warnings.length === 6, `unsupported: 6 warnings (${out.warnings.length})`);

  // Review of a finished attempt: export only, without autofill.
  const rev = seed.quizzes.revision;
  await page.goto(`${origin}/mod/quiz/review.php?attempt=${rev.attempt}&cmid=${rev.cmid}`, { waitUntil: 'domcontentloaded' });
  const revStatus = await openPopup('review.php');
  check(revStatus === 'Review: Revisión completa · 6 questions', `review: the popup recognizes it (${revStatus})`);
  check(await popup.isHidden('#fill'), 'review: it does not offer autofill');
  out = await exportZip();
  check(out.result.startsWith('Done: 6 questions in mqx-lab-unidad-2-revision-completa-review.zip'), `review: exports all 6 (${out.result})`);
  check(out.json?.kind === 'review' && out.json.summary.length === 6, 'review: quiz.json has the kind and the summary');
  check(out.md.includes('**Result:** ✅ 2 correct · ◐ 1 partially correct · ❌ 2 incorrect · ➖ 1 not answered'),
    'review: quiz.md has the count of the result');

  check(forbidden.length === 0, `the attempt was never submitted (${forbidden.join(', ')})`);
  console.log('SMOKE LAB CHROME OK');
} finally {
  await context.close();
  for (const dir of [profile, downloads]) {
    if (dir.startsWith(tmpdir())) rmSync(dir, { recursive: true, force: true });
  }
}
