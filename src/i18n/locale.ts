// Languages of the extension. Pure: it asks the browser for nothing. The popup
// finds out the language and passes it to whoever writes a text.
import { en, type Messages } from './en';
import { es } from './es';

export type { Messages };
export type Locale = 'en' | 'es';

const CATALOGS: Record<Locale, Messages> = { en, es };

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'es';
}

/**
 * Language for a browser whose interface is in `tag` ("es", "es-MX", "es_419",
 * "ES-es"…): Spanish from any country, and English otherwise, also without an answer.
 */
export function detectLocale(tag: string | null | undefined): Locale {
  return /^es(?![a-z0-9])/i.test(tag?.trim() ?? '') ? 'es' : 'en';
}

export function messagesFor(locale: Locale): Messages {
  return CATALOGS[locale];
}
