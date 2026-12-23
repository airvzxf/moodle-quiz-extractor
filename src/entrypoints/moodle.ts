// Script that the popup injects into the active tab (scripting.executeScript).
// It only connects the browser to content/handler.ts; the logic lives there.
import { handleRequest, type ContentEnv } from '@/content/handler';
import type { MqxRequest } from '@/messaging/protocol';

// Firefox: `content.fetch` makes the request as the page itself (same origin
// and cookies). Chrome does not have it: its content script fetch already acts
// with the origin of the page.
declare const content: { fetch?: typeof fetch } | undefined;

const REQUEST_TYPES = new Set(['mqx:status', 'mqx:export', 'mqx:preview', 'mqx:apply']);

function isRequest(message: unknown): message is MqxRequest {
  return (
    typeof message === 'object' &&
    message !== null &&
    REQUEST_TYPES.has((message as { type?: unknown }).type as string)
  );
}

export default defineUnlistedScript(() => {
  const flag = globalThis as { __mqxInstalled?: boolean };
  if (flag.__mqxInstalled) return;
  flag.__mqxInstalled = true;

  const pageFetch: typeof fetch =
    typeof content !== 'undefined' && typeof content?.fetch === 'function'
      ? content.fetch.bind(content)
      : fetch.bind(globalThis);

  const env = (): ContentEnv => ({
    doc: document,
    url: location.href,
    loadPage: async (url) => {
      const response = await pageFetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new DOMParser().parseFromString(await response.text(), 'text/html');
    },
    fetchImage: (url) => pageFetch(url, { credentials: 'include' }),
  });

  // Chrome only supports asynchronous replies with sendResponse + `return true`.
  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (!isRequest(message)) return false;
    handleRequest(message, env()).then(sendResponse, () => sendResponse(null));
    return true;
  });
});
