// What each element of the popup says, kept as a function of the catalog and not as
// a finished text: this way a change of language rewrites everything that is on
// the screen without asking the tab again.
import { messagesFor, type Locale, type Messages } from '@/i18n/locale';

export type Text = (t: Messages) => string;

const texts = new Map<Element, Text>();
let catalog = messagesFor('en');

/** `node` says `text` from now on, in whatever language the popup is. */
export function show(node: Element, text: Text): void {
  texts.set(node, text);
  node.textContent = text(catalog);
}

export function showList(list: Element, items: Text[]): void {
  for (const old of list.children) texts.delete(old);
  list.replaceChildren(
    ...items.map((text) => {
      const li = document.createElement('li');
      show(li, text);
      return li;
    }),
  );
}

/** The elements of index.html with `data-text` take the text of `page` with that key. */
export function showPageTexts(): void {
  for (const node of document.querySelectorAll<HTMLElement>('[data-text]')) {
    const key = node.dataset.text as keyof Messages['page'];
    show(node, (t) => t.page[key]);
  }
}

export function setLanguage(locale: Locale): void {
  catalog = messagesFor(locale);
  document.documentElement.lang = locale;
  for (const [node, text] of texts) node.textContent = text(catalog);
}
