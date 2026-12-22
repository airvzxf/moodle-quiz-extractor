// Pantalla, ratón y teclado del contenedor tools/browser-box: capturas con
// ImageMagick, clics y teclas con xdotool, y lectura por accesibilidad (AT-SPI).
import { execFile } from 'node:child_process';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sleep } from './check.mjs';

export const OUT = process.env.MQX_OUT;
if (!OUT) throw new Error('Se ejecuta con tools/browser-box/run.sh (pnpm smoke:lab:firefox o smoke:lab:chrome).');

// Siempre asíncrono: si Node se detuviera a esperar, dejaría de vaciar el
// stderr del navegador y los dos se quedarían bloqueados.
const execFileAsync = promisify(execFile);
// Con límite de tiempo: un navegador bloqueado no contesta por accesibilidad.
const run = async (command, args) => (await execFileAsync(command, args, { maxBuffer: 64 * 1024 * 1024, timeout: 30_000 })).stdout;

export const screen = async (...args) => JSON.parse(await run('atspi.py', args));
export const byId = (id) => (el) => el.id === id;

const screenshot = (file) => run('import', ['-window', 'root', join(OUT, file)]);
let shots = 0;
export const capture = (name) => screenshot(`${String(++shots).padStart(2, '0')}-${name}.png`);
export function clearCaptures() {
  for (const old of readdirSync(OUT).filter((f) => /^(\d\d-.*\.png|fallo\.(png|json))$/.test(f))) rmSync(join(OUT, old));
}
// Lo que se veía y lo que leía la accesibilidad en el momento del fallo.
export async function captureFailure() {
  await screenshot('fallo.png');
  writeFileSync(join(OUT, 'fallo.json'), JSON.stringify(await screen(), null, 1));
}

export async function clickAt(x, y) {
  await run('xdotool', ['mousemove', String(Math.round(x)), String(Math.round(y))]);
  await sleep(80);
  await run('xdotool', ['click', '1']);
}
export const clickOn = (el) => clickAt(el.x + el.width / 2, el.y + el.height / 2);
export const wheel = (x, y, direction) =>
  run('xdotool', ['mousemove', String(x), String(y), 'click', direction === 'down' ? '5' : '4']);
export const press = (...keys) => run('xdotool', ['key', '--clearmodifiers', ...keys]);
// xdotool pierde los saltos de línea al escribir seguido: van como Intro.
export async function type(text) {
  for (const [i, line] of text.split('\n').entries()) {
    if (i > 0) await press('Return');
    if (line) await run('xdotool', ['type', '--delay', '15', line]);
  }
}
