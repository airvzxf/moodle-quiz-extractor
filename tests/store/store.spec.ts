// Requirements of AMO and the Chrome Web Store that can be checked without publishing.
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

/** Width, height and color type of a PNG, from its IHDR header. */
const RGB = 2;
const RGBA = 6;
function png(...path: string[]): [number, number, number] {
  const bytes = readFileSync(join(process.cwd(), ...path));
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[25]!];
}
/** First ```text block after a heading "## …". */
function block(markdown: string, heading: string): string {
  const text = markdown.split(`## ${heading}\n`)[1]?.split('```text\n')[1]?.split('\n```')[0];
  if (!text) throw new Error(`The block of "${heading}" is missing`);
  return text;
}

describe('store requirements', () => {
  it.each([16, 32, 48, 96, 128])('there is an icon of %i px with a transparent background', (size) => {
    expect(png('public', 'icon', `${size}.png`)).toEqual([size, size, RGBA]);
  });

  it('the screenshots are 1280×800 (from 1 to 5) and the promo tile 440×280, without transparency', () => {
    const shots = readdirSync(join(process.cwd(), 'store', 'images')).filter((f) => f.startsWith('screenshot-'));
    expect(shots.length).toBeGreaterThanOrEqual(1);
    expect(shots.length).toBeLessThanOrEqual(5);
    for (const shot of shots) {
      expect(png('store', 'images', shot)).toEqual([1280, 800, RGB]);
      for (const locale of LOCALES) expect(read('store', `listing-${locale}.md`)).toContain(shot);
    }
    expect(png('store', 'images', 'promo-tile-440x280.png')).toEqual([440, 280, RGB]);
  });

  it('the manifest takes its texts from _locales and the languages have the same keys', () => {
    const manifest = config.manifest as Record<string, unknown>;
    expect(manifest).toMatchObject({ default_locale: 'en', name: '__MSG_extName__', description: '__MSG_extDescription__' });
    expect(Object.keys(messages.en)).toEqual(Object.keys(messages.es));
  });

  it('the popup and the signature of the exported Markdown have the name of the manifest', async () => {
    const popup = htmlDocument(read('src', 'entrypoints', 'popup', 'index.html'));
    const url = FIXTURE_URL['ddoo-01'];
    const doc = await collectQuiz(parseAttemptPage(loadFixture('ddoo-01'), url), url, vi.fn());
    const markdown = renderMarkdown(doc, { detailed: false, generatorVersion: '1.2.3', exportedAt: 'today', imagePaths: new Map() });
    for (const locale of LOCALES) {
      const name = messages[locale].extName!.message;
      expect(popup.title).toBe(name);
      expect(popup.querySelector('h1')?.textContent).toBe(name);
      expect(markdown.endsWith(`\n> Generado por ${name} v1.2.3 — today\n`)).toBe(true);
    }
  });

  describe.each(LOCALES)('listing "%s"', (locale) => {
    const listing = read('store', `listing-${locale}.md`);
    const name = messages[locale].extName!.message;

    it('the name is the one of the manifest and does not use the trademark Moodle', () => {
      expect(block(listing, 'Name')).toBe(name);
      expect(name).not.toMatch(/moodle/i);
    });

    it('the description of the manifest fits in 132 characters and the AMO summary in 250', () => {
      expect(messages[locale].extDescription!.message.length).toBeLessThanOrEqual(132);
      expect(block(listing, 'Summary').length).toBeLessThanOrEqual(250);
    });

    it('says that it is not official and does not repeat "Moodle" more than 5 times', () => {
      const description = block(listing, 'Description');
      expect(description).toMatch(/no oficial|unofficial/i);
      expect(messages[locale].extDescription!.message).toMatch(/no oficial|unofficial/i);
      expect(description.match(/moodle/gi)!.length).toBeLessThanOrEqual(5);
    });
  });

  it('the English listing warns that the interface is in Spanish', () => {
    const listing = read('store', 'listing-en.md');
    for (const text of [messages.en.extDescription!.message, block(listing, 'Summary'), block(listing, 'Description')]) {
      expect(text).toMatch(/interface.*in Spanish/i);
    }
  });

  it('each permission of the manifest has its justification', () => {
    const form = read('store', 'README.md');
    for (const permission of (config.manifest as { permissions: string[] }).permissions) {
      expect(form).toMatch(new RegExp(`^\`${permission}\`\\n\\n\`\`\`text\\n.+`, 'm'));
    }
  });

  it('the test instructions fit in the 500 characters of the Chrome Web Store', () => {
    const [, instructions] = /^\*\*Test instructions\*\*[^]*?```text\n([^]+?)\n```$/m.exec(read('store', 'README.md'))!;
    expect(instructions!.length).toBeLessThanOrEqual(500);
  });

  it('the README gives the reviewer the same pnpm version that the project uses', () => {
    const { packageManager } = JSON.parse(read('package.json')) as { packageManager: string };
    const versions = new Set(read('README.md').match(/pnpm@[\d.]+/g));
    expect([...versions]).toEqual([packageManager]);
  });

  it('the source ZIP is a closed list, without tests or Moodle HTML', () => {
    expect((config.zip as { includeSources: string[] }).includeSources).toBe(SOURCES_ZIP);
    expect(SOURCES_ZIP.filter((p) => p.includes('*'))).toEqual(['src/**', 'public/**']);
  });
});
