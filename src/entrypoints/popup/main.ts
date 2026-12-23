// Popup: "dumb" interface. It injects the script into the tab, asks it for things
// with messages and draws the replies. It also finds out the language: the texts
// come from i18n/ and from shared/messages.ts, and texts.ts puts them on the screen.
import { detectLocale, isLocale, type Locale } from '@/i18n/locale';
import { readPreference, savePreference } from '@/i18n/preference';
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
import { setLanguage, show, showList, showPageTexts, type Text } from './texts';

type Tab = Browser.tabs.Tab;

const android = isAndroid();

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} does not exist in popup.html`);
  return node as T;
}

const ui = {
  language: el<HTMLSelectElement>('language'),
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

/** If the browser does not say its language, English. */
function browserLocale(): Locale {
  try {
    return detectLocale(browser.i18n.getUILanguage());
  } catch {
    return 'en';
  }
}

let locale: Locale = 'en';

/** null = automatic. */
function useLanguage(choice: Locale | null): void {
  locale = choice ?? browserLocale();
  setLanguage(locale);
}

async function startLanguage(): Promise<void> {
  showPageTexts();
  show(ui.status, (t) => t.status.reading);
  useLanguage(null);
  let chosen = false;
  ui.language.addEventListener('change', () => {
    chosen = true;
    const { value } = ui.language;
    const choice = isLocale(value) ? value : null;
    useLanguage(choice);
    void savePreference(choice);
  });
  const saved = await readPreference();
  // If the storage is so slow that the person has already used the selector, what they
  // chose wins, also if they went back to automatic.
  if (saved !== null && !chosen) {
    ui.language.value = saved;
    useLanguage(saved);
  }
  // Until here style.css hides the popup, so that it is never seen in another language.
  document.documentElement.classList.add('ready');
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
    show(ui.fillResult, (t) => t.fill.noAttempt);
    showList(ui.fillMessages, []);
    return;
  }
  const messages: Text[] = [
    ...reply.parseErrors.map((e): Text => (t) => describeLineError(e, t)),
    ...reply.plan.issues.map((i): Text => (t) => describeIssue(i, t)),
    ...(reply.report?.failed ?? []).map((f): Text => (t) => describeFailure(f, t)),
  ];
  if (applying && reply.report) {
    const applied = reply.report.applied;
    show(ui.fillResult, (t) => (applied.length > 0 ? t.fill.applied(applied) : t.fill.noneApplied));
  } else {
    const numbers = reply.plan.steps.map((s) => s.number);
    show(ui.fillResult, (t) => (numbers.length > 0 ? t.fill.applicable(numbers) : t.fill.noneApplicable));
  }
  showList(ui.fillMessages, messages);
}

async function exportQuiz(tabId: number): Promise<void> {
  ui.exportBtn.disabled = true;
  show(ui.exportResult, (t) => t.export.working);
  showList(ui.exportWarnings, []);
  try {
    const reply = await send(tabId, {
      type: 'mqx:export',
      detailed: ui.detailed.checked,
      generatorVersion: browser.runtime.getManifest().version,
      exportedAt: new Date().toISOString(),
      locale,
    });
    if (!reply.ok) {
      const expired = reply.error === 'login';
      show(ui.exportResult, (t) => (expired ? t.export.login : t.export.failed));
      return;
    }
    const result = await download(reply.fileName, reply.zipBase64, await android);
    show(ui.exportResult, (t) => describeDownload(result, reply.questions, reply.fileName, t));
    // Without a ZIP there is nothing to warn about.
    if (result !== 'interrupted') {
      showList(ui.exportWarnings, reply.warnings.map((w): Text => (t) => describeWarning(w, t)));
    }
  } catch {
    show(ui.exportResult, (t) => t.export.failed);
  } finally {
    ui.exportBtn.disabled = false;
  }
}

async function main(): Promise<void> {
  const tab = await targetTab();
  const tabId = tab?.id;
  if (tab === undefined || tabId === undefined) {
    show(ui.status, (t) => t.status.noTab);
    return;
  }
  let status: ReplyMap['mqx:status'];
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ['/moodle.js'] });
    // On some browser pages (about:support) Firefox reports the injection as
    // done without doing it: what fails is the first message.
    status = await send(tabId, { type: 'mqx:status' });
  } catch {
    show(ui.status, (t) => t.status.noAccess);
    return;
  }

  if (status.kind === 'login') {
    show(ui.status, (t) => t.status.login);
    return;
  }
  if (status.kind === 'not-attempt') {
    show(ui.status, (t) => t.status.notAttempt);
    return;
  }

  ui.exportSection.hidden = false;
  ui.exportBtn.addEventListener('click', () => void exportQuiz(tabId));
  if (status.kind === 'review') {
    // In the review there is nothing to fill in: it is only exported.
    const { title, total } = status;
    show(ui.status, (t) => t.status.review(title || t.untitled, total));
    return;
  }

  const { title, currentPage, onPage, total } = status;
  const pages = status.pages.length;
  const sequential = status.mode === 'sequential' && pages > 1;
  show(ui.status, (t) => {
    const paging = pages > 1 ? t.status.page(currentPage + 1, pages) : t.status.singlePage;
    const base = t.status.attempt(title || t.untitled, paging, onPage.length, total);
    return sequential ? base + t.status.sequential : base;
  });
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
      show(ui.fillResult, (t) => t.fill.noReply);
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

void startLanguage();
void main();
