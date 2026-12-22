// Prueba en Firefox contra el laboratorio Moodle 5.3 (issue #4, M1–M8) con la
// extensión NORMAL, sin WXT_SMOKE: el popup se abre con un clic real en su
// icono, así que se prueba activeTab de verdad. Corre en una pantalla virtual
// (tools/firefox-box): el ratón y el teclado son de xdotool y el popup se lee
// por accesibilidad. WebDriver BiDi sólo se usa para la página de Moodle.
// No corre en CI: necesita `tools/moodle-lab/lab.sh up`.
// Uso: pnpm smoke:lab:firefox   (capturas en .output-smoke/firefox-box/)
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';
import { STUDENT } from '../../tools/moodle-lab/login.mjs';
import { check, launchFirefox, sleep } from './bidi.mjs';

const OUT = process.env.MQX_OUT;
if (!OUT) throw new Error('Se ejecuta con tools/firefox-box/run.sh (pnpm smoke:lab:firefox).');
const seed = JSON.parse(readFileSync(join(process.env.MQX_LAB_DIR, 'seed.json'), 'utf8'));
const origin = new URL(seed.wwwroot).origin;
const attemptUrl = (key) => `${origin}/mod/quiz/attempt.php?attempt=${seed.quizzes[key].attempt}&cmid=${seed.quizzes[key].cmid}`;
const EXTENSION_DIR = join(process.cwd(), '.output', 'firefox-mv3');
const EXTENSION_NAME = 'Quiz Extractor';

for (const old of readdirSync(OUT).filter((f) => /^(\d\d-.*\.png|fallo\.(png|json))$/.test(f))) rmSync(join(OUT, old));

// --- Pantalla, ratón y teclado ----------------------------------------------

