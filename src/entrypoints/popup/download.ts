// Guarda el ZIP en el equipo. Firefox para Android necesita otro camino:
// allí browser.downloads.download() no termina nunca con una URL blob
// (https://bugzilla.mozilla.org/show_bug.cgi?id=1877407).
import type { DownloadResult } from '@/domain/types';
import { fromBase64 } from '@/shared/base64';

const DOWNLOAD_WAIT_MS = 60_000;

/** Si no se puede saber la plataforma, cuenta como escritorio. */
export async function isAndroid(): Promise<boolean> {
  try {
    return (await browser.runtime.getPlatformInfo()).os === 'android';
  } catch {
    return false;
  }
}

/** Espera a que la descarga termine, bien o mal, como mucho DOWNLOAD_WAIT_MS. */
function waitForDownload(id: number): Promise<DownloadResult> {
  return new Promise((resolve) => {
    // Sólo cuenta la primera llamada: resolver otra vez no hace nada.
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
    // Una consulta con error o sin elementos no dice nada de la descarga.
    const query = (): Promise<void> =>
      browser.downloads.search({ id }).then(
        ([item]) => check(item?.state),
        () => {},
      );
    // Antes de rendirse vuelve a consultar, por si se perdió el aviso.
    const timer = setTimeout(() => void query().then(() => finish('in_progress')), DOWNLOAD_WAIT_MS);
    browser.downloads.onChanged.addListener(listener);
    // Un ZIP pequeño puede terminar antes de que exista el listener;
    // sin esta consulta se esperaría DOWNLOAD_WAIT_MS completo.
    void query();
  });
}

/** En escritorio espera a que la descarga termine; en Android sólo la pide. */
export async function download(fileName: string, zipBase64: string, android: boolean): Promise<DownloadResult> {
  const blob = new Blob([fromBase64(zipBase64)], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  if (android) {
    // Firefox pregunta si se descarga y no avisa de la respuesta ni del final.
    // La URL no se revoca, para no cortar una descarga: se libera al cerrar el popup.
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
    // El navegador la rechazó, o la persona canceló antes de que empezara.
    result = 'interrupted';
  }
  // El blob debe seguir vivo mientras la descarga siga en curso.
  if (result !== 'in_progress') URL.revokeObjectURL(url);
  return result;
}
