// Prueba de humo en Firefox con la extensión real compilada (WXT_SMOKE=1),
// manejada por WebDriver BiDi (sin dependencias extra). Usa un perfil temporal
// con acceso de sistema para poder leer el popup (página moz-extension):
// Firefox 159+ lo pide con MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1; las versiones
// anteriores, con -remote-allow-system-access.
// Uso: pnpm smoke:firefox   (variable opcional FIREFOX_PATH)
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { launchFirefox } from './bidi.mjs';
import { check, sleep } from './check.mjs';
import { PNG, SESSION_COOKIE, startFakeMoodle } from './fake-moodle.mjs';

const EXTENSION_DIR = realpathSync(join(process.cwd(), '.output-smoke', 'firefox-mv3'));
const EXTENSION_ID = 'moodle-quiz-extractor@airvzxf.dev';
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
  // Ventana baja, como el popup de Firefox: el resultado no cabe sin desplazarse.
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
  if (!popup) throw new Error('No se abrió el popup.');

  await waitFor(popup, `document.getElementById('status').textContent.includes('Página 1 de 2')`);
  check(true, 'el popup reconoce el intento y sus 2 páginas');

  await evaluate(popup, `document.getElementById('export-btn').click()`);
  await waitFor(popup, `/Listo|No se pudo/.test(document.getElementById('export-result').textContent)`, 30_000);
  const result = await evaluate(popup, `document.getElementById('export-result').textContent`);
  check(result.startsWith('Listo: 10 preguntas'), `exporta las 10 preguntas de las 2 páginas (${result})`);

  let zipName;
  for (let i = 0; i < 50 && !zipName; i++) {
    zipName = readdirSync(downloads).find((f) => f.endsWith('.zip'));
    if (!zipName) await sleep(200);
  }
  check(zipName !== undefined, 'el ZIP se descargó');
  const files = unzipSync(new Uint8Array(readFileSync(join(downloads, zipName))));
  const names = Object.keys(files);
  const md = strFromU8(files[names.find((n) => n.endsWith('/quiz.md'))]);
  const json = JSON.parse(strFromU8(files[names.find((n) => n.endsWith('/quiz.json'))]));
  const png = files[names.find((n) => n.endsWith('/quiz/A2_Examen_U1.png'))];
  check((md.match(/^### \d+\. /gm) ?? []).length === 10, 'quiz.md tiene 10 preguntas');
  check(JSON.stringify(json.pages) === '[0,1]', 'quiz.json incluye las páginas 0 y 1');
  check(png !== undefined && Buffer.from(png).equals(PNG), 'la imagen se descargó con la sesión de la página (content.fetch)');

  await evaluate(
    popup,
    `(() => { const t = document.getElementById('answers'); t.value = '1. a, c\\n2. c\\n7. b'; t.dispatchEvent(new Event('input')); document.getElementById('apply-btn').click(); })()`,
  );
  await waitFor(popup, `document.getElementById('fill-result').textContent !== ''`);
  const fill = await evaluate(popup, `document.getElementById('fill-result').textContent`);
  check(fill === 'Aplicadas en esta página: 1, 2.', `autollenado aplica las de esta página (${fill})`);
  const messages = await evaluate(popup, `document.getElementById('fill-messages').textContent`);
  check(messages.includes('Pregunta 7: está en la página 2.'), 'avisa que la 7 está en la página 2');
  const inView = await evaluate(
    popup,
    `document.getElementById('fill-result').getBoundingClientRect().top >= 0 &&
      document.getElementById('fill-messages').getBoundingClientRect().bottom <= innerHeight && scrollY > 0`,
  );
  check(inView, 'el popup se desplaza solo hasta el resultado y sus avisos');
  const state = await evaluate(
    page,
    `['q13963:10_choice0', 'q13963:10_choice2', 'q13963:2_answer2'].every((id) => document.getElementById(id).checked)`,
  );
  check(state, 'los controles quedaron marcados en la página');

  await bidi('storage.deleteCookies', {});
  await evaluate(popup, `document.getElementById('export-btn').click()`);
  await waitFor(popup, `/Listo: 5|No se pudo/.test(document.getElementById('export-result').textContent)`, 30_000);
  const warnings = await evaluate(popup, `document.getElementById('export-warnings').textContent`);
  check(warnings.includes('No se pudo leer la página 2.'), 'sin sesión, la página 2 cuenta como no disponible');

  check(moodle.log.posts.length === 0, 'la extensión nunca hizo POST (nunca envió el intento)');
  console.log('SMOKE FIREFOX OK');
} finally {
  await close();
  await moodle.close();
}