// Siempre asíncrono: si Node se detuviera a esperar, dejaría de vaciar el
// stderr de Firefox y los dos se quedarían bloqueados.
const execFileAsync = promisify(execFile);
const run = async (command, args) => (await execFileAsync(command, args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
const screen = async () => JSON.parse(await run('atspi.py', []));
const screenshot = (file) => run('import', ['-window', 'root', join(OUT, file)]);
let shots = 0;
const capture = (name) => screenshot(`${String(++shots).padStart(2, '0')}-${name}.png`);

// Repite `probe` hasta que devuelva algo.
async function until(description, probe, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = await probe();
    if (found) return found;
    await sleep(150);
  }
  throw new Error(`Tiempo agotado esperando: ${description}`);
}

async function clickAt(x, y) {
  await run('xdotool', ['mousemove', String(Math.round(x)), String(Math.round(y))]);
  await sleep(80);
  await run('xdotool', ['click', '1']);
}
const clickOn = (el) => clickAt(el.x + el.width / 2, el.y + el.height / 2);
const press = (...keys) => run('xdotool', ['key', '--clearmodifiers', ...keys]);
// xdotool pierde los saltos de línea al escribir seguido: van como Intro.
async function type(text) {
  for (const [i, line] of text.split('\n').entries()) {
    if (i > 0) await press('Return');
    if (line) await run('xdotool', ['type', '--delay', '15', line]);
  }
}

// --- Popup, leído por accesibilidad -----------------------------------------

const popup = async () => (await screen()).filter((el) => el.url.startsWith('moz-extension://'));
const byId = (id) => (el) => el.id === id;
const textOf = async (id) => (await popup()).find(byId(id))?.text ?? '';
const listOf = async (id) => (await popup()).filter((el) => el.within === id && el.role === 'list item').map((el) => el.text);

async function openPopup() {
  await clickOn(await until('botón Extensiones', async () => (await screen()).find(byId('unified-extensions-button'))));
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
    await run('xdotool', ['mousemove', String(view.x + 8), String(view.y + 60), 'click', below ? '5' : '4']);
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
    return names.some((f) => f.endsWith('.part')) ? '' : names.find((f) => f.endsWith('.zip'));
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

// --- Página de Moodle, por WebDriver BiDi -----------------------------------

const { downloads, bidi, on, evaluate, waitFor, close } = await launchFirefox({
  prefs: { 'signon.rememberSignons': false, 'browser.aboutwelcome.enabled': false },
});
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
// Cualquier envío del intento pasa por estas páginas de Moodle.
const submissions = [];

try {
  const manifest = JSON.parse(readFileSync(join(EXTENSION_DIR, 'manifest.json'), 'utf8'));
  check(!manifest.host_permissions && manifest.permissions.includes('activeTab'), 'la extensión es la normal: sólo activeTab, sin permisos de sitio');
  await bidi('webExtension.install', { extensionData: { type: 'path', path: EXTENSION_DIR } });
  await on('network.beforeRequestSent', ({ request }) => {
    if (/\/mod\/quiz\/(processattempt|summary)\.php/.test(request.url)) submissions.push(`${request.method} ${request.url}`);
  });

  const { contexts } = await bidi('browsingContext.getTree', {});
  const page = contexts[0].context;
  const go = (url) => bidi('browsingContext.navigate', { context: page, url, wait: 'complete' });
  const checked = async () => JSON.parse(await evaluate(page, `JSON.stringify(
    [...document.querySelectorAll('#responseform .answer input:checked')].map((i) =>
      i.closest('.que').querySelector('.qno').textContent + ':' + (i.closest('[class^="r"]').querySelector('.answernumber')?.textContent.trim() ?? i.value)))`));
  const clickInPage = async (selector) => {
    const at = JSON.parse(await evaluate(page, `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return JSON.stringify({ x: mozInnerScreenX + r.x + r.width / 2, y: mozInnerScreenY + r.y + r.height / 2 });
    })()`));
    await clickAt(at.x, at.y);
  };

  await go(`${origin}/login/index.php`);
  const landed = await evaluate(page, `fetch('/login/index.php', { method: 'POST', body: new URLSearchParams({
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

  const before = await evaluate(page, 'location.href');
  filled = await fill('apply-btn');
  await capture('m5-aplicar');
  check(filled.visible, 'M5: el resultado de Aplicar y sus avisos quedan a la vista');
  check(filled.result === 'Aplicadas en esta página: 1, 2.', `M5: Aplicar marca las de esta página (${filled.result})`);
  check(filled.messages.includes('Pregunta 3: está en la página 2.') && filled.messages.includes('Pregunta 5: está en la página 3.'), 'M5: avisa de las que están en otras páginas');
  check(JSON.stringify(await checked()) === JSON.stringify(['1:a.', '2:a.', '2:c.']), `M5: quedaron marcadas 1a, 2a y 2c (${(await checked()).join(', ')})`);
  check((await evaluate(page, 'location.href')) === before && submissions.length === 0, `M5: la URL no cambia y nada se envía (${submissions.join(', ')})`);

  await clickInPopup('detailed');
  out = await exportZip();
  await capture('m3-detallado');
  check((out.md.match(/^- \[x\] /gm) ?? []).length === 3, 'M3: el modo detallado marca con [x] las 3 opciones elegidas');
  check(submissions.length === 0, 'M2–M5: la extensión nunca envió el intento');

  // M6: se pasa de página como una persona, con el botón de Moodle. Ese envío
  // es de Moodle, no de la extensión, y además guarda lo que ella marcó.
  await closePopup();
  await clickInPage('#responseform input[name="next"]');
  await until('página 2', async () => {
    try {
      return await evaluate(page, `new URLSearchParams(location.search).get('page') === '1' && document.readyState === 'complete'`);
    } catch {
      return false; // la página está cambiando
    }
  });
  submissions.length = 0;
  const saved = await evaluate(page, `fetch(${JSON.stringify(attemptUrl('libre'))}).then((r) => r.text()).then((html) =>
    new DOMParser().parseFromString(html, 'text/html').querySelectorAll('#responseform .answer input:checked').length)`);
  check(saved === 3, `M6: Moodle guardó las 3 opciones que marcó la extensión (${saved})`);
  const second = await openPopup();
  check(second.includes('Página 2 de 3'), `M6: en la página 2 el popup la reconoce (${second})`);
  check((await textOf('answers')) === answers, 'M6: la lista sigue ahí al cambiar de página');
  filled = await fill('apply-btn');
  await capture('m6-pagina-2');
  check(filled.result === 'Aplicadas en esta página: 3.', `M6: Aplicar marca la de esta página (${filled.result})`);
  check(await evaluate(page, `document.querySelector('input[id$="3_answerfalse"]').checked`), 'M6: quedó marcado «Falso» en la 3');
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
  const served = JSON.parse(await evaluate(page, `Promise.all([...document.querySelectorAll('.que .formulation img')].map(async (img) => {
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

  // M8: páginas que no son un intento.
  await go(`${origin}/my/`);
  const notAttempt = await openPopup();
  await capture('m8-no-es-intento');
  check(notAttempt.startsWith('Esta pestaña no es un intento'), `M8: en otra página de Moodle lo explica (${notAttempt})`);
  // En about:support Firefox acepta la inyección sin hacerla; en about:newtab
  // la rechaza. El popup debe decir lo mismo en las dos.
  for (const url of ['about:support', 'about:newtab']) {
    await closePopup();
    await press('ctrl+l');
    await type(url);
    await press('Return');
    await until(url, async () => (await screen()).some((el) => el.role === 'document web' && el.url === url));
    const restricted = await openPopup();
    await capture(`m8-${url.replace(':', '-')}`);
    check(restricted.startsWith('Abre un intento'), `M8: en ${url} lo explica (${restricted})`);
  }

  check(submissions.length === 0, `la extensión nunca envió un intento (${submissions.join(', ')})`);
  console.log('SMOKE LAB FIREFOX OK');
} catch (error) {
  // Lo que se veía y lo que leía la accesibilidad en el momento del fallo.
  // Si tampoco se puede capturar, importa más el error original.
  try {
    await screenshot('fallo.png');
    writeFileSync(join(OUT, 'fallo.json'), JSON.stringify(await screen(), null, 1));
  } catch (captureError) {
    console.error(`No se pudo guardar la captura del fallo: ${captureError.message}`);
  }
  throw error;
} finally {
  await close();
}
