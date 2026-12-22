// Arranca Chromium con un perfil temporal y maneja UNA pestaña por el protocolo
// de depuración (CDP), sin dependencias extra. Se conecta sólo a esa pestaña a
// propósito: un popup con depurador no se cierra al perder el foco, así que
// Playwright, que se conecta a todo, cambiaría lo que se quiere probar.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from './check.mjs';

const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser'];

export async function launchChromium({ args = [] } = {}) {
  const executable = CANDIDATES.find((p) => p && existsSync(p));
  if (!executable) throw new Error('No se encontró Chromium; define CHROMIUM_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'mqx-smoke-chromium-'));
  const downloads = mkdtempSync(join(tmpdir(), 'mqx-smoke-dl-'));
  mkdirSync(join(profile, 'Default'));
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false },
  }));

  const chromium = spawn(executable, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--password-store=basic', ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  let port;
  let exited = false;
  chromium.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
    // Con el puerto 0 Chromium elige uno libre y lo anuncia aquí.
    port ??= stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1];
  });
  const exit = new Promise((resolve) => {
    chromium.on('exit', () => {
      exited = true;
      resolve();
    });
  });

  let target;
  const deadline = Date.now() + 60_000;
  while (!target && !exited && Date.now() < deadline) {
    await sleep(250);
    if (!port) continue;
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = targets.find((t) => t.type === 'page' && t.url === 'about:blank');
    } catch {
      // todavía no está listo
    }
  }
  if (!target) {
    chromium.kill();
    throw new Error(`No se pudo conectar con Chromium por CDP${exited ? ' (Chromium terminó)' : ''}.\n${stderr}`);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Chromium rechazó la conexión CDP.'));
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method) {
      for (const listener of listeners.get(msg.method) ?? []) listener(msg.params);
    } else if (pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  // Si Chromium se cierra, nadie contestará: lo pendiente falla en vez de esperar.
  const closed = () => new Error(`Chromium cerró la conexión CDP.\n${stderr}`);
  ws.onclose = () => {
    for (const { reject } of pending.values()) reject(closed());
    pending.clear();
  };
  // Con un diálogo abierto Chromium no contesta: mejor fallar que esperar siempre.
  const cdp = (method, params = {}, timeout = 60_000) =>
    new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) return reject(closed());
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chromium no contestó a ${method} en ${timeout / 1000} s.`));
      }, timeout);
      const settle = (then) => (value) => {
        clearTimeout(timer);
        then(value);
      };
      pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const on = (event, listener) => listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  const off = (event, listener) => listeners.set(event, listeners.get(event).filter((l) => l !== listener));

  await cdp('Page.enable');
  await cdp('Network.enable');
  // Moodle pregunta antes de salir si hay respuestas sin guardar. Se acepta,
  // como hace Firefox con WebDriver BiDi. Cualquier otro diálogo deja la página
  // parada y la siguiente orden falla por tiempo.
  on('Page.javascriptDialogOpening', ({ type }) => {
    if (type === 'beforeunload') cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  });

  const evaluate = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  // Recién arrancado, Moodle tarda unos 30 s en compilar los estilos del tema.
  const go = async (url, timeout = 120_000) => {
    let timer;
    let onLoad;
    const loaded = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`Tiempo agotado cargando ${url}`)), timeout);
      onLoad = resolve;
      on('Page.loadEventFired', onLoad);
    });
    // Si navigate falla, nadie llega a esperar `loaded`.
    loaded.catch(() => {});
    try {
      const { errorText } = await cdp('Page.navigate', { url });
      if (errorText) throw new Error(`No se pudo abrir ${url}: ${errorText}`);
      await loaded;
    } finally {
      clearTimeout(timer);
      off('Page.loadEventFired', onLoad);
    }
  };
  const close = async () => {
    ws.close();
    chromium.kill();
    // Si no se espera, Chromium sigue escribiendo en el perfil que se borra.
    const force = setTimeout(() => chromium.kill('SIGKILL'), 5_000);
    await exit;
    clearTimeout(force);
    for (const dir of [profile, downloads]) {
      if (dir.startsWith(tmpdir())) rmSync(dir, { recursive: true, force: true });
    }
  };
  return { downloads, on, evaluate, go, close };
}
