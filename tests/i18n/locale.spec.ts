import { describe, expect, it } from 'vitest';
import { en } from '@/i18n/en';
import { es } from '@/i18n/es';
import { detectLocale, isLocale, messagesFor } from '@/i18n/locale';

describe('detectLocale', () => {
  it.each(['es', 'ES', 'es-MX', 'es-419', 'es_419', 'es_MX', 'ES-es', 'es-Latn-MX', ' es-AR '])('"%s" is Spanish', (tag) => {
    expect(detectLocale(tag)).toBe('es');
  });

  it.each([
    'en', 'en-US', 'en_GB', 'EN', 'pt-BR', 'fr', 'ca', 'gl', 'eu', 'zh-Hans-CN',
    // They start like "es" or carry it in another place.
    'est', 'eso-001', 'et', 'en-ES', 'ca-ES', 'x-es', '-es',
    'C', '*', '', ' ', undefined, null,
  ])('"%s" is English', (tag) => {
    expect(detectLocale(tag)).toBe('en');
  });
});

describe('languages', () => {
  it('only "en" and "es" are languages of the extension', () => {
    expect(['en', 'es'].every(isLocale)).toBe(true);
    for (const value of ['auto', 'EN', 'es-MX', '', null, undefined, 0, {}, ['es']]) expect(isLocale(value)).toBe(false);
  });

  it('each language has its catalog', () => {
    expect(messagesFor('en')).toBe(en);
    expect(messagesFor('es')).toBe(es);
  });
});
