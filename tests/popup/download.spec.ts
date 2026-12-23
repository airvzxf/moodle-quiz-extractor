// La descarga del ZIP con un navegador falso: jsdom no trae browser.* ni
// URL.createObjectURL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toBase64 } from '@/shared/base64';

type Delta = { id: number; state?: { current?: string } };

const BYTES = new Uint8Array([0x50, 0x4b, 3, 4, 0, 255]);
const ZIP = toBase64(BYTES);

const blobs = new Map<string, Blob>();
const listeners = new Set<(delta: Delta) => void>();
const clicked: { href: string; name: string }[] = [];
const createObjectURL = vi.fn((blob: Blob) => {
  const url = `blob:prueba/${blobs.size + 1}`;
  blobs.set(url, blob);
  return url;
});
const revokeObjectURL = vi.fn();
const getPlatformInfo = vi.fn();
const downloads = {
  download: vi.fn(async () => 7),
  search: vi.fn(async () => [{ state: 'in_progress' }]),
  onChanged: {
    addListener: vi.fn((listener: (delta: Delta) => void) => void listeners.add(listener)),
    removeListener: vi.fn((listener: (delta: Delta) => void) => void listeners.delete(listener)),
  },
};
const emit = (delta: Delta) => listeners.forEach((listener) => listener(delta));

// Módulo nuevo en cada prueba: recuerda la URL de la exportación anterior.
let popup: typeof import('@/entrypoints/popup/download');

beforeEach(async () => {
  blobs.clear();
  listeners.clear();
  clicked.length = 0;
  vi.clearAllMocks();
  vi.stubGlobal('browser', { runtime: { getPlatformInfo }, downloads });
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, name: this.download });
  });
  vi.resetModules();
  popup = await import('@/entrypoints/popup/download');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function expectZip(url: string) {
  const blob = blobs.get(url)!;
  expect(blob.type).toBe('application/zip');
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(BYTES);
}

describe('isAndroid', () => {
  it.each([
    ['android', true],
    ['linux', false],
  ])('con %s dice %s', async (os, expected) => {
    getPlatformInfo.mockResolvedValue({ os });
    expect(await popup.isAndroid()).toBe(expected);
  });

  it('si el navegador no lo dice, cuenta como escritorio', async () => {
    getPlatformInfo.mockRejectedValue(new Error('x'));
    expect(await popup.isAndroid()).toBe(false);
  });
});

describe('download en Android', () => {
  it('pulsa un enlace con el nombre y el ZIP, sin usar downloads ni revocar la URL', async () => {
    await popup.download('curso.zip', ZIP, true);
    expect(clicked).toEqual([{ href: 'blob:prueba/1', name: 'curso.zip' }]);
    await expectZip('blob:prueba/1');
    expect(downloads.download).not.toHaveBeenCalled();
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('al exportar otra vez revoca sólo la URL anterior', async () => {
    await popup.download('uno.zip', ZIP, true);
    await popup.download('dos.zip', ZIP, true);
    expect(clicked.map(({ name }) => name)).toEqual(['uno.zip', 'dos.zip']);
    expect(revokeObjectURL.mock.calls).toEqual([['blob:prueba/1']]);
  });
});

describe('download en escritorio', () => {
  it('usa downloads.download, espera a que termine y revoca la URL', async () => {
    let finished = false;
    const done = popup.download('curso.zip', ZIP, false).then(() => {
      finished = true;
    });
    await vi.waitFor(() => expect(downloads.search).toHaveBeenCalledWith({ id: 7 }));
    expect(downloads.download.mock.calls).toEqual([
      [{ url: 'blob:prueba/1', filename: 'curso.zip', conflictAction: 'uniquify', saveAs: false }],
    ]);
    await expectZip('blob:prueba/1');
    // Ni otra descarga ni un cambio sin terminar cuentan.
    emit({ id: 8, state: { current: 'complete' } });
    emit({ id: 7, state: { current: 'in_progress' } });
    await new Promise((resolve) => setTimeout(resolve));
    expect(finished).toBe(false);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    emit({ id: 7, state: { current: 'complete' } });
    await done;
    expect(revokeObjectURL.mock.calls).toEqual([['blob:prueba/1']]);
    expect(listeners.size).toBe(0);
    expect(clicked).toEqual([]);
  });

  it('si la descarga ya terminó, no espera ningún aviso', async () => {
    downloads.search.mockResolvedValueOnce([{ state: 'complete' }]);
    await popup.download('curso.zip', ZIP, false);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:prueba/1');
  });

  it('si el navegador rechaza la descarga, falla y revoca la URL', async () => {
    downloads.download.mockRejectedValueOnce(new Error('x'));
    await expect(popup.download('curso.zip', ZIP, false)).rejects.toThrow('x');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:prueba/1');
  });
});
