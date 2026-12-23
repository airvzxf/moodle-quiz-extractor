// The real popup (index.html and main.ts) with a fake browser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messagesFor } from '@/i18n/locale';
import { toBase64 } from '@/shared/base64';

type Delta = { id: number; state?: { current?: string } };

// In the jsdom environment import.meta.url is not file://: it is resolved from the root.
const HTML = readFileSync(join(process.cwd(), 'src', 'entrypoints', 'popup', 'index.html'), 'utf8');
const BODY = new DOMParser().parseFromString(HTML, 'text/html').body.innerHTML;

const STATUS = {
  kind: 'attempt',
  title: 'Unidad 1',
  currentPage: 0,
  pages: [0],
  mode: 'free',
  onPage: [1, 2],
  total: 2,
};
const EXPORT = {
  ok: true,
  fileName: 'course.zip',
  zipBase64: toBase64(new Uint8Array([0x50, 0x4b, 3, 4])),
  questions: 2,
  warnings: [{ code: 'unsupported-question', detail: '2' }],
};
const WARNING = 'Question 2 has an unsupported type; it was exported without options.';
/** Reply of the check: one line with a wrong format, one answer that does not exist and one that does. */
const FILL = {
  ok: true,
  parseErrors: [{ line: 2, text: '2. 0', reason: 'format', number: 2, options: [{ letter: 'a', text: 'Verdadero' }] }],
  plan: { steps: [{ number: 1, kind: 'single_choice', check: ['x'], uncheck: [] }], issues: [{ number: 9, reason: 'not-in-quiz' }] },
  report: null,
};

const listeners = new Set<(delta: Delta) => void>();
const getPlatformInfo = vi.fn();
const revokeObjectURL = vi.fn();
const downloads = {
  download: vi.fn(async () => 7),
  search: vi.fn(async () => [{ state: 'in_progress' }]),
  onChanged: {
    addListener: (listener: (delta: Delta) => void) => void listeners.add(listener),
    removeListener: (listener: (delta: Delta) => void) => void listeners.delete(listener),
  },
};

/** What storage.local keeps: it outlives the popup. */
let disk: Record<string, unknown>;
const local = {
  get: vi.fn<(key: string) => Promise<Record<string, unknown>>>(),
  set: vi.fn<(items: Record<string, unknown>) => Promise<void>>(),
  remove: vi.fn<(key: string) => Promise<void>>(),
};
const getUILanguage = vi.fn<() => string | undefined>();
const sendMessage = vi.fn<(tabId: number, request: { type: string; locale?: string }) => Promise<unknown>>();
const executeScript = vi.fn<() => Promise<unknown[]>>();

const byId = (id: string) => document.getElementById(id)!;
const exportBtn = () => byId('export-btn') as HTMLButtonElement;
const result = () => byId('export-result').textContent;
const warnings = () => [...byId('export-warnings').children].map((li) => li.textContent);
/** Lets everything that does not depend on the clock go through. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  listeners.clear();
  disk = {};
  local.get.mockImplementation(async (key) => (key in disk ? { [key]: disk[key] } : {}));
  local.set.mockImplementation(async (items) => void Object.assign(disk, items));
  local.remove.mockImplementation(async (key) => void delete disk[key]);
  getUILanguage.mockReturnValue('en-US');
  executeScript.mockResolvedValue([]);
  replyWith(STATUS);
  loadPage();
  Object.assign(URL, { createObjectURL: () => 'blob:test/1', revokeObjectURL });
  // jsdom does not have it: it draws nothing.
  Object.assign(Element.prototype, { scrollIntoView: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.stubGlobal('browser', {
    i18n: { getUILanguage },
    runtime: { getPlatformInfo, getManifest: () => ({ version: '0.0.0' }) },
    tabs: {
      query: async () => [{ id: 1, url: 'https://moodle.example.test/mod/quiz/attempt.php?attempt=1' }],
      sendMessage,
    },
    scripting: { executeScript },
    storage: { session: { get: async () => ({}), set: async () => {} }, local },
    downloads,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** index.html as the browser loads it, before main.ts. */
function loadPage(): void {
  document.documentElement.className = '';
  document.documentElement.lang = 'en';
  document.body.innerHTML = BODY;
}

function replyWith(status: object): void {
  sendMessage.mockImplementation(async (_tabId, { type }) =>
    type === 'mqx:status' ? status : type === 'mqx:export' ? EXPORT : FILL,
  );
}

