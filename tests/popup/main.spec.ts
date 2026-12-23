// The real popup (index.html and main.ts) with a fake browser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const WARNING = 'La pregunta 2 tiene un tipo no soportado; se exportó sin opciones.';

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
  document.documentElement.className = '';
  document.body.innerHTML = BODY;
  Object.assign(URL, { createObjectURL: () => 'blob:test/1', revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.stubGlobal('browser', {
    runtime: { getPlatformInfo, getManifest: () => ({ version: '0.0.0' }) },
    tabs: {
      query: async () => [{ id: 1, url: 'https://moodle.example.test/mod/quiz/attempt.php?attempt=1' }],
      sendMessage: async (_tabId: number, { type }: { type: string }) => (type === 'mqx:status' ? STATUS : EXPORT),
    },
    scripting: { executeScript: async () => [] },
    storage: { session: { get: async () => ({}), set: async () => {} } },
    downloads,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openPopup(os: string): Promise<void> {
  getPlatformInfo.mockResolvedValue({ os });
  vi.resetModules();
  await import('@/entrypoints/popup/main');
  await flush();
  expect(byId('fill').hidden).toBe(false);
}

async function clickExport(): Promise<void> {
  exportBtn().click();
  await flush();
}

describe('order of "Autollenar"', () => {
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

describe('"Descargar ZIP" on desktop', () => {
  beforeEach(() => openPopup('linux'));

  it('says "Listo" only when the download finishes', async () => {
    await clickExport();
    expect(result()).toBe('Exportando…');
    expect(exportBtn().disabled).toBe(true);

    listeners.forEach((listener) => listener({ id: 7, state: { current: 'complete' } }));
    await flush();
    expect(result()).toBe('Listo: 2 preguntas en course.zip.');
    expect(warnings()).toEqual([WARNING]);
    expect(exportBtn().disabled).toBe(false);
  });

  /** Neither "Listo" nor a failure of the export: what failed is the download. */
  function expectNotDownloaded(): void {
    expect(result()).toMatch(/^No se pudo descargar el ZIP\..*volver a intentarlo/);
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
    expect(result()).toBe('Listo: 2 preguntas en course.zip.');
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
    expect(result()).toBe('Exportando…');

    await vi.advanceTimersByTimeAsync(1);
    expect(result()).toMatch(/sigue en curso.*navegador/);
    expect(result()).not.toMatch(/Listo|No se pudo/);
    expect(warnings()).toEqual([WARNING]);
    expect(exportBtn().disabled).toBe(false);
  });
});

describe('"Descargar ZIP" on Android', () => {
  it('asks to confirm the download in Firefox', async () => {
    await openPopup('android');
    await clickExport();
    expect(result()).toBe('ZIP preparado: 2 preguntas en course.zip. Confirma la descarga en Firefox.');
    expect(warnings()).toEqual([WARNING]);
    expect(exportBtn().disabled).toBe(false);
    expect(downloads.download).not.toHaveBeenCalled();
  });
});
