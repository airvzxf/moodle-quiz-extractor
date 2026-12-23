// The language that the person chose in the popup, and nothing else. It is the
// only thing that the extension writes to disk and the only module that does it
// (PRIVACY.md; tests/security/invariants.spec.ts). It stays on this computer: the
// storage that the browser syncs would send it to the account of the person.
import { isLocale, type Locale } from './locale';

const KEY = 'language';

/** null = automatic: nothing saved, a value that is not a language, or storage that fails. */
export async function readPreference(): Promise<Locale | null> {
  try {
    const { [KEY]: saved } = await browser.storage.local.get(KEY);
    return isLocale(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** null = automatic: it erases what was saved. If it fails, the choice lasts as long as the popup. */
export async function savePreference(choice: Locale | null): Promise<void> {
  try {
    if (choice === null) await browser.storage.local.remove(KEY);
    else await browser.storage.local.set({ [KEY]: choice });
  } catch {
    // The popup is already in the chosen language: there is nothing to undo or to report.
  }
}
