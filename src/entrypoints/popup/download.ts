// Guarda el ZIP en el equipo. Firefox para Android necesita otro camino:
// allí browser.downloads.download() no termina nunca con una URL blob
// (https://bugzilla.mozilla.org/show_bug.cgi?id=1877407).
import { fromBase64 } from '@/shared/base64';

const DOWNLOAD_WAIT_MS = 60_000;

let androidUrl: string | undefined;

/** Si no se puede saber la plataforma, cuenta como escritorio. */
export async function isAndroid(): Promise<boolean> {
  try {
    return (await browser.runtime.getPlatformInfo()).os === 'android';
  } catch {
    return false;
  }
}

/** En escritorio espera a que la descarga termine; en Android sólo la pide. */
export async function download(fileName: string, zipBase64: string, android: boolean): Promise<void> {
  const blob = new Blob([fromBase64(zipBase64)], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  if (android) {
    // Firefox pregunta si se descarga y no avisa de la respuesta: la URL sigue
    // viva hasta la siguiente exportación.
    if (androidUrl) URL.revokeObjectURL(androidUrl);
    androidUrl = url;
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    return;
  }
  try {
    const id = await browser.downloads.download({
      url,
      filename: fileName,
      conflictAction: 'uniquify',
      saveAs: false,
    });
    // El blob debe seguir vivo hasta que la descarga termine.
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, DOWNLOAD_WAIT_MS);
      function done(): void {
        clearTimeout(timer);
        browser.downloads.onChanged.removeListener(listener);
        resolve();
      }
      function listener(delta: { id: number; state?: { current?: string } }): void {
        if (delta.id === id && delta.state?.current && delta.state.current !== 'in_progress') done();
      }
      browser.downloads.onChanged.addListener(listener);
      // Un ZIP pequeño puede terminar antes de que exista el listener;
      // sin esta consulta se esperaría DOWNLOAD_WAIT_MS completo.
      void browser.downloads.search({ id }).then(
        ([item]) => {
          if (item && item.state !== 'in_progress') done();
        },
        () => {},
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
