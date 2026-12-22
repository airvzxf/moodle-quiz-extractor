// Prueba contra el laboratorio Moodle 5.3 (issue #4, M1–M8) con la extensión
// NORMAL, sin WXT_SMOKE: el popup se abre con un clic real en su icono, así que
// se prueba activeTab de verdad. Corre en una pantalla virtual
// (tools/browser-box): el ratón y el teclado son de xdotool y el popup se lee
// por accesibilidad. El protocolo de depuración del navegador sólo se usa para
// la página de Moodle.
// No corre en CI: necesita `tools/moodle-lab/lab.sh up`.
// Uso: pnpm smoke:lab:firefox | pnpm smoke:lab:chrome
//      (capturas en .output-smoke/<navegador>-box/)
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
const EXTENSION_NAME = 'Quiz Extractor';

// --- Lo que cambia de un navegador a otro -----------------------------------
// `open` arranca el navegador con la extensión y devuelve la carpeta de
// descargas y cómo manejar la página: go, evaluate, onRequest y close.

const BROWSERS = {
  firefox: {
    extensionDir: join(process.cwd(), '.output', 'firefox-mv3'),
    extensionsButton: byId('unified-extensions-button'),
    // En about:support Firefox acepta la inyección sin hacerla; en
    // about:newtab la rechaza. El popup debe decir lo mismo en las dos.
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
    // La interfaz de Chromium no tiene id propios: se busca por su clase.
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
if (!browser) throw new Error(`Falta el navegador: ${Object.keys(BROWSERS).join(' o ')}.`);

// --- Popup, leído por accesibilidad -----------------------------------------

const popup = async () => (await screen()).filter((el) => /^(moz|chrome)-extension:\/\//.test(el.url));
const textOf = async (id) => (await popup()).find(byId(id))?.text ?? '';
const listOf = async (id) => (await popup()).filter((el) => el.within === id && el.role === 'list item').map((el) => el.text);

async function openPopup() {
  await clickOn(await until('botón Extensiones', async () => (await screen()).find(browser.extensionsButton)));
  const entry = await until('la extensión en el panel', async () =>
    (await screen()).find((el) => /button/.test(el.role) && el.name.includes(EXTENSION_NAME)));
  await clickOn(entry);
  return until('estado del popup', async () => {
    const status = await textOf('status');
    return status && !status.startsWith('Leyendo') ? status : '';
  });
}
async function closePopup() {
  await press('Escape');
  await until('popup cerrado', async () => (await popup()).length === 0);
}
// Desplaza el popup con la rueda, como una persona, hasta que se vea entero.
function reveal(id) {
  return until(`#${id} a la vista en el popup`, async () => {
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

async function exportZip() {
  for (const old of readdirSync(downloads)) rmSync(join(downloads, old));
  await clickInPopup('export-btn');
  const result = await until('resultado de la exportación', async () => {
    const text = await textOf('export-result');
    return /Listo|No se pudo|caducó/.test(text) ? text : '';
  }, 40_000);
  const zip = await until('ZIP descargado', () => {
    const names = readdirSync(downloads);
    return names.some((f) => /\.(part|crdownload)$/.test(f)) ? '' : names.find((f) => f.endsWith('.zip'));
  });
  const files = unzipSync(new Uint8Array(readFileSync(join(downloads, zip))));
  const read = (suffix) => strFromU8(Object.entries(files).find(([n]) => n.endsWith(suffix))[1]);
  return { result, warnings: await listOf('export-warnings'), path: join(downloads, zip), files, md: read('/quiz.md'), json: JSON.parse(read('/quiz.json')) };
}
async function fill(button) {
  await clickInPopup(button);
  // Tras pulsar, el texto cambia; se espera a que sea el de esta acción.
  const expected = button === 'apply-btn' ? /Aplicadas|No se aplicó/ : /Se pueden aplicar|Ninguna respuesta/;
  const result = await until('resultado del autollenado', async () => {
    const text = await textOf('fill-result');
    return expected.test(text) ? text : '';
  });
  // Sin tocar la rueda: el popup debe llevar el resultado a la vista él solo.
  const visible = await until('resultado y avisos a la vista', async () => {
    const shown = (await popup()).filter((el) => el.id === 'fill-result' || (el.within === 'fill-messages' && el.role === 'list item'));
    return shown.length > 0 && shown.every((el) => el.showing);
  }, 3_000).catch(() => false);
  return { result, messages: (await listOf('fill-messages')).join('\n'), visible };
}

// --- Recorrido ----------------------------------------------------------------

clearCaptures();
const manifest = JSON.parse(readFileSync(join(browser.extensionDir, 'manifest.json'), 'utf8'));
check(!manifest.host_permissions && manifest.permissions.includes('activeTab'), 'la extensión es la normal: sólo activeTab, sin permisos de sitio');

const { downloads, go, evaluate, onRequest, close } = await browser.open(browser.extensionDir);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Cualquier envío del intento pasa por estas páginas de Moodle. En Chromium sólo
// se ven las peticiones de la pestaña, no las del popup: por eso al final se
// comprueba también en Moodle que los intentos siguen abiertos.
const submissions = [];

try {
  await onRequest(({ method, url }) => {
    if (/\/mod\/quiz\/(processattempt|summary)\.php/.test(url)) submissions.push(`${method} ${url}`);
  });
  const checked = async () => JSON.parse(await evaluate(`JSON.stringify(
    [...document.querySelectorAll('#responseform .answer input:checked')].map((i) =>
      i.closest('.que').querySelector('.qno').textContent + ':' + (i.closest('[class^="r"]').querySelector('.answernumber')?.textContent.trim() ?? i.value)))`));
  // Se busca en pantalla como el popup: por accesibilidad y con su id.
  const clickInPage = async (id) => {
    await evaluate(`document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await sleep(300);
    await clickOn(await until(`#${id} en la página`, async () => (await screen('--pages')).find((el) => el.id === id && el.showing)));
  };

  await go(`${origin}/login/index.php`);
  const landed = await evaluate(`fetch('/login/index.php', { method: 'POST', body: new URLSearchParams({
    logintoken: document.querySelector('[name=logintoken]').value, username: ${JSON.stringify(STUDENT.username)}, password: ${JSON.stringify(STUDENT.password)} }) }).then((r) => r.url)`);
  if (new URL(landed).pathname.startsWith('/login/')) throw new Error(`No se pudo iniciar sesión como ${STUDENT.username}`);

  // M1–M5: cuestionario de 3 páginas con navegación libre.
  await go(attemptUrl('libre'));
  check((await checked()).length === 0, 'el intento empieza sin respuestas');
  const status = await openPopup();
  await capture('m1-popup');
  check(status.includes('Página 1 de 3 · 2 de 6 preguntas aquí'), `M1: el clic en el icono abre el popup y reconoce el intento (${status})`);

  let out = await exportZip();
  await capture('m2-exportado');
  check(out.result.startsWith('Listo: 6 preguntas'), `M2: exporta las 6 preguntas de las 3 páginas (${out.result})`);
  check(JSON.stringify(out.json.pages) === '[0,1,2]' && (out.md.match(/^### \d+\. /gm) ?? []).length === 6, 'M2: quiz.json y quiz.md traen las 3 páginas');
  check(out.warnings.length === 0 && !out.md.includes('- [x]'), `M2: sin avisos ni opciones marcadas (${out.warnings.join(' | ')})`);

  const answers = '1. a\n2. a, c\n3. Falso\n5. a, c';
  await clickInPopup('answers');
  await type(answers);
  let filled = await fill('preview-btn');
  await capture('m4-revisar');
  check(filled.visible, 'M4: el resultado de Revisar y sus avisos quedan a la vista');
  check(filled.result === 'Se pueden aplicar en esta página: 1, 2.', `M4: Revisar dice qué se puede aplicar (${filled.result})`);
  check((await checked()).length === 0, 'M4: Revisar no cambia la página');

  const before = await evaluate('location.href');
  filled = await fill('apply-btn');
  await capture('m5-aplicar');
  check(filled.visible, 'M5: el resultado de Aplicar y sus avisos quedan a la vista');
  check(filled.result === 'Aplicadas en esta página: 1, 2.', `M5: Aplicar marca las de esta página (${filled.result})`);
  check(filled.messages.includes('Pregunta 3: está en la página 2.') && filled.messages.includes('Pregunta 5: está en la página 3.'), 'M5: avisa de las que están en otras páginas');
  check(JSON.stringify(await checked()) === JSON.stringify(['1:a.', '2:a.', '2:c.']), `M5: quedaron marcadas 1a, 2a y 2c (${(await checked()).join(', ')})`);
  check((await evaluate('location.href')) === before && submissions.length === 0, `M5: la URL no cambia y nada se envía (${submissions.join(', ')})`);

  await clickInPopup('detailed');
  out = await exportZip();
  await capture('m3-detallado');
  check((out.md.match(/^- \[x\] /gm) ?? []).length === 3, 'M3: el modo detallado marca con [x] las 3 opciones elegidas');
  check(submissions.length === 0, 'M2–M5: la extensión nunca envió el intento');

  // M6: se pasa de página como una persona, con el botón de Moodle. Ese envío
  // es de Moodle, no de la extensión, y además guarda lo que ella marcó.
  await closePopup();
  await clickInPage('mod_quiz-next-nav');
  await until('página 2', async () => {
    try {
      return await evaluate(`new URLSearchParams(location.search).get('page') === '1' && document.readyState === 'complete'`);
    } catch {
      return false; // la página está cambiando
    }
  });
  check(submissions.length > 0, 'M6: el envío de Moodle al pasar de página se detecta (la escucha funciona)');
  submissions.length = 0;
  const saved = await evaluate(`fetch(${JSON.stringify(attemptUrl('libre'))}).then((r) => r.text()).then((html) =>
    new DOMParser().parseFromString(html, 'text/html').querySelectorAll('#responseform .answer input:checked').length)`);
  check(saved === 3, `M6: Moodle guardó las 3 opciones que marcó la extensión (${saved})`);
  const second = await openPopup();
  check(second.includes('Página 2 de 3'), `M6: en la página 2 el popup la reconoce (${second})`);
  check((await textOf('answers')) === answers, 'M6: la lista sigue ahí al cambiar de página');
  filled = await fill('apply-btn');
  await capture('m6-pagina-2');
  check(filled.result === 'Aplicadas en esta página: 3.', `M6: Aplicar marca la de esta página (${filled.result})`);
  check(await evaluate(`document.querySelector('input[id$="3_answerfalse"]').checked`), 'M6: quedó marcado «Falso» en la 3');
  check(submissions.length === 0, 'M6: la extensión nunca envió el intento');
  await closePopup();

  // Imágenes en el enunciado y en las opciones, servidas sólo con sesión.
  await go(attemptUrl('imagenes'));
  await openPopup();
  out = await exportZip();
  await capture('imagenes');
  // De este ZIP sale una de las capturas de las tiendas (tools/store-images.mjs).
  copyFileSync(out.path, join(OUT, 'imagenes.zip'));
  const inZip = Object.entries(out.files).filter(([n]) => n.endsWith('.png')).map(([, bytes]) => sha256(bytes)).sort();
  const served = JSON.parse(await evaluate(`Promise.all([...document.querySelectorAll('.que .formulation img')].map(async (img) => {
    const digest = await crypto.subtle.digest('SHA-256', await (await fetch(img.src)).arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  })).then((h) => JSON.stringify(h.sort()))`));
  check(inZip.length === 3 && JSON.stringify(inZip) === JSON.stringify(served), `imágenes: el ZIP trae las 3, con bytes idénticos a los de Moodle (${inZip.length} y ${served.length})`);
  check(out.warnings.length === 0, `imágenes: sin avisos (${out.warnings.join(' | ')})`);
  await closePopup();

  // Navegación secuencial: sólo se puede exportar la página actual.
  await go(attemptUrl('secuencial'));
  const sequential = await openPopup();
  check(sequential.includes('Página 1 de 2') && sequential.includes('secuencial'), `secuencial: el popup lo indica (${sequential})`);
  await closePopup();

  // Moodle lleva a la revisión, y no al intento, si éste ya se terminó.
  const open = JSON.parse(await evaluate(`Promise.all(${JSON.stringify(['libre', 'imagenes', 'secuencial'].map(attemptUrl))}.map(async (url) => {
    const reply = await fetch(url);
    return new URL(reply.url).pathname.endsWith('/attempt.php') && (await reply.text()).includes('id="responseform"');
  })).then((r) => JSON.stringify(r))`));
  check(open.length === 3 && open.every(Boolean), `Moodle mantiene abiertos los 3 intentos (${open.join(', ')})`);

  // M8: páginas que no son un intento.
  await go(`${origin}/my/`);
  const notAttempt = await openPopup();
  await capture('m8-no-es-intento');
  check(notAttempt.startsWith('Esta pestaña no es un intento'), `M8: en otra página de Moodle lo explica (${notAttempt})`);
  for (const url of browser.restricted) {
    await closePopup();
    await press('ctrl+l');
    await type(url);
    await press('Return');
    await until(url, async () => (await screen()).some((el) => el.role === 'document web' && el.url === url));
    const restricted = await openPopup();
    await capture(`m8-${url.replace(/\W+/g, '-').replace(/-$/, '')}`);
    check(restricted.startsWith('Abre un intento'), `M8: en ${url} lo explica (${restricted})`);
  }

  check(submissions.length === 0, `la extensión nunca envió un intento (${submissions.join(', ')})`);
  console.log(`SMOKE LAB ${browserName.toUpperCase()} OK`);
} catch (error) {
  // Si tampoco se puede capturar, importa más el error original.
  try {
    await captureFailure();
  } catch (captureError) {
    console.error(`No se pudo guardar la captura del fallo: ${captureError.message}`);
  }
  throw error;
} finally {
  await close();
}