async function runPopup(os = 'linux'): Promise<void> {
  getPlatformInfo.mockResolvedValue({ os });
  vi.resetModules();
  await import('@/entrypoints/popup/main');
  await flush();
}

async function openPopup(os: string): Promise<void> {
  await runPopup(os);
  expect(byId('fill').hidden).toBe(false);
}

async function clickExport(): Promise<void> {
  exportBtn().click();
  await flush();
}

describe('order of "Autofill"', () => {
  const order = () => [...byId('fill').children].map((node) => node.id || node.className || node.localName);
  const rows = () => (byId('answers') as HTMLTextAreaElement).rows;
  const focusOrder = () => [...byId('fill').querySelectorAll('button, textarea')].map(({ id }) => id);

  it('on Android the buttons are above the list, where the keyboard does not cover them', async () => {
    await openPopup('android');
    expect(order()).toEqual(['h2', 'label', 'row', 'answers', 'fill-result', 'fill-messages', 'note']);
    expect(focusOrder()).toEqual(['preview-btn', 'apply-btn', 'answers']);
    expect(rows()).toBe(5);
    expect(document.documentElement.classList.contains('android')).toBe(true);
  });

  it('on desktop they are still below', async () => {
    await openPopup('linux');
    expect(order()).toEqual(['h2', 'label', 'answers', 'row', 'fill-result', 'fill-messages', 'note']);
    expect(focusOrder()).toEqual(['answers', 'preview-btn', 'apply-btn']);
    expect(rows()).toBe(8);
    expect(document.documentElement.classList.contains('android')).toBe(false);
  });
});

describe('"Download ZIP" on desktop', () => {
  beforeEach(() => openPopup('linux'));

  it('says "Done" only when the download finishes', async () => {
    await clickExport();
    expect(result()).toBe('Exporting…');
    expect(exportBtn().disabled).toBe(true);

    listeners.forEach((listener) => listener({ id: 7, state: { current: 'complete' } }));
    await flush();
    expect(result()).toBe('Done: 2 questions in course.zip.');
    expect(warnings()).toEqual([WARNING]);
    expect(exportBtn().disabled).toBe(false);
  });

  /** Neither "Done" nor a failure of the export: what failed is the download. */
  function expectNotDownloaded(): void {
    expect(result()).toMatch(/^The ZIP could not be downloaded\..*try again/);
    expect(warnings()).toEqual([]);
    expect(exportBtn().disabled).toBe(false);
  }

  it('if the download is interrupted or canceled, it says so and allows repeating it', async () => {
    await clickExport();
    listeners.forEach((listener) => listener({ id: 7, state: { current: 'interrupted' } }));
    await flush();
    expectNotDownloaded();

    downloads.search.mockResolvedValueOnce([{ state: 'complete' }]);
    await clickExport();
    expect(result()).toBe('Done: 2 questions in course.zip.');
  });

  it('if it was already interrupted when queried, too', async () => {
    downloads.search.mockResolvedValueOnce([{ state: 'interrupted' }]);
    await clickExport();
    expectNotDownloaded();
  });

  it('if the browser refuses the download, too', async () => {
    downloads.download.mockRejectedValueOnce(new Error('x'));
    await clickExport();
    expectNotDownloaded();
  });

  it('if it has not finished after 60 s, it says that it is still in progress', async () => {
    await clickExport();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(result()).toBe('Exporting…');

    await vi.advanceTimersByTimeAsync(1);
    expect(result()).toMatch(/still in progress.*browser/);
    expect(result()).not.toMatch(/Done|could not/);
    expect(warnings()).toEqual([WARNING]);
    expect(exportBtn().disabled).toBe(false);
  });
});

describe('"Download ZIP" on Android', () => {
  it('asks to confirm the download in Firefox', async () => {
    await openPopup('android');
    await clickExport();
    expect(result()).toBe('ZIP ready: 2 questions in course.zip. Confirm the download in Firefox.');
    expect(warnings()).toEqual([WARNING]);
    expect(exportBtn().disabled).toBe(false);
    expect(downloads.download).not.toHaveBeenCalled();
  });
});

