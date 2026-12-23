// @vitest-environment node
// tools/release/submit-amo.sh with a fake pnpm first in PATH, which saves its
// arguments and a copy of the metadata, and prints the result of the validation
// like wxt submit: AMO is never called here.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import config from '../../wxt.config';

const SCRIPT = resolve('tools/release/submit-amo.sh');
const NOTES = readFileSync(resolve('store/amo-reviewer-notes.txt'), 'utf8');
const KEYS = { FIREFOX_JWT_ISSUER: 'test-issuer', FIREFOX_JWT_SECRET: 'test-secret' };
const FAKE_PNPM = `#!/usr/bin/env bash
printf '%s\\n' "$@" >"$OUT/args"
while [ $# -gt 0 ]; do
  if [ "$1" = --firefox-amo-metadata-file ]; then cp "$2" "$OUT/amo.json"; fi
  shift
done
printf '%s\\n' "$PNPM_OUTPUT"
exit "$PNPM_STATUS"
`;
/** The line of publish-browser-extension 6.2.0, with its color codes. */
const validation = (errors: string) => `\x1b[2m  → [firefox] Validation results: ${errors}, 2 warnings, 0 notices\x1b[0m`;
const VALID = validation('0 errors');

let dir = '';
let zips = '';

function submit(tag: string, { folder = zips, env = {} }: { folder?: string; env?: NodeJS.ProcessEnv } = {}) {
  const out = mkdtempSync(join(dir, 'out-'));
  const { status, stdout, stderr } = spawnSync(SCRIPT, [tag, folder], {
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, OUT: out, PNPM_STATUS: '0', PNPM_OUTPUT: VALID, ...KEYS, ...env },
    encoding: 'utf8',
  });
  const read = (file: string) => (existsSync(join(out, file)) ? readFileSync(join(out, file), 'utf8') : '');
  return { status, stdout, stderr, args: read('args').split('\n').slice(0, -1), metadata: read('amo.json') };
}
function expectRejected(result: ReturnType<typeof submit>, reason: string) {
  expect(result.stderr).toContain(reason);
  expect(result.stdout).toBe('');
  expect(result.args).toEqual([]);
  expect(result.status).toBe(1);
}
function folderWith(...names: string[]): string {
  const folder = mkdtempSync(join(dir, 'the zips-'));
  for (const name of names) writeFileSync(join(folder, name), '');
  return folder;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mqx-amo-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'pnpm'), FAKE_PNPM, { mode: 0o755 });
  zips = folderWith('quiztractor-1.2.3-firefox.zip', 'quiztractor-1.2.3-sources.zip');
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('submit-amo.sh', () => {
  it.each([
    ['v1.2.3', [], 'was submitted to AMO'],
    ['v1.2.3-rc.1', ['--firefox-skip-submit-review'], 'no version was created'],
  ])('with %s calls wxt submit with the ZIPs of 1.2.3 and %j', (tag, extra, message) => {
    const { status, stdout, stderr, args } = submit(tag);
    expect(stderr).toBe('');
    expect(stdout).toContain(`${VALID}\n`);
    expect(stdout).toContain(message);
    expect(status).toBe(0);
    const metadataFile = args[args.indexOf('--firefox-amo-metadata-file') + 1]!;
    // The id of the manifest: with another one, AMO would look for a different listing.
    const { gecko } = (config.manifest as { browser_specific_settings: { gecko: { id: string } } }).browser_specific_settings;
    expect(args).toEqual([
      ...['exec', 'wxt', 'submit'],
      ...['--firefox-zip', join(zips, 'quiztractor-1.2.3-firefox.zip')],
      ...['--firefox-sources-zip', join(zips, 'quiztractor-1.2.3-sources.zip')],
      ...['--firefox-extension-id', gecko.id],
      ...['--firefox-channel', 'listed'],
      ...['--firefox-amo-metadata-file', metadataFile],
      ...extra,
    ]);
    expect(existsSync(metadataFile)).toBe(false);
  });

  it.each(['v1.2.3', 'v1.2.3-rc.1'])('with %s sends the notes of the version and nothing of the listing', (tag) => {
    const metadata = JSON.parse(submit(tag).metadata);
    const url = `https://github.com/airvzxf/quiztractor/releases/tag/${tag}`;
    const spanish = `Notas de la versión (en inglés): ${url}`;
    const release_notes = {
      'en-US': `Release notes: ${url}`,
      'es-ES': spanish,
      'es-MX': spanish,
      'es-AR': spanish,
      'es-CL': spanish,
    };
    expect(metadata).toEqual({ version: { approval_notes: NOTES, release_notes } });
    // AMO limit for each text.
    for (const text of [NOTES, ...Object.values(release_notes)]) expect(text.length).toBeLessThanOrEqual(3000);
  });

  it.each(['0', '1'])('does not show the keys (pnpm exits with %s)', (PNPM_STATUS) => {
    const { args, metadata, stdout, stderr } = submit('v1.2.3', { env: { PNPM_STATUS } });
    expect(args).not.toEqual([]);
    for (const key of Object.values(KEYS)) expect([...args, metadata, stdout, stderr].join('\n')).not.toContain(key);
  });

  it.each(['v1.2.3', 'v1.2.3-rc.1'])('with %s fails if wxt submit fails', (tag) => {
    const { status, stdout } = submit(tag, { env: { PNPM_STATUS: '3' } });
    expect(stdout).toBe(`${VALID}\n`);
    expect(status).toBe(3);
  });

  it.each([
    ['1 error', validation('1 error')],
    ['3 errors', validation('3 errors')],
    ['10 errors', validation('10 errors')],
    ['the line missing', 'something else'],
  ])('a rehearsal fails with %s, even if wxt submit exits with 0', (_what, PNPM_OUTPUT) => {
    const { status, stdout, stderr } = submit('v1.2.3-rc.1', { env: { PNPM_OUTPUT } });
    expect(stdout).toBe(`${PNPM_OUTPUT}\n`);
    expect(stderr).toContain('Validation results: 0 errors,');
    expect(status).toBe(1);
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3-beta', 'v1.2.3foo', 'v01.2.3', 'v1.2.3-rc.0', 'v1.2.3\nv1.2.3', '$(id)'])(
    'rejects the form %j',
    (tag) => expectRejected(submit(tag), 'does not have the form'),
  );

  it.each([
    ['firefox', 'sources'],
    ['sources', 'firefox'],
  ])('rejects a folder without the ZIP "%s"', (missing, present) => {
    const folder = folderWith(`quiztractor-1.2.3-${present}.zip`);
    expectRejected(submit('v1.2.3', { folder }), `quiztractor-1.2.3-${missing}.zip`);
  });

  it.each(Object.keys(KEYS))('rejects the submission without %s', (name) => {
    expectRejected(submit('v1.2.3', { env: { [name]: undefined } }), name);
    // A secret that does not exist arrives as an empty text.
    expectRejected(submit('v1.2.3', { env: { [name]: '' } }), name);
  });
});
