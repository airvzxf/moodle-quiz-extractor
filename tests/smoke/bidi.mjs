// Starts Firefox with a temporary profile and drives it with WebDriver BiDi, without
// extra dependencies. firefox.mjs and lab-clicks.mjs use it.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sleep } from './check.mjs';

const CANDIDATES = [process.env.FIREFOX_PATH, '/usr/bin/firefox', '/usr/lib/firefox/firefox'];

// `language` is the one of the browser: en or es. `args` and `env` are added to the
// usual ones; `prefs` are lines of user.js on top of the common ones. Returns the
// downloads folder and the client.
export async function launchFirefox({ language = 'en', args = [], env = {}, prefs = {} } = {}) {
  const executable = CANDIDATES.find((p) => p && existsSync(p));
  if (!executable) throw new Error('Firefox was not found; set FIREFOX_PATH.');
  const profile = mkdtempSync(join(tmpdir(), 'mqx-smoke-firefox-'));
  const downloads = mkdtempSync(join(tmpdir(), 'mqx-smoke-dl-'));
  const allPrefs = {
    'browser.download.dir': downloads,
    'browser.download.folderList': 2,
    'browser.download.useDownloadDir': true,
    'browser.download.always_ask_before_handling_new_types': false,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    // The extension follows the language of the browser. This way the test chooses it,
    // and not the system or the build. Spanish needs a build that has it, like the
    // es-MX one of tools/browser-box/Containerfile: an en-US one stays in English.
    'intl.locale.requested': language === 'es' ? 'es-MX' : 'en-US',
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
  // On a cold runner Firefox can take more than 20 s to open BiDi; this waits
  // up to 60 s and, if it fails, shows the end of its stderr.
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
    throw new Error(`Could not connect to Firefox with WebDriver BiDi${exited ? ' (Firefox exited)' : ''}.\n${stderr}`);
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
  // If Firefox closes, nobody will answer: what is pending fails instead of waiting.
  const closed = () => new Error(`Firefox closed the BiDi connection.\n${stderr}`);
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
    throw new Error(`Timed out waiting for: ${expression}`);
  };
  const close = async () => {
    try {
      await bidi('session.end', {});
    } catch {
      // Firefox may close the connection before it replies.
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
