// Screen, mouse and keyboard of the container tools/browser-box: captures with
// ImageMagick, clicks and keys with xdotool, and reading through accessibility (AT-SPI).
import { execFile } from 'node:child_process';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sleep } from './check.mjs';

export const OUT = process.env.MQX_OUT;
if (!OUT) throw new Error('Run it with tools/browser-box/run.sh (pnpm smoke:lab:firefox or smoke:lab:chrome).');

// Always asynchronous: if Node stopped to wait, it would no longer drain the
// stderr of the browser, and both would be blocked.
const execFileAsync = promisify(execFile);
// With a time limit: a blocked browser does not answer through accessibility.
const run = async (command, args) => (await execFileAsync(command, args, { maxBuffer: 64 * 1024 * 1024, timeout: 30_000 })).stdout;

export const screen = async (...args) => JSON.parse(await run('atspi.py', args));
export const byId = (id) => (el) => el.id === id;

const screenshot = (file) => run('import', ['-window', 'root', join(OUT, file)]);
let shots = 0;
export const capture = (name) => screenshot(`${String(++shots).padStart(2, '0')}-${name}.png`);
export function clearCaptures() {
  for (const old of readdirSync(OUT).filter((f) => /^(\d\d-.*\.png|failure\.(png|json))$/.test(f))) rmSync(join(OUT, old));
}
// What was visible and what accessibility read at the moment of the failure.
export async function captureFailure() {
  await screenshot('failure.png');
  writeFileSync(join(OUT, 'failure.json'), JSON.stringify(await screen(), null, 1));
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
// xdotool loses the line breaks when it types without pause, so they are sent as
// the Return key.
export async function type(text) {
  for (const [i, line] of text.split('\n').entries()) {
    if (i > 0) await press('Return');
    if (line) await run('xdotool', ['type', '--delay', '15', line]);
  }
}