describe('language of the popup', () => {
  const status = () => byId('status').textContent;
  const select = () => byId('language') as HTMLSelectElement;
  const answers = () => byId('answers') as HTMLTextAreaElement;
  const fillMessages = () => [...byId('fill-messages').children].map((li) => li.textContent);
  /** Everything that is read in the popup, one text per node. */
  function visibleTexts(): string[] {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    while (walker.nextNode()) out.push(walker.currentNode.textContent!.trim());
    return out.filter((text) => text !== '');
  }
  async function choose(value: string): Promise<void> {
    select().value = value;
    select().dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
  }
  /** The popup closes and opens again: only what is on disk remains. */
  async function reopen(): Promise<void> {
    loadPage();
    await runPopup();
  }
  async function exportAndCheck(): Promise<void> {
    downloads.search.mockResolvedValueOnce([{ state: 'complete' }]);
    await clickExport();
    answers().value = '1. a\n2. 0\n9. b';
    answers().dispatchEvent(new Event('input'));
    byId('preview-btn').click();
    await flush();
  }

  function expectEnglish(): void {
    expect(document.documentElement.lang).toBe('en');
    expect(status()).toBe('Unidad 1 — Single page · 2 of 2 questions here');
    expect(exportBtn().textContent).toBe('Download ZIP');
    expect(select().labels[0]!.textContent).toBe('Language');
    expect(document.documentElement.classList.contains('ready')).toBe(true);
  }
  function expectSpanish(): void {
    expect(document.documentElement.lang).toBe('es');
    expect(status()).toBe('Unidad 1 — Una sola página · 2 de 2 preguntas aquí');
    expect(exportBtn().textContent).toBe('Descargar ZIP');
    expect(select().labels[0]!.textContent).toBe('Idioma');
    expect(document.documentElement.classList.contains('ready')).toBe(true);
  }

  it('index.html has the English texts in place, one element per text', () => {
    const nodes = [...document.querySelectorAll<HTMLElement>('[data-text]')];
    expect(Object.fromEntries(nodes.map((node) => [node.dataset.text, node.textContent]))).toEqual(messagesFor('en').page);
    expect(nodes).toHaveLength(Object.keys(messagesFor('en').page).length);
    expect(status()).toBe(messagesFor('en').status.reading);
    expect(HTML).toContain('<html lang="en">');
  });

  it('opens in English, and in Spanish if the browser is in Spanish, from any country', async () => {
    await runPopup();
    expectEnglish();
    expect(select().value).toBe('auto');

    getUILanguage.mockReturnValue('es-MX');
    await reopen();
    expectSpanish();
    expect(select().value).toBe('auto');
    expect(local.set).not.toHaveBeenCalled();
  });

  it('what the person chose wins over the browser, in both directions', async () => {
    disk = { language: 'es' };
    await runPopup();
    expectSpanish();
    expect(select().value).toBe('es');

    disk = { language: 'en' };
    getUILanguage.mockReturnValue('es');
    await reopen();
    expectEnglish();
    expect(select().value).toBe('en');
  });

  it('the selector has the three options, each language in its own name', async () => {
    await runPopup();
    const options = () => [...select().options].map((o) => [o.value, o.textContent]);
    expect(options()).toEqual([['auto', 'Automatic'], ['en', 'English'], ['es', 'Español']]);
    await choose('es');
    expect(options()).toEqual([['auto', 'Automático'], ['en', 'English'], ['es', 'Español']]);
    expect(select().value).toBe('es');
  });

  it('the change rewrites everything that is on the screen, without asking the tab again', async () => {
    await runPopup();
    await exportAndCheck();
    const english = visibleTexts();
    expect(result()).toBe('Done: 2 questions in course.zip.');
    expect(byId('fill-result').textContent).toBe('Can be applied on this page: 1.');
    const requests = sendMessage.mock.calls.length;

    await choose('es');
    expectSpanish();
    expect(result()).toBe('Listo: 2 preguntas en course.zip.');
    expect(warnings()).toEqual(['La pregunta 2 tiene un tipo no soportado; se exportó sin opciones.']);
    expect(byId('fill-result').textContent).toBe('Se puede aplicar en esta página: 1.');
    expect(fillMessages()).toEqual([
      'Línea 2: formato no reconocido («2. 0»). Opciones de la pregunta 2: a. Verdadero. Ejemplo: «2. a».',
      'Pregunta 9: no existe en este cuestionario.',
    ]);
    expect(answers().value).toBe('1. a\n2. 0\n9. b');
    expect(answers().labels[0]!.textContent).toBe('Una respuesta por línea, por ejemplo 1. a o 3. a,c');
    expect(sendMessage).toHaveBeenCalledTimes(requests);
    expect(executeScript).toHaveBeenCalledTimes(1);

    // Only what has no translation stays the same: the rest is in the catalogs.
    const spanish = visibleTexts();
    expect(spanish).toHaveLength(english.length);
    expect(english.filter((text, i) => text === spanish[i])).toEqual(['Quiztractor', 'English', 'Español', '1. a', '3. a,c']);

    await choose('en');
    expect(visibleTexts()).toEqual(english);
  });

  it('a change while it exports: the ZIP keeps the language of the click and the result comes in the new one', async () => {
    await runPopup();
    await clickExport();
    expect(result()).toBe('Exporting…');
    await choose('es');
    expect(result()).toBe('Exportando…');
    listeners.forEach((listener) => listener({ id: 7, state: { current: 'complete' } }));
    await flush();
    expect(result()).toBe('Listo: 2 preguntas en course.zip.');
    expect(sendMessage.mock.calls.filter(([, r]) => r.type === 'mqx:export').map(([, r]) => r.locale)).toEqual(['en']);
  });

  it('the export message carries the language of the popup', async () => {
    await runPopup();
    const sent = () => sendMessage.mock.calls.filter(([, r]) => r.type === 'mqx:export').at(-1)![1].locale;
    for (const [value, locale] of [['es', 'es'], ['en', 'en'], ['auto', 'en']] as const) {
      await choose(value);
      downloads.search.mockResolvedValueOnce([{ state: 'complete' }]);
      await clickExport();
      expect(sent()).toBe(locale);
    }
  });

  it('the choice is still there when the popup opens again, until it goes back to automatic', async () => {
    await runPopup();
    await choose('es');
    expect(disk).toEqual({ language: 'es' });
    await reopen();
    expectSpanish();
    expect(select().value).toBe('es');

    await choose('auto');
    expectEnglish();
    expect(disk).toEqual({});
    await reopen();
    expectEnglish();
    expect(select().value).toBe('auto');
  });

  it.each([
    ['a tab that is not an attempt', () => replyWith({ kind: 'not-attempt' }), /^This tab is not a Moodle/, /^Esta pestaña no es/],
    ['a tab with the session expired', () => replyWith({ kind: 'login' }), /^Your Moodle session has expired/, /^Tu sesión de Moodle caducó/],
    [
      'a tab that it cannot read',
      () => executeScript.mockRejectedValue(new Error('x')),
      /^Open an attempt .* and open the extension again\.$/,
      /^Abre un intento .* y vuelve a abrir la extensión\.$/,
    ],
    ['a review', () => replyWith({ kind: 'review', title: 'Tema 1', total: 1 }), /^Review: Tema 1 · 1 question$/, /^Revisión: Tema 1 · 1 pregunta$/],
    [
      'a sequential attempt without a title',
      () => replyWith({ ...STATUS, title: '', pages: [0, 1, 2], mode: 'sequential', total: 6 }),
      /^Moodle quiz — Page 1 of 3 · 2 of 6 questions here · sequential navigation: only this page is exported$/,
      /^Cuestionario Moodle — Página 1 de 3 · 2 de 6 preguntas aquí · navegación secuencial: sólo se exporta esta página$/,
    ],
  ])('the selector also works in %s', async (_what, prepare, english, spanish) => {
    prepare();
    await runPopup();
    expect(status()).toMatch(english);
    expect(select().closest('[hidden]')).toBeNull();
    await choose('es');
    expect(status()).toMatch(spanish);
  });

  it('is not shown until the language is known', async () => {
    let answer!: (items: Record<string, unknown>) => void;
    local.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await runPopup();
    const ready = () => document.documentElement.classList.contains('ready');
    expect(ready()).toBe(false);
    answer({ language: 'es' });
    await flush();
    expectSpanish();
  });

  it('if the storage answers after the person chose, what they chose wins', async () => {
    let answer!: (items: Record<string, unknown>) => void;
    local.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await runPopup();
    await choose('en');
    answer({ language: 'es' });
    await flush();
    expectEnglish();
    expect(select().value).toBe('en');

    // Also if what they chose is to go back to automatic.
    local.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await reopen();
    await choose('en');
    await choose('auto');
    answer({ language: 'es' });
    await flush();
    expectEnglish();
    expect(select().value).toBe('auto');
  });

  it('if the storage fails, it is shown in the language of the browser and the change works', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    for (const method of Object.values(local)) method.mockRejectedValue(new Error('disk'));
    getUILanguage.mockReturnValue('es-ES');
    await runPopup();
    expectSpanish();
    await choose('en');
    expectEnglish();
    await choose('auto');
    expectSpanish();
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('if the browser does not say its language, it is shown in English', async () => {
    getUILanguage.mockReturnValue(undefined);
    await runPopup();
    expectEnglish();
    getUILanguage.mockImplementation(() => {
      throw new Error('x');
    });
    await reopen();
    expectEnglish();
  });
});
