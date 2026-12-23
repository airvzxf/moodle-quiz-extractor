// Test against the Moodle 5.3 lab (issue #4, M1–M8) with the NORMAL extension,
// without WXT_SMOKE: the popup opens with a real click on its icon, so activeTab
// is really tested. It runs on a virtual screen (tools/browser-box): the mouse
// and the keyboard are those of xdotool, and the popup is read through
// accessibility. The debugging protocol of the browser is only used for the
// Moodle page.
// The quizzes of the lab are in Spanish and the extension runs in English (bidi.mjs
// and cdp.mjs start the browser that way): only our part of each text is in English.
// It does not run in CI: it needs `tools/moodle-lab/lab.sh up`.
// Usage: pnpm smoke:lab:firefox | pnpm smoke:lab:chrome
//        (captures in .output-smoke/<browser>-box/)
import { createHash } from 'node:crypto';
import { copyFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { STUDENT } from '../../tools/moodle-lab/login.mjs';
import { launchFirefox } from './bidi.mjs';
import { launchChromium } from './cdp.mjs';
import { check, sleep, until } from './check.mjs';
import { byId, capture, captureFailure, clearCaptures, clickOn, OUT, press, screen, type, wheel } from './screen.mjs';

const seed = JSON.parse(readFileSync(join(process.env.MQX_LAB_DIR, 'seed.json'), 'utf8'));
const origin = new URL(seed.wwwroot).origin;
const attemptUrl = (key) => `${origin}/mod/quiz/attempt.php?attempt=${seed.quizzes[key].attempt}&cmid=${seed.quizzes[key].cmid}`;
const EXTENSION_NAME = 'Quiztractor';

// --- What changes from one browser to another --------------------------------
// `open` starts the browser with the extension and returns the downloads folder
// and how to drive the page: go, evaluate, onRequest and close.

const BROWSERS = {
  firefox: {
    extensionDir: join(process.cwd(), '.output', 'firefox-mv3'),
    extensionsButton: byId('unified-extensions-button'),
    // In about:support Firefox accepts the injection without doing it; in
    // about:newtab it refuses it. The popup must say the same in both.
    restricted: ['about:support', 'about:newtab'],
    async open(extensionDir) {
      const { downloads, bidi, on, evaluate, close } = await launchFirefox({
        prefs: { 'signon.rememberSignons': false, 'browser.aboutwelcome.enabled': false },
      });
      await bidi('webExtension.install', { extensionData: { type: 'path', path: extensionDir } });
      const { contexts } = await bidi('browsingContext.getTree', {});
      const page = contexts[0].context;
      return {
        downloads,
        close,
        go: (url) => bidi('browsingContext.navigate', { context: page, url, wait: 'complete' }),
        evaluate: (expression) => evaluate(page, expression),
        onRequest: (listener) => on('network.beforeRequestSent', ({ request }) => listener(request)),
      };
    },
  },
  chrome: {
    extensionDir: join(process.cwd(), '.output', 'chrome-mv3'),
    // The interface of Chromium has no ids of its own: it is found by its class.
    extensionsButton: (el) => el.class === 'ExtensionsToolbarButton',
    restricted: ['chrome://version/', 'chrome://new-tab-page/'],
    async open(extensionDir) {
      const { downloads, on, evaluate, go, close } = await launchChromium({
        args: ['--force-renderer-accessibility', '--window-position=0,0', '--window-size=1280,1000', `--load-extension=${extensionDir}`],
      });
      return { downloads, close, go, evaluate, onRequest: (listener) => on('Network.requestWillBeSent', ({ request }) => listener(request)) };
    },
  },
};
const browserName = process.argv[2];
const browser = BROWSERS[browserName];
if (!browser) throw new Error(`Missing browser: ${Object.keys(BROWSERS).join(' or ')}.`);

// --- Popup, read through accessibility --------------------------------------

const popup = async () => (await screen()).filter((el) => /^(moz|chrome)-extension:\/\//.test(el.url));
const textOf = async (id) => (await popup()).find(byId(id))?.text ?? '';
const listOf = async (id) => (await popup()).filter((el) => el.within === id && el.role === 'list item').map((el) => el.text);

async function openPopup() {
  await clickOn(await until('the Extensions button', async () => (await screen()).find(browser.extensionsButton)));
  const entry = await until('the extension in the panel', async () =>
    (await screen()).find((el) => /button/.test(el.role) && el.name.includes(EXTENSION_NAME)));
  await clickOn(entry);
  return until('the status of the popup', async () => {
    const status = await textOf('status');
    return status && !/^(Reading|Leyendo)/.test(status) ? status : '';
  });
}
async function closePopup() {
  await press('Escape');
  await until('the popup to close', async () => (await popup()).length === 0);
}
// Scrolls the popup with the wheel, as a person would, until all of it is visible.
function reveal(id) {
  return until(`#${id} in view in the popup`, async () => {
    const all = await popup();
    const el = all.find(byId(id));
    const view = all.find((e) => e.role === 'document web');
    if (!el || !view) return null;
    const below = el.y + el.height > view.y + view.height;
    if (!below && el.y >= view.y) return el;
    await wheel(view.x + 8, view.y + 60, below ? 'down' : 'up');
    return null;
  });
}
const clickInPopup = async (id) => clickOn(await reveal(id));

// Chooses a language with the keyboard: the click opens the list of the selector,
// the first letters mark the option and Return accepts it.
async function chooseLanguage(letters, start) {
  await clickInPopup('language');
  await sleep(500); // the list is another window and takes a moment to receive keys
  await type(letters);
  await press('Return');
  return until(`the popup in the chosen language (${letters})`, async () => {
    const status = await textOf('status');
    return status.startsWith(start) ? status : '';
  });
}

async function exportZip() {
  for (const old of readdirSync(downloads)) rmSync(join(downloads, old));
  await clickInPopup('export-btn');
  const result = await until('the result of the export', async () => {
    const text = await textOf('export-result');
    return /Done|could not|expired/.test(text) ? text : '';
  }, 40_000);
  const zip = await until('the ZIP to download', () => {
    const names = readdirSync(downloads);
    return names.some((f) => /\.(part|crdownload)$/.test(f)) ? '' : names.find((f) => f.endsWith('.zip'));
  });
  const files = unzipSync(new Uint8Array(readFileSync(join(downloads, zip))));
  const read = (suffix) => strFromU8(Object.entries(files).find(([n]) => n.endsWith(suffix))[1]);
  return { result, warnings: await listOf('export-warnings'), path: join(downloads, zip), files, md: read('/quiz.md'), json: JSON.parse(read('/quiz.json')) };
}
async function fill(button) {
  await clickInPopup(button);
  // After the click, the text changes; this waits for the one of this action.
  const expected = button === 'apply-btn' ? /^(Applied|No answer was applied)/ : /^(Can be applied|No answer can be applied)/;
  const result = await until('the result of the autofill', async () => {
    const text = await textOf('fill-result');
    return expected.test(text) ? text : '';
  });
  // Without touching the wheel: the popup must bring the result into view by itself.
  const visible = await until('the result and the warnings in view', async () => {
    const shown = (await popup()).filter((el) => el.id === 'fill-result' || (el.within === 'fill-messages' && el.role === 'list item'));
    return shown.length > 0 && shown.every((el) => el.showing);
  }, 3_000).catch(() => false);
  return { result, messages: (await listOf('fill-messages')).join('\n'), visible };
}

// --- Walkthrough --------------------------------------------------------------

clearCaptures();
const manifest = JSON.parse(readFileSync(join(browser.extensionDir, 'manifest.json'), 'utf8'));
check(!manifest.host_permissions && manifest.permissions.includes('activeTab'), 'the extension is the normal one: only activeTab, without site permissions');

const { downloads, go, evaluate, onRequest, close } = await browser.open(browser.extensionDir);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Any submission of the attempt goes through these Moodle pages. In Chromium only
// the requests of the tab are seen, not those of the popup: that is why at the end
// it also checks in Moodle that the attempts are still open.
const submissions = [];

try {
  await onRequest(({ method, url }) => {
    if (/\/mod\/quiz\/(processattempt|summary)\.php/.test(url)) submissions.push(`${method} ${url}`);
  });
  const checked = async () => JSON.parse(await evaluate(`JSON.stringify(
    [...document.querySelectorAll('#responseform .answer input:checked')].map((i) =>
      i.closest('.que').querySelector('.qno').textContent + ':' + (i.closest('[class^="r"]').querySelector('.answernumber')?.textContent.trim() ?? i.value)))`));
  // It is found on the screen like the popup: through accessibility and by its id.
  const clickInPage = async (id) => {
    await evaluate(`document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await sleep(300);
    await clickOn(await until(`#${id} on the page`, async () => (await screen('--pages')).find((el) => el.id === id && el.showing)));
  };

  await go(`${origin}/login/index.php`);
  const landed = await evaluate(`fetch('/login/index.php', { method: 'POST', body: new URLSearchParams({
    logintoken: document.querySelector('[name=logintoken]').value, username: ${JSON.stringify(STUDENT.username)}, password: ${JSON.stringify(STUDENT.password)} }) }).then((r) => r.url)`);
  if (new URL(landed).pathname.startsWith('/login/')) throw new Error(`Could not log in as ${STUDENT.username}`);

  // M1–M5: quiz of 3 pages with free navigation.
  await go(attemptUrl('libre'));
  check((await checked()).length === 0, 'the attempt starts without answers');
  const status = await openPopup();
  await capture('m1-popup');
  check(status.includes('Page 1 of 3 · 2 of 6 questions here'), `M1: the click on the icon opens the popup, which recognizes the attempt (${status})`);

  let out = await exportZip();
  await capture('m2-exported');
  check(out.result.startsWith('Done: 6 questions in '), `M2: exports the 6 questions of the 3 pages (${out.result})`);
  check(JSON.stringify(out.json.pages) === '[0,1,2]' && (out.md.match(/^### \d+\. /gm) ?? []).length === 6, 'M2: quiz.json and quiz.md have the 3 pages');
  check(out.warnings.length === 0 && !out.md.includes('- [x]'), `M2: no warnings and no choices checked (${out.warnings.join(' | ')})`);

  const answers = '1. a\n2. a, c\n3. Falso\n5. a, c';
  await clickInPopup('answers');
  await type(answers);
  let filled = await fill('preview-btn');
  await capture('m4-check');
  check(filled.visible, 'M4: the result of "Check" and its warnings are in view');
  check(filled.result === 'Can be applied on this page: 1, 2.', `M4: "Check" says what can be applied (${filled.result})`);
  check((await checked()).length === 0, 'M4: "Check" does not change the page');

  const before = await evaluate('location.href');
  filled = await fill('apply-btn');
  await capture('m5-apply');
  check(filled.visible, 'M5: the result of "Apply on this page" and its warnings are in view');
  check(filled.result === 'Applied on this page: 1, 2.', `M5: it checks the ones on this page (${filled.result})`);
  check(filled.messages.includes('Question 3: it is on page 2.') && filled.messages.includes('Question 5: it is on page 3.'), 'M5: warns about the ones on other pages');
  check(JSON.stringify(await checked()) === JSON.stringify(['1:a.', '2:a.', '2:c.']), `M5: 1a, 2a and 2c are checked (${(await checked()).join(', ')})`);
  check((await evaluate('location.href')) === before && submissions.length === 0, `M5: the URL does not change and nothing is submitted (${submissions.join(', ')})`);

  await clickInPopup('detailed');
  out = await exportZip();
  await capture('m3-detailed');
  check((out.md.match(/^- \[x\] /gm) ?? []).length === 3, 'M3: the detailed mode marks with [x] the 3 chosen choices');
  check(submissions.length === 0, 'M2–M5: the extension never submitted the attempt');

  // M6: the page is changed as a person would, with the button of Moodle. That
  // submission is from Moodle, not from the extension, and it also saves what the
  // extension checked.
  await closePopup();
  await clickInPage('mod_quiz-next-nav');
  await until('page 2', async () => {
    try {
      return await evaluate(`new URLSearchParams(location.search).get('page') === '1' && document.readyState === 'complete'`);
    } catch {
      return false; // the page is changing
    }
  });
  check(submissions.length > 0, 'M6: the submission of Moodle on changing the page is detected (the listener works)');
  submissions.length = 0;
  const saved = await evaluate(`fetch(${JSON.stringify(attemptUrl('libre'))}).then((r) => r.text()).then((html) =>
    new DOMParser().parseFromString(html, 'text/html').querySelectorAll('#responseform .answer input:checked').length)`);
  check(saved === 3, `M6: Moodle saved the 3 choices that the extension checked (${saved})`);
  const second = await openPopup();
  check(second.includes('Page 2 of 3'), `M6: on page 2 the popup recognizes it (${second})`);
  check((await textOf('answers')) === answers, 'M6: the list is still there after changing the page');
  filled = await fill('apply-btn');
  await capture('m6-page-2');
  check(filled.result === 'Applied on this page: 3.', `M6: it checks the one on this page (${filled.result})`);
  check(await evaluate(`document.querySelector('input[id$="3_answerfalse"]').checked`), 'M6: "Falso" is checked in question 3');
  check(submissions.length === 0, 'M6: the extension never submitted the attempt');
  await closePopup();

  // Images in the question text and in the choices, served only with a session.
  await go(attemptUrl('imagenes'));
  await openPopup();
  out = await exportZip();
  await capture('images');
  // One of the screenshots of the stores comes from this ZIP (tools/store-images.mjs).
  copyFileSync(out.path, join(OUT, 'images.zip'));
  const inZip = Object.entries(out.files).filter(([n]) => n.endsWith('.png')).map(([, bytes]) => sha256(bytes)).sort();
  const served = JSON.parse(await evaluate(`Promise.all([...document.querySelectorAll('.que .formulation img')].map(async (img) => {
    const digest = await crypto.subtle.digest('SHA-256', await (await fetch(img.src)).arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  })).then((h) => JSON.stringify(h.sort()))`));
  check(inZip.length === 3 && JSON.stringify(inZip) === JSON.stringify(served), `images: the ZIP has all 3, with bytes identical to those of Moodle (${inZip.length} and ${served.length})`);
  check(out.warnings.length === 0, `images: no warnings (${out.warnings.join(' | ')})`);
  await closePopup();

  // Sequential navigation: only the current page can be exported.
  await go(attemptUrl('secuencial'));
  const sequential = await openPopup();
  check(sequential.includes('Page 1 of 2') && sequential.includes('sequential navigation'), `sequential: the popup says so (${sequential})`);
  await closePopup();

  // Moodle leads to the review, and not to the attempt, if the attempt is finished.
  const open = JSON.parse(await evaluate(`Promise.all(${JSON.stringify(['libre', 'imagenes', 'secuencial'].map(attemptUrl))}.map(async (url) => {
    const reply = await fetch(url);
    return new URL(reply.url).pathname.endsWith('/attempt.php') && (await reply.text()).includes('id="responseform"');
  })).then((r) => JSON.stringify(r))`));
  check(open.length === 3 && open.every(Boolean), `Moodle keeps the 3 attempts open (${open.join(', ')})`);

  // M8: pages that are not an attempt.
  await go(`${origin}/my/`);
  const notAttempt = await openPopup();
  await capture('m8-not-an-attempt');
  check(notAttempt.startsWith('This tab is not a Moodle quiz attempt'), `M8: on another Moodle page it explains it (${notAttempt})`);
  for (const url of browser.restricted) {
    await closePopup();
    await press('ctrl+l');
    await type(url);
    await press('Return');
    await until(url, async () => (await screen()).some((el) => el.role === 'document web' && el.url === url));
    const restricted = await openPopup();
    await capture(`m8-${url.replace(/\W+/g, '-').replace(/-$/, '')}`);
    check(restricted.startsWith('Open an attempt'), `M8: in ${url} it explains it (${restricted})`);
  }

  // Language, in the popup that is still open. It goes last because the captures are
  // numbered in order, and tools/store-images.mjs uses some of the ones from before.
  const spanish = await chooseLanguage('Es', 'Abre un intento');
  await capture('language-spanish');
  check(true, `language: the selector changes the popup to Spanish (${spanish})`);
  await closePopup();
  const reopened = await openPopup();
  check(reopened === spanish, `language: it is still in Spanish when the popup opens again (${reopened})`);
  const automatic = await chooseLanguage('Au', 'Open an attempt');
  check(true, `language: with "Automatic" it goes back to the one of the browser (${automatic})`);
  await closePopup();

  check(submissions.length === 0, `the extension never submitted an attempt (${submissions.join(', ')})`);
  console.log(`SMOKE LAB ${browserName.toUpperCase()} OK`);
} catch (error) {
  // If the capture fails too, the original error matters more.
  try {
    await captureFailure();
  } catch (captureError) {
    console.error(`Could not save the capture of the failure: ${captureError.message}`);
  }
  throw error;
} finally {
  await close();
}
