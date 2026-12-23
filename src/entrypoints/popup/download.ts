// Saves the ZIP on the computer. Firefox for Android needs another way:
// there, browser.downloads.download() never finishes with a blob URL
// (https://bugzilla.mozilla.org/show_bug.cgi?id=1877407).
import type { DownloadResult } from '@/domain/types';
import { fromBase64 } from '@/shared/base64';

const DOWNLOAD_WAIT_MS = 60_000;

/** If the platform cannot be known, it counts as desktop. */
export async function isAndroid(): Promise<boolean> {
  try {
    return (await browser.runtime.getPlatformInfo()).os === 'android';
  } catch {
    return false;
  }
}

/** Waits for the download to end, well or badly, for at most DOWNLOAD_WAIT_MS. */
function waitForDownload(id: number): Promise<DownloadResult> {
  return new Promise((resolve) => {
    // Only the first call counts: resolving again does nothing.
    function finish(result: DownloadResult): void {
      clearTimeout(timer);
      browser.downloads.onChanged.removeListener(listener);
      resolve(result);
    }
    function check(state: string | undefined): void {
      if (state === 'complete' || state === 'interrupted') finish(state);
    }
    function listener(delta: { id: number; state?: { current?: string } }): void {
      if (delta.id === id) check(delta.state?.current);
    }
    // A query with an error or without items says nothing about the download.
    const query = (): Promise<void> =>
      browser.downloads.search({ id }).then(
        ([item]) => check(item?.state),
        () => {},
      );
    // Before giving up it queries again, in case the event was missed.
    const timer = setTimeout(() => void query().then(() => finish('in_progress')), DOWNLOAD_WAIT_MS);
    browser.downloads.onChanged.addListener(listener);
    // A small ZIP can finish before the listener exists;
    // without this query it would wait the full DOWNLOAD_WAIT_MS.
    void query();
  });
}

/** On desktop it waits for the download to end; on Android it only requests it. */
export async function download(fileName: string, zipBase64: string, android: boolean): Promise<DownloadResult> {
  const blob = new Blob([fromBase64(zipBase64)], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  if (android) {
    // Firefox asks whether to download and reports neither the answer nor the end.
    // The URL is not revoked, so as not to cut a download: closing the popup frees it.
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    return 'requested';
  }
  let result: DownloadResult;
  try {
    const id = await browser.downloads.download({
      url,
      filename: fileName,
      conflictAction: 'uniquify',
      saveAs: false,
    });
    result = await waitForDownload(id);
  } catch {
    // The browser refused it, or the person canceled before it started.
    result = 'interrupted';
  }
  // The blob must stay alive while the download is in progress.
  if (result !== 'in_progress') URL.revokeObjectURL(url);
  return result;
}
