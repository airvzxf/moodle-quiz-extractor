// The download of the ZIP with a fake browser: jsdom does not have browser.* or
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
  const url = `blob:test/${blobs.size + 1}`;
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
  ])('with %s it says %s', async (os, expected) => {
    getPlatformInfo.mockResolvedValue({ os });
    expect(await isAndroid()).toBe(expected);
  });

  it('if the browser does not say it, it counts as desktop', async () => {
    getPlatformInfo.mockRejectedValue(new Error('x'));
    expect(await isAndroid()).toBe(false);
  });
});

describe('download on Android', () => {
  it('clicks a link of the document with the name and the ZIP, and removes it, without using downloads', async () => {
    await download('course.zip', ZIP, true);
    expect(clicked).toEqual([{ href: 'blob:test/1', name: 'course.zip', connected: true }]);
    expect(document.querySelector('a')).toBeNull();
    await expectZip('blob:test/1');
    expect(downloads.download).not.toHaveBeenCalled();
  });

  it('does not revoke any URL, not even when exporting again', async () => {
    await download('one.zip', ZIP, true);
    await download('two.zip', ZIP, true);
    expect(clicked.map(({ name }) => name)).toEqual(['one.zip', 'two.zip']);
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });
});

describe('download on desktop', () => {
  /** Starts the download; `result` stays undefined until it ends. */
  async function start() {
    const run: { result?: string } = {};
    void download('course.zip', ZIP, false).then((result) => {
      run.result = result;
    });
    await vi.advanceTimersByTimeAsync(0);
    return run;
  }

  function expectReleased() {
    expect(revokeObjectURL.mock.calls).toEqual([['blob:test/1']]);
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  }

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each(['complete', 'interrupted'])('waits for the end (%s), returns it and revokes the URL', async (state) => {
    const run = await start();
    expect(downloads.search.mock.calls).toEqual([[{ id: 7 }]]);
    expect(downloads.download.mock.calls).toEqual([
      [{ url: 'blob:test/1', filename: 'course.zip', conflictAction: 'uniquify', saveAs: false }],
    ]);
    // Neither another download nor a change that is not the end counts.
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
    await expectZip('blob:test/1');
  });

  it.each(['complete', 'interrupted'])('if it had already ended (%s), it does not wait for any event', async (state) => {
    downloads.search.mockResolvedValueOnce([{ state }]);
    expect((await start()).result).toBe(state);
    expectReleased();
  });

  it('if the browser refuses the download, it counts as interrupted and the URL is revoked', async () => {
    downloads.download.mockRejectedValueOnce(new Error('x'));
    expect(await download('course.zip', ZIP, false)).toBe('interrupted');
    expectReleased();
  });

  it('after 60 s it is still in progress: it does not revoke the URL and stops listening', async () => {
    const run = await start();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(run.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(run.result).toBe('in_progress');
    expect(downloads.search).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(listeners.size).toBe(0);
  });

  it.each(['complete', 'interrupted'])('after 60 s it queries again, in case the event was missed (%s)', async (state) => {
    const run = await start();
    downloads.search.mockResolvedValueOnce([{ state }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run.result).toBe(state);
    expectReleased();
  });

  it.each([
    ['with an error', () => Promise.reject(new Error('x'))],
    ['without items', () => Promise.resolve([])],
  ])('a query %s does not report the download as finished', async (_, answer) => {
    // The first answer arrives late, with the download in progress.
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
