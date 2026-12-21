// Arranca Firefox con un perfil temporal y lo maneja por WebDriver BiDi, sin
// dependencias extra. Lo usan firefox.mjs y lab-firefox.mjs.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [process.env.FIREFOX_PATH, '/usr/bin/firefox', '/usr/lib/firefox/firefox'];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function check(condition, message) {
  if (!condition) throw new Error(`FALLO: ${message}`);
  console.log(`ok - ${message}`);
}

// `args` y `env` se añaden a los de siempre; `prefs` son líneas de user.js
// además de las comunes. Devuelve la carpeta de descargas y el cliente.
export async function launchFirefox({ args = [], env = {}, prefs = {} } = {}) {
  const executable = CANDIDATES.find((p) => p && existsSync(p));
  if (!executable) throw new Error('No se encontró Firefox; define FIREFOX_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'mqx-smoke-firefox-'));
  const downloads = mkdtempSync(join(tmpdir(), 'mqx-smoke-dl-'));
  const allPrefs = {
    'browser.download.dir': downloads,
    'browser.download.folderList': 2,
    'browser.download.useDownloadDir': true,
    'browser.download.always_ask_before_handling_new_types': false,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    ...prefs,
  };
  writeFileSync(
    join(profile, 'user.js'),
    Object.entries(allPrefs)
      .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
      .join(''),
  );

  const port = 9300 + Math.floor(Math.random() * 500);
  const firefox = spawn(executable, ['--no-remote', '--profile', profile, `--remote-debugging-port=${port}`, ...args], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  // En un runner frío Firefox puede tardar más de 20 s en abrir BiDi; se
  // espera hasta 60 s y, si falla, se muestra el final de su stderr.
  let stderr = '';
  let exited = false;
  firefox.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  firefox.on('exit', () => {
    exited = true;
  });

  let ws;
  const deadline = Date.now() + 60_000;
  while (!ws && !exited && Date.now() < deadline) {
    await sleep(250);
    try {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
      await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = reject;
      });
      ws = socket;
    } catch {
      ws = undefined;
    }
  }
  if (!ws) {
    firefox.kill();
    throw new Error(`No se pudo conectar con Firefox por WebDriver BiDi${exited ? ' (Firefox terminó)' : ''}.\n${stderr}`);
  }

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'event') {
      const listener = listeners.get(msg.method);
      if (typeof listener === 'function') listener(msg.params);
    } else if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.type === 'error') reject(new Error(`${msg.error}: ${msg.message}`));
      else resolve(msg.result);
    }
  };
  // Si Firefox se cierra, nadie contestará: lo pendiente falla en vez de esperar.
  const closed = () => new Error(`Firefox cerró la conexión BiDi.\n${stderr}`);
  ws.onclose = () => {
    for (const { reject } of pending.values()) reject(closed());
    pending.clear();
  };
  const bidi = (method, params) =>
    new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) return reject(closed());
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const on = async (event, listener) => {
    listeners.set(event, listener);
    await bidi('session.subscribe', { events: [event] });
  };
  const evaluate = async (context, expression) => {
    const r = await bidi('script.evaluate', { expression, target: { context }, awaitPromise: true });
    if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (context, expression, timeout = 20_000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await evaluate(context, expression)) return;
      await sleep(200);
    }
    throw new Error(`Tiempo agotado esperando: ${expression}`);
  };
  const close = async () => {
    try {
      await bidi('session.end', {});
    } catch {
      // Firefox puede cerrar la conexión antes de responder.
    }
    ws.close();
    firefox.kill();
    await sleep(500);
    for (const dir of [profile, downloads]) {
      if (dir.startsWith(tmpdir())) rmSync(dir, { recursive: true, force: true });
    }
  };
  await bidi('session.new', { capabilities: {} });
  return { downloads, bidi, on, evaluate, waitFor, close };
}
