// Smoke test in Firefox with the real built extension (WXT_SMOKE=1), driven by
// WebDriver BiDi (no extra dependencies). It uses a temporary profile with
// system access, to be able to read the popup (a moz-extension page):
// Firefox 159+ asks for it with MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1; earlier
// versions, with -remote-allow-system-access.
// Usage: pnpm smoke:firefox   (optional variable FIREFOX_PATH)
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { launchFirefox } from './bidi.mjs';
import { check, sleep } from './check.mjs';
import { PNG, SESSION_COOKIE, startFakeMoodle } from './fake-moodle.mjs';

const EXTENSION_DIR = realpathSync(join(process.cwd(), '.output-smoke', 'firefox-mv3'));
const EXTENSION_ID = 'quiztractor@rovisoft.net';
const EXTENSION_UUID = '6f1f3c3e-8a51-4d7e-9a7c-5b0d8c3f2a11';

const moodle = await startFakeMoodle();
const { downloads, bidi, evaluate, waitFor, close } = await launchFirefox({
  args: ['--headless', '-remote-allow-system-access'],
  env: { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [EXTENSION_ID]: EXTENSION_UUID }) },
});

try {
  await bidi('webExtension.install', { extensionData: { type: 'path', path: EXTENSION_DIR } });
  await bidi('storage.setCookie', {
    cookie: { name: SESSION_COOKIE.name, value: { type: 'string', value: SESSION_COOKIE.value }, domain: '127.0.0.1', path: '/' },
  });

  const { context: page } = await bidi('browsingContext.create', { type: 'tab' });
  await bidi('browsingContext.navigate', { context: page, url: moodle.attemptUrl, wait: 'complete' });
  const target = encodeURIComponent('http://127.0.0.1/mod/quiz/attempt.php*');
  const popupUrl = `moz-extension://${EXTENSION_UUID}/popup.html?target=${target}`;
  // A short window, like the Firefox popup: the result does not fit without scrolling.
  await bidi('script.evaluate', {
    expression: `window.open(${JSON.stringify(popupUrl)}, '_blank', 'width=380,height=500'); true`,
    target: { context: page },
    awaitPromise: false,
    userActivation: true,
  });
  let popup;
  for (let i = 0; i < 50 && !popup; i++) {
    await sleep(200);
    const { contexts } = await bidi('browsingContext.getTree', {});
    popup = contexts.find((c) => c.url.startsWith(`moz-extension://${EXTENSION_UUID}/popup.html`))?.context;
  }
  if (!popup) throw new Error('The popup did not open.');

  await waitFor(popup, `document.getElementById('status').textContent.includes('Página 1 de 2')`);
  check(true, 'the popup recognizes the attempt and its 2 pages');

  await evaluate(popup, `document.getElementById('export-btn').click()`);
  await waitFor(popup, `/Listo|No se pudo/.test(document.getElementById('export-result').textContent)`, 30_000);
  const result = await evaluate(popup, `document.getElementById('export-result').textContent`);
  check(result.startsWith('Listo: 10 preguntas'), `exports the 10 questions of the 2 pages (${result})`);

  let zipName;
  for (let i = 0; i < 50 && !zipName; i++) {
    zipName = readdirSync(downloads).find((f) => f.endsWith('.zip'));
    if (!zipName) await sleep(200);
  }
  check(zipName !== undefined, 'the ZIP was downloaded');
  const files = unzipSync(new Uint8Array(readFileSync(join(downloads, zipName))));
  const names = Object.keys(files);
  const md = strFromU8(files[names.find((n) => n.endsWith('/quiz.md'))]);
  const json = JSON.parse(strFromU8(files[names.find((n) => n.endsWith('/quiz.json'))]));
  const png = files[names.find((n) => n.endsWith('/quiz/A2_Examen_U1.png'))];
  check((md.match(/^### \d+\. /gm) ?? []).length === 10, 'quiz.md has 10 questions');
  check(JSON.stringify(json.pages) === '[0,1]', 'quiz.json includes pages 0 and 1');
  check(png !== undefined && Buffer.from(png).equals(PNG), 'the image was downloaded with the session of the page (content.fetch)');

  await evaluate(
    popup,
    `(() => { const t = document.getElementById('answers'); t.value = '1. a, c\\n2. c\\n7. b'; t.dispatchEvent(new Event('input')); document.getElementById('apply-btn').click(); })()`,
  );
  await waitFor(popup, `document.getElementById('fill-result').textContent !== ''`);
  const fill = await evaluate(popup, `document.getElementById('fill-result').textContent`);
  check(fill === 'Aplicadas en esta página: 1, 2.', `autofill applies the ones on this page (${fill})`);
  const messages = await evaluate(popup, `document.getElementById('fill-messages').textContent`);
  check(messages.includes('Pregunta 7: está en la página 2.'), 'warns that question 7 is on page 2');
  const inView = await evaluate(
    popup,
    `document.getElementById('fill-result').getBoundingClientRect().top >= 0 &&
      document.getElementById('fill-messages').getBoundingClientRect().bottom <= innerHeight && scrollY > 0`,
  );
  check(inView, 'the popup scrolls by itself to the result and its warnings');
  const state = await evaluate(
    page,
    `['q13963:10_choice0', 'q13963:10_choice2', 'q13963:2_answer2'].every((id) => document.getElementById(id).checked)`,
  );
  check(state, 'the controls are checked on the page');

  await bidi('storage.deleteCookies', {});
  await evaluate(popup, `document.getElementById('export-btn').click()`);
  await waitFor(popup, `/Listo: 5|No se pudo/.test(document.getElementById('export-result').textContent)`, 30_000);
  const warnings = await evaluate(popup, `document.getElementById('export-warnings').textContent`);
  check(warnings.includes('No se pudo leer la página 2.'), 'without a session, page 2 counts as unavailable');

  check(moodle.log.posts.length === 0, 'the extension never made a POST (it never submitted the attempt)');
  console.log('SMOKE FIREFOX OK');
} finally {
  await close();
  await moodle.close();
}
