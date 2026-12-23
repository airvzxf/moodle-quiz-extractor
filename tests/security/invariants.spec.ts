// Security invariants checked on the source code and the configuration.
import { describe, expect, it } from 'vitest';
import config, { MANIFEST_PERMISSIONS } from '../../wxt.config';
import { SOURCES, withoutComments } from '../helpers';

/** The only module that writes to disk: the language chosen by the person (PRIVACY.md). */
const PREFERENCE = 'src/i18n/preference.ts';

/**
 * Lines of `path` that use a storage in a way that is not allowed there. It takes
 * the allowed uses out and looks for the word in what is left, so the other ways of
 * writing it (`storage['local']`, `const { local } = browser.storage`) count too.
 */
function forbiddenStorage(path: string, code: string): string[] {
  const allowed =
    path === PREFERENCE
      ? /\bbrowser\.storage\.local\.(get\(KEY\)|remove\(KEY\)|set\(\{ \[KEY\]: \w+ \}\))/g
      : /\bbrowser\.storage\.session\.(get|set)\(/g;
  return code.replace(allowed, '').split('\n').filter((line) => /storage/i.test(line)).map((line) => `${path}: ${line.trim()}`);
}

describe('security invariants', () => {
  it.each([
    ['submit forms', /\.submit\s*\(|requestSubmit/],
    ['call processattempt.php or finishattempt', /processattempt|finishattempt/],
    ['use the storage that is synced or managed', /storage\.(sync|managed)/],
    ['write unescaped HTML', /\.innerHTML|\.outerHTML\s*=|insertAdjacentHTML|document\.write/],
    ['evaluate code', /\beval\s*\(|new Function\s*\(/],
    ['ask for access to all sites', /<all_urls>/],
  ])('the code can never %s', (_what, pattern) => {
    const offenders = SOURCES.filter((f) => pattern.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it('writes to disk only the chosen language, from a single module', () => {
    expect(SOURCES.flatMap(({ path, text }) => forbiddenStorage(path, withoutComments(text)))).toEqual([]);
    const preference = SOURCES.find(({ path }) => path === PREFERENCE)!.text;
    expect(preference.match(/\bKEY\s*=.*/g)).toEqual(["KEY = 'language';"]);
  });

  it.each([
    ['src/entrypoints/popup/main.ts', 'await browser.storage.local.get(KEY);'],
    ['src/entrypoints/popup/main.ts', "browser.storage['local'].set({ a: 1 });"],
    ['src/content/handler.ts', 'const { local } = browser.storage;'],
    ['src/content/handler.ts', "localStorage.setItem('a', '1');"],
    [PREFERENCE, 'await browser.storage.local.get(null);'],
    [PREFERENCE, "await browser.storage.local.set({ [KEY]: choice, answers: '1. a' });"],
    [PREFERENCE, 'await browser.storage.local.set({ other: choice });'],
    [PREFERENCE, 'await browser.storage.local.clear();'],
    [PREFERENCE, 'const { local } = browser.storage;'],
    [PREFERENCE, 'await browser.storage.session.set({ [KEY]: choice });'],
    [PREFERENCE, 'await browser.storage.sync.set({ [KEY]: choice });'],
  ])('that check bites: in %s it does not accept: %s', (path, line) => {
    expect(forbiddenStorage(path, line)).toHaveLength(1);
  });

  it('only the popup finds out the language: the script of the tab receives it', () => {
    const users = SOURCES.filter(({ text }) => /getUILanguage|navigator\.language|i18n\/preference/.test(withoutComments(text)));
    expect(users.map(({ path }) => path)).toEqual(['src/entrypoints/popup/main.ts']);
  });

  it('the manifest asks only for activeTab, scripting, storage and downloads, without host_permissions', () => {
    expect([...MANIFEST_PERMISSIONS].sort()).toEqual(['activeTab', 'downloads', 'scripting', 'storage']);
    const manifest = config.manifest as Record<string, unknown>;
    expect(manifest.permissions).toBe(MANIFEST_PERMISSIONS);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.optional_host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
  });

  it('Firefox declares that it collects no data', () => {
    const manifest = config.manifest as { browser_specific_settings: { gecko: Record<string, unknown> } };
    expect(manifest.browser_specific_settings.gecko.data_collection_permissions).toEqual({ required: ['none'] });
  });
});
