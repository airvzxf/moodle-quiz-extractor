// Requisitos de AMO y Chrome Web Store que se pueden comprobar sin publicar.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { renderMarkdown } from '@/export/markdown';
import { collectQuiz } from '@/moodle/collect';
import { parseAttemptPage } from '@/moodle/parse-page';
import config, { SOURCES_ZIP } from '../../wxt.config';
import { FIXTURE_URL, htmlDocument, loadFixture } from '../helpers';

const read = (...path: string[]) => readFileSync(join(process.cwd(), ...path), 'utf8');
type Messages = Record<string, { message: string }>;
const LOCALES = ['es', 'en'] as const;
const messages = Object.fromEntries(
  LOCALES.map((locale) => [locale, JSON.parse(read('public', '_locales', locale, 'messages.json')) as Messages]),
) as Record<(typeof LOCALES)[number], Messages>;

/** Ancho, alto y tipo de color de un PNG, de su cabecera IHDR. */
const RGB = 2;
const RGBA = 6;
function png(...path: string[]): [number, number, number] {
  const bytes = readFileSync(join(process.cwd(), ...path));
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]!];
}
/** Primer bloque ```text que sigue a un título «## …». */
function block(markdown: string, heading: string): string {
  const text = markdown.split(`## ${heading}\n`)[1]?.split('```text\n')[1]?.split('\n```')[0];
  if (!text) throw new Error(`Falta el bloque de «${heading}»`);
  return text;
}

describe('requisitos de tienda', () => {
  it.each([16, 32, 48, 96, 128])('hay un icono de %i px con fondo transparente', (size) => {
    expect(png('public', 'icon', `${size}.png`)).toEqual([size, size, RGBA]);
  });

  it('las capturas miden 1280×800 (de 1 a 5) y el mosaico 440×280, sin transparencia', () => {
    const shots = readdirSync(join(process.cwd(), 'store', 'images')).filter((f) => f.startsWith('captura-'));
    expect(shots.length).toBeGreaterThanOrEqual(1);
    expect(shots.length).toBeLessThanOrEqual(5);
    for (const shot of shots) {
      expect(png('store', 'images', shot)).toEqual([1280, 800, RGB]);
      for (const locale of LOCALES) expect(read('store', `ficha-${locale}.md`)).toContain(shot);
    }
    expect(png('store', 'images', 'mosaico-440x280.png')).toEqual([440, 280, RGB]);
  });

  it('el manifiesto toma sus textos de _locales y los idiomas tienen las mismas claves', () => {
    const manifest = config.manifest as Record<string, unknown>;
    expect(manifest).toMatchObject({ default_locale: 'en', name: '__MSG_extName__', description: '__MSG_extDescription__' });
    expect(Object.keys(messages.en)).toEqual(Object.keys(messages.es));
  });

  it('el popup y la firma del Markdown exportado llevan el nombre del manifiesto', async () => {
    const popup = htmlDocument(read('src', 'entrypoints', 'popup', 'index.html'));
    const url = FIXTURE_URL['ddoo-01'];
    const doc = await collectQuiz(parseAttemptPage(loadFixture('ddoo-01'), url), url, vi.fn());
    const markdown = renderMarkdown(doc, { detailed: false, generatorVersion: '1.2.3', exportedAt: 'hoy', imagePaths: new Map() });
    for (const locale of LOCALES) {
      const name = messages[locale].extName!.message;
      expect(popup.title).toBe(name);
      expect(popup.querySelector('h1')?.textContent).toBe(name);
      expect(markdown.endsWith(`\n> Generado por ${name} v1.2.3 — hoy\n`)).toBe(true);
    }
  });

  describe.each(LOCALES)('ficha «%s»', (locale) => {
    const listing = read('store', `ficha-${locale}.md`);
    const name = messages[locale].extName!.message;

    it('el nombre es el del manifiesto y no usa la marca Moodle', () => {
      expect(block(listing, 'Nombre')).toBe(name);
      expect(name).not.toMatch(/moodle/i);
    });

    it('la descripción del manifiesto cabe en 132 caracteres y el resumen de AMO en 250', () => {
      expect(messages[locale].extDescription!.message.length).toBeLessThanOrEqual(132);
      expect(block(listing, 'Resumen').length).toBeLessThanOrEqual(250);
    });

    it('dice que no es oficial y no repite «Moodle» más de 5 veces', () => {
      const description = block(listing, 'Descripción');
      expect(description).toMatch(/no oficial|unofficial/i);
      expect(messages[locale].extDescription!.message).toMatch(/no oficial|unofficial/i);
      expect(description.match(/moodle/gi)!.length).toBeLessThanOrEqual(5);
    });
  });

  it('la ficha inglesa avisa de que la interfaz está en español', () => {
    const listing = read('store', 'ficha-en.md');
    for (const text of [messages.en.extDescription!.message, block(listing, 'Resumen'), block(listing, 'Descripción')]) {
      expect(text).toMatch(/interface.*in Spanish/i);
    }
  });

  it('cada permiso del manifiesto tiene su justificación', () => {
    const form = read('store', 'README.md');
    for (const permission of (config.manifest as { permissions: string[] }).permissions) {
      expect(form).toMatch(new RegExp(`^\`${permission}\`\\n\\n\`\`\`text\\n.+`, 'm'));
    }
  });

  it('the test instructions fit in the 500 characters of the Chrome Web Store', () => {
    const [, instructions] = /^\*\*Test instructions\*\*[^]*?```text\n([^]+?)\n```$/m.exec(read('store', 'README.md'))!;
    expect(instructions!.length).toBeLessThanOrEqual(500);
  });

  it('el README da a quien revisa la misma versión de pnpm que usa el proyecto', () => {
    const { packageManager } = JSON.parse(read('package.json')) as { packageManager: string };
    const versions = new Set(read('README.md').match(/pnpm@[\d.]+/g));
    expect([...versions]).toEqual([packageManager]);
  });

  it('el ZIP de fuentes es una lista cerrada, sin pruebas ni HTML de Moodle', () => {
    expect((config.zip as { includeSources: string[] }).includeSources).toBe(SOURCES_ZIP);
    expect(SOURCES_ZIP.filter((p) => p.includes('*'))).toEqual(['src/**', 'public/**']);
  });
});
