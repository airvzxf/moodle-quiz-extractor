// Popup: "dumb" interface. It injects the script into the tab, asks it for things
// with messages and draws the replies. The texts come from shared/messages.ts.
import type { ReplyMap, MqxRequest } from '@/messaging/protocol';
import type { FillReply } from '@/messaging/protocol';
import {
  describeDownload,
  describeFailure,
  describeIssue,
  describeLineError,
  describeWarning,
} from '@/shared/messages';
import { download, isAndroid } from './download';

type Tab = Browser.tabs.Tab;

const android = isAndroid();

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} no existe en popup.html`);
  return node as T;
}

const ui = {
  status: el<HTMLParagraphElement>('status'),
  exportSection: el<HTMLElement>('export'),
  fillSection: el<HTMLElement>('fill'),
  detailed: el<HTMLInputElement>('detailed'),
  exportBtn: el<HTMLButtonElement>('export-btn'),
  exportResult: el<HTMLParagraphElement>('export-result'),
  exportWarnings: el<HTMLUListElement>('export-warnings'),
  answers: el<HTMLTextAreaElement>('answers'),
  previewBtn: el<HTMLButtonElement>('preview-btn'),
  applyBtn: el<HTMLButtonElement>('apply-btn'),
  fillResult: el<HTMLParagraphElement>('fill-result'),
  fillMessages: el<HTMLUListElement>('fill-messages'),
};

void android.then((yes) => {
  if (!yes) return;
  document.documentElement.classList.add('android');
  // The keyboard covers whatever is below the answer list. The node is moved,
  // instead of using the CSS `order`, so that the focus follows the visible order.
  ui.answers.before(ui.previewBtn.closest('.row')!);
  // With 8 rows, the last two are behind the keyboard and you type blindly.
  ui.answers.rows = 5;
});

function setList(list: HTMLUListElement, items: string[]): void {
  list.replaceChildren(
    ...items.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }),
  );
}

// Only in test builds (WXT_SMOKE=1): the tab is chosen by URL because the tests
// open the popup as a normal tab.
async function targetTab(): Promise<Tab | undefined> {
  if (import.meta.env.WXT_SMOKE === '1') {
    const target = new URLSearchParams(location.search).get('target');
    if (target) return (await browser.tabs.query({ url: target }))[0];
  }
  return (await browser.tabs.query({ active: true, currentWindow: true }))[0];
}

function send<T extends MqxRequest>(tabId: number, request: T): Promise<ReplyMap[T['type']]> {
  return browser.tabs.sendMessage(tabId, request) as Promise<ReplyMap[T['type']]>;
}

function answersKey(tab: Tab): string {
  const url = new URL(tab.url ?? 'about:blank');
  return `answers:${url.origin}:${url.searchParams.get('attempt') ?? ''}`;
}

function renderFill(reply: FillReply, applying: boolean): void {
  if (!reply.ok) {
    ui.fillResult.textContent = 'Esta pestaña ya no muestra un intento de cuestionario.';
    setList(ui.fillMessages, []);
    return;
  }
  const messages = [
    ...reply.parseErrors.map(describeLineError),
    ...reply.plan.issues.map(describeIssue),
    ...(reply.report?.failed.map(describeFailure) ?? []),
  ];
  if (applying && reply.report) {
    const applied = reply.report.applied;
    ui.fillResult.textContent =
      applied.length > 0
        ? `Aplicadas en esta página: ${applied.join(', ')}.`
        : 'No se aplicó ninguna respuesta en esta página.';
  } else {
    const numbers = reply.plan.steps.map((s) => s.number);
    ui.fillResult.textContent =
      numbers.length > 0
        ? `Se pueden aplicar en esta página: ${numbers.join(', ')}.`
        : 'Ninguna respuesta se puede aplicar en esta página.';
  }
  setList(ui.fillMessages, messages);
}

async function exportQuiz(tabId: number): Promise<void> {
  ui.exportBtn.disabled = true;
  ui.exportResult.textContent = 'Exportando…';
  setList(ui.exportWarnings, []);
  try {
    const reply = await send(tabId, {
      type: 'mqx:export',
      detailed: ui.detailed.checked,
      generatorVersion: browser.runtime.getManifest().version,
      exportedAt: new Date().toISOString(),
    });
    if (!reply.ok) {
      ui.exportResult.textContent =
        reply.error === 'login'
          ? 'Tu sesión de Moodle caducó.'
          : 'No se pudo exportar el cuestionario.';
      return;
    }
    const result = await download(reply.fileName, reply.zipBase64, await android);
    ui.exportResult.textContent = describeDownload(result, reply.questions, reply.fileName);
    // Without a ZIP there is nothing to warn about.
    if (result !== 'interrupted') setList(ui.exportWarnings, reply.warnings.map(describeWarning));
  } catch {
    ui.exportResult.textContent = 'No se pudo exportar el cuestionario.';
  } finally {
    ui.exportBtn.disabled = false;
  }
}

async function main(): Promise<void> {
  const tab = await targetTab();
  const tabId = tab?.id;
  if (tab === undefined || tabId === undefined) {
    ui.status.textContent = 'No hay una pestaña activa.';
    return;
  }
  let status: ReplyMap['mqx:status'];
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ['/moodle.js'] });
    // On some browser pages (about:support) Firefox reports the injection as
    // done without doing it: what fails is the first message.
    status = await send(tabId, { type: 'mqx:status' });
  } catch {
    ui.status.textContent =
      'Abre un intento (…/mod/quiz/attempt.php) o su revisión (…/mod/quiz/review.php) y vuelve a pulsar el icono.';
    return;
  }

  if (status.kind === 'login') {
    ui.status.textContent = 'Tu sesión de Moodle caducó. Inicia sesión y vuelve a abrir el intento.';
    return;
  }
  if (status.kind === 'not-attempt') {
    ui.status.textContent =
      'Esta pestaña no es un intento de cuestionario de Moodle (…/mod/quiz/attempt.php) ni su revisión (…/mod/quiz/review.php).';
    return;
  }

  ui.exportSection.hidden = false;
  ui.exportBtn.addEventListener('click', () => void exportQuiz(tabId));
  if (status.kind === 'review') {
    // In the review there is nothing to fill in: it is only exported.
    ui.status.textContent = `Revisión: ${status.title} · ${status.total} preguntas`;
    return;
  }

  const paging =
    status.pages.length > 1
      ? `Página ${status.currentPage + 1} de ${status.pages.length}`
      : 'Una sola página';
  const sequential =
    status.mode === 'sequential' && status.pages.length > 1
      ? ' · navegación secuencial: sólo se exporta esta página'
      : '';
  ui.status.textContent = `${status.title} — ${paging} · ${status.onPage.length} de ${status.total} preguntas aquí${sequential}`;
  ui.fillSection.hidden = false;

  const key = answersKey(tab);
  const saved = await browser.storage.session.get(key);
  if (typeof saved[key] === 'string') ui.answers.value = saved[key];
  ui.answers.addEventListener('input', () => {
    void browser.storage.session.set({ [key]: ui.answers.value });
  });

  const fill = async (applying: boolean): Promise<void> => {
    ui.previewBtn.disabled = true;
    ui.applyBtn.disabled = true;
    try {
      const answers = ui.answers.value;
      await browser.storage.session.set({ [key]: answers });
      const reply = await send(tabId, applying ? { type: 'mqx:apply', answers } : { type: 'mqx:preview', answers });
      renderFill(reply, applying);
    } catch {
      ui.fillResult.textContent = 'No se pudo comunicar con la pestaña. Recarga la página y vuelve a intentarlo.';
    } finally {
      // Firefox limits the popup to 600 px in height: without this the result may
      // end up below the visible part, as if the button had done nothing.
      ui.fillResult.scrollIntoView({ block: 'start' });
      ui.previewBtn.disabled = false;
      ui.applyBtn.disabled = false;
    }
  };
  ui.previewBtn.addEventListener('click', () => void fill(false));
  ui.applyBtn.addEventListener('click', () => void fill(true));
}

void main();
