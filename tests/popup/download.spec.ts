// La descarga del ZIP con un navegador falso: jsdom no trae browser.* ni
// URL.createObjectURL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { download, isAndroid } from '@/entrypoints/popup/download';
import { toBase64 } from '@/shared/base64';

type Delta = { id: number; state?: { current?: string } };

const BYTES = new Uint8Array([0x50, 0x4b, 3, 4, 0, 255]);
const ZIP = toBase64(BYTES);

const blobs = new Map<string, Blob>();
const listeners = new Set<(delta: Delta) => void>();
const clicked: { href: string; name: string; connected: boolean }[] = [];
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

beforeEach(() => {
  blobs.clear();
  listeners.clear();
  clicked.length = 0;
  vi.resetAllMocks();
  vi.stubGlobal('browser', { runtime: { getPlatformInfo }, downloads });
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, name: this.download, connected: this.isConnected });
  });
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
    expect(await isAndroid()).toBe(expected);
  });

  it('si el navegador no lo dice, cuenta como escritorio', async () => {
    getPlatformInfo.mockRejectedValue(new Error('x'));
    expect(await isAndroid()).toBe(false);
  });
});

describe('download en Android', () => {
  it('pulsa un enlace del documento con el nombre y el ZIP, y lo quita, sin usar downloads', async () => {
    await download('curso.zip', ZIP, true);
    expect(clicked).toEqual([{ href: 'blob:prueba/1', name: 'curso.zip', connected: true }]);
    expect(document.querySelector('a')).toBeNull();
    await expectZip('blob:prueba/1');
    expect(downloads.download).not.toHaveBeenCalled();
  });

  it('no revoca ninguna URL, tampoco al exportar otra vez', async () => {
    await download('uno.zip', ZIP, true);
    await download('dos.zip', ZIP, true);
    expect(clicked.map(({ name }) => name)).toEqual(['uno.zip', 'dos.zip']);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });
});

describe('download en escritorio', () => {
  /** Empieza la descarga; `result` queda en undefined mientras no termina. */
  async function start() {
    const run: { result?: string } = {};
    void download('curso.zip', ZIP, false).then((result) => {
      run.result = result;
    });
    await vi.advanceTimersByTimeAsync(0);
    return run;
  }

  function expectReleased() {
    expect(revokeObjectURL.mock.calls).toEqual([['blob:prueba/1']]);
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  }

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each(['complete', 'interrupted'])('espera al final (%s), lo devuelve y revoca la URL', async (state) => {
    const run = await start();
    expect(downloads.search.mock.calls).toEqual([[{ id: 7 }]]);
    expect(downloads.download.mock.calls).toEqual([
      [{ url: 'blob:prueba/1', filename: 'curso.zip', conflictAction: 'uniquify', saveAs: false }],
    ]);
    // Ni otra descarga ni un cambio sin terminar cuentan.
    emit({ id: 8, state: { current: 'complete' } });
    emit({ id: 7, state: { current: 'in_progress' } });
    emit({ id: 7 });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.result).toBeUndefined();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    emit({ id: 7, state: { current: state } });
    await vi.advanceTimersByTimeAsync(0);
    expect(run.result).toBe(state);
    expectReleased();
    expect(clicked).toEqual([]);
    vi.useRealTimers();
    await expectZip('blob:prueba/1');
  });

  it.each(['complete', 'interrupted'])('si ya había terminado (%s), no espera ningún aviso', async (state) => {
    downloads.search.mockResolvedValueOnce([{ state }]);
    expect((await start()).result).toBe(state);
    expectReleased();
  });

  it('si el navegador rechaza la descarga, cuenta como interrumpida y revoca la URL', async () => {
    downloads.download.mockRejectedValueOnce(new Error('x'));
    expect(await download('curso.zip', ZIP, false)).toBe('interrupted');
    expectReleased();
  });

  it('a los 60 s sigue en curso: no revoca la URL y deja de escuchar', async () => {
    const run = await start();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(run.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(run.result).toBe('in_progress');
    expect(downloads.search).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it.each(['complete', 'interrupted'])('a los 60 s vuelve a consultar, por si se perdió el aviso (%s)', async (state) => {
    const run = await start();
    downloads.search.mockResolvedValueOnce([{ state }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run.result).toBe(state);
    expectReleased();
  });

  it.each([
    ['con error', () => Promise.reject(new Error('x'))],
    ['sin elementos', () => Promise.resolve([])],
  ])('una consulta %s no da la descarga por terminada', async (_, answer) => {
    // La primera respuesta llega tarde, con la descarga en curso.
    downloads.search.mockImplementationOnce(() => new Promise((r) => setTimeout(r, 5_000)).then(answer));
    const run = await start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(run.result).toBeUndefined();
    expect(listeners.size).toBe(1);

    downloads.search.mockImplementationOnce(answer);
    await vi.advanceTimersByTimeAsync(55_000);
    expect(run.result).toBe('in_progress');
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });
});
