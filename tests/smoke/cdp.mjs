// Starts Chromium with a temporary profile and drives ONE tab with the debugging
// protocol (CDP), without extra dependencies. It connects only to that tab on
// purpose: a popup with a debugger does not close when it loses the focus, so
// Playwright, which connects to everything, would change what is being tested.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from './check.mjs';

const CANDIDATES = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser'];

// `language` is the one of the browser: en or es. `args` are added to the usual ones.
export async function launchChromium({ language = 'en', args = [] } = {}) {
  const executable = CANDIDATES.find((p) => p && existsSync(p));
  if (!executable) throw new Error('Chromium was not found; set CHROMIUM_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'mqx-smoke-chromium-'));
  const downloads = mkdtempSync(join(tmpdir(), 'mqx-smoke-dl-'));
  mkdirSync(join(profile, 'Default'));
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false },
  }));

  const chromium = spawn(executable, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--password-store=basic', ...args, 'about:blank',
  ], {
    // The extension follows the language of the browser, which on Linux is this one.
    // This way the test chooses it, and not the computer.
    env: { ...process.env, LANGUAGE: language },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  let port;
  let exited = false;
  chromium.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
    // With port 0 Chromium picks a free one and announces it here.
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
      // not ready yet
    }
  }
  if (!target) {
    chromium.kill();
    throw new Error(`Could not connect to Chromium with CDP${exited ? ' (Chromium exited)' : ''}.\n${stderr}`);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('Chromium refused the CDP connection.'));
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
  // If Chromium closes, nobody will answer: what is pending fails instead of waiting.
  const closed = () => new Error(`Chromium closed the CDP connection.\n${stderr}`);
  ws.onclose = () => {
    for (const { reject } of pending.values()) reject(closed());
    pending.clear();
  };
  // With a dialog open Chromium does not answer: better to fail than to wait forever.
  const cdp = (method, params = {}, timeout = 60_000) =>
    new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) return reject(closed());
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chromium did not answer ${method} in ${timeout / 1000} s.`));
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
  // Moodle asks before leaving if there are unsaved answers. It is accepted, as
  // Firefox does with WebDriver BiDi. Any other dialog leaves the page stopped,
  // and the next command fails by timeout.
  on('Page.javascriptDialogOpening', ({ type }) => {
    if (type === 'beforeunload') cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  });

  const evaluate = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  // Just after starting, Moodle takes about 30 s to compile the styles of the theme.
  const go = async (url, timeout = 120_000) => {
    let timer;
    let onLoad;
    const loaded = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out loading ${url}`)), timeout);
      onLoad = resolve;
      on('Page.loadEventFired', onLoad);
    });
    // If navigate fails, nobody gets to wait for `loaded`.
    loaded.catch(() => {});
    try {
      const { errorText } = await cdp('Page.navigate', { url });
      if (errorText) throw new Error(`Could not open ${url}: ${errorText}`);
      await loaded;
    } finally {
      clearTimeout(timer);
      off('Page.loadEventFired', onLoad);
    }
  };
  const close = async () => {
    ws.close();
    chromium.kill();
    // Without waiting, Chromium keeps writing to the profile that is being deleted.
    const force = setTimeout(() => chromium.kill('SIGKILL'), 5_000);
    await exit;
    clearTimeout(force);
    for (const dir of [profile, downloads]) {
      if (dir.startsWith(tmpdir())) rmSync(dir, { recursive: true, force: true });
    }
  };
  return { downloads, on, evaluate, go, close };
}
