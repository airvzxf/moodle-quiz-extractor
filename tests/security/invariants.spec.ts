// Security invariants checked on the source code and the configuration.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import config, { MANIFEST_PERMISSIONS } from '../../wxt.config';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });
}
const SOURCES = sourceFiles(join(process.cwd(), 'src')).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

describe('security invariants', () => {
  it.each([
    ['submit forms', /\.submit\s*\(|requestSubmit/],
    ['call processattempt.php or finishattempt', /processattempt|finishattempt/],
    ['use storage.sync or storage.local', /storage\.(sync|local)/],
    ['write unescaped HTML', /\.innerHTML|\.outerHTML\s*=|insertAdjacentHTML|document\.write/],
    ['evaluate code', /\beval\s*\(|new Function\s*\(/],
    ['ask for access to all sites', /<all_urls>/],
  ])('the code can never %s', (_what, pattern) => {
    const offenders = SOURCES.filter((f) => pattern.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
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
