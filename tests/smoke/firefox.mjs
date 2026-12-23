// Smoke test in Firefox with the real built extension (WXT_SMOKE=1), driven by
// WebDriver BiDi (no extra dependencies). It uses a temporary profile with
// system access, to be able to read the popup (a moz-extension page):
// Firefox 159+ asks for it with MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1; earlier
// versions, with -remote-allow-system-access.
// The texts are written here and not taken from the catalogs: this is what is read.
// Usage: pnpm smoke:firefox   (optional variable FIREFOX_PATH)
import { readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { launchFirefox } from './bidi.mjs';
import { check, until } from './check.mjs';
import { PNG, SESSION_COOKIE, startFakeMoodle } from './fake-moodle.mjs';

const EXTENSION_DIR = realpathSync(join(process.cwd(), '.output-smoke', 'firefox-mv3'));
const EXTENSION_ID = 'quiztractor@rovisoft.net';
const EXTENSION_UUID = '6f1f3c3e-8a51-4d7e-9a7c-5b0d8c3f2a11';

const textOf = (popup, id) => evaluate(popup, `document.getElementById('${id}').textContent`);

/** The popup in a short window, like the one of Firefox: the result does not fit without scrolling. */
async function openPopup(page) {
  const target = encodeURIComponent('http://127.0.0.1/mod/quiz/attempt.php*');
  const popupUrl = `moz-extension://${EXTENSION_UUID}/popup.html?target=${target}`;
  await bidi('script.evaluate', {
    expression: `window.open(${JSON.stringify(popupUrl)}, '_blank', 'width=380,height=500'); true`,
    target: { context: page },
    awaitPromise: false,
    userActivation: true,
  });
  const popup = await until('the popup', async () => {
    const { contexts } = await bidi('browsingContext.getTree', {});
    return contexts.find((c) => c.url.startsWith(`moz-extension://${EXTENSION_UUID}/popup.html`))?.context;
  });
  // The status is the last thing it knows; while it reads the tab it ends in "…".
  await waitFor(popup, `!(document.getElementById('status')?.textContent ?? '…').endsWith('…')`);
  return popup;
}

/** Clicks the button and returns the message and what the ZIP has inside. */
async function exportZip(popup) {
  for (const old of readdirSync(downloads)) rmSync(join(downloads, old));
  await evaluate(popup, `document.getElementById('export-btn').click()`);
  await waitFor(popup, `!document.getElementById('export-result').textContent.endsWith('…')`, 30_000);
  const zipName = await until('the ZIP to download', () => readdirSync(downloads).find((f) => f.endsWith('.zip')));
  const files = unzipSync(new Uint8Array(readFileSync(join(downloads, zipName))));
  const file = (suffix) => Object.entries(files).find(([name]) => name.endsWith(suffix))?.[1];
  return {
    result: await textOf(popup, 'export-result'),
    md: strFromU8(file('/quiz.md')),
    json: JSON.parse(strFromU8(file('/quiz.json'))),
    png: file('/quiz/A2_Examen_U1.png'),
  };
}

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
  let popup = await openPopup(page);
  let status = await textOf(popup, 'status');
  check(status === 'Actividad 1. Cuestionario — Page 1 of 2 · 5 of 10 questions here', `the popup recognizes the attempt and its 2 pages (${status})`);

  const english = await exportZip(popup);
  check(english.result.startsWith('Done: 10 questions in '), `exports the 10 questions of the 2 pages (${english.result})`);
  check((english.md.match(/^### \d+\. /gm) ?? []).length === 10, 'quiz.md has 10 questions');
  check(/^Select one:$/m.test(english.md) && !english.md.includes('Selecciona'), 'quiz.md is in English');
  check(JSON.stringify(english.json.pages) === '[0,1]', 'quiz.json includes pages 0 and 1');
  check(english.png !== undefined && Buffer.from(english.png).equals(PNG), 'the image was downloaded with the session of the page (content.fetch)');

  await evaluate(
    popup,
    `(() => { const t = document.getElementById('answers'); t.value = '1. a, c\\n2. c\\n7. b'; t.dispatchEvent(new Event('input')); document.getElementById('apply-btn').click(); })()`,
  );
  await waitFor(popup, `document.getElementById('fill-result').textContent !== ''`);
  const fill = await textOf(popup, 'fill-result');
  check(fill === 'Applied on this page: 1, 2.', `autofill applies the ones on this page (${fill})`);
  const messages = await textOf(popup, 'fill-messages');
  check(messages === 'Question 7: it is on page 2. Go to that page and apply again.', `warns that question 7 is on page 2 (${messages})`);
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

  const choose = (value) => evaluate(
    popup,
    `(() => { const s = document.getElementById('language'); s.value = '${value}'; s.dispatchEvent(new Event('change')); })()`,
  );
  await choose('es');
  const texts = [];
  for (const id of ['status', 'export-btn', 'export-result', 'fill-result', 'fill-messages']) texts.push(await textOf(popup, id));
  check(
    texts[0] === 'Actividad 1. Cuestionario — Página 1 de 2 · 5 de 10 preguntas aquí' &&
      texts[1] === 'Descargar ZIP' &&
      texts[2].startsWith('Listo: 10 preguntas en ') &&
      texts[3] === 'Aplicadas en esta página: 1, 2.' &&
      texts[4] === 'Pregunta 7: está en la página 2. Ve a esa página y vuelve a aplicar.',
    `the selector changes to Spanish what was on the screen (${texts.join(' | ')})`,
  );
  check((await evaluate(popup, `document.getElementById('answers').value`)) === '1. a, c\n2. c\n7. b', 'the list is still there');
  const spanish = await exportZip(popup);
  check(spanish.result.startsWith('Listo: 10 preguntas en '), `exports in Spanish (${spanish.result})`);
  check(/^Selecciona una opción:$/m.test(spanish.md) && !spanish.md.includes('Select one'), 'quiz.md is in Spanish');

  await bidi('browsingContext.close', { context: popup });
  popup = await openPopup(page);
  status = await textOf(popup, 'status');
  check(
    status.includes('Página 1 de 2') && (await evaluate(popup, `document.getElementById('language').value`)) === 'es',
    `the language is still chosen when the popup opens again (${status})`,
  );
  await choose('auto');
  status = await textOf(popup, 'status');
  check(status.includes('Page 1 of 2'), `with "Automatic" it goes back to the language of the browser (${status})`);

  await bidi('storage.deleteCookies', {});
  const partial = await exportZip(popup);
  const warnings = await textOf(popup, 'export-warnings');
  check(partial.result.startsWith('Done: 5 questions in ') && warnings.startsWith('Page 2 could not be read.'),
    `without a session, page 2 counts as unavailable (${partial.result} ${warnings})`);

  check(moodle.log.posts.length === 0, 'the extension never made a POST (it never submitted the attempt)');
  console.log('SMOKE FIREFOX OK');
} finally {
  await close();
  await moodle.close();
}
