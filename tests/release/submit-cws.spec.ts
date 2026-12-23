// @vitest-environment node
// tools/release/submit-cws.sh with a fake pnpm first in PATH, which saves its
// arguments: the Chrome Web Store is never called here.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve('tools/release/submit-cws.sh');
const EXTENSION_ID = 'fjommcoibagimcmfnbbjloibfabcbhpc';
const LOGIN = { CHROME_PUBLISHER_ID: 'test-publisher', CHROME_SERVICE_ACCOUNT_ACCESS_TOKEN: 'test-token' };
const FAKE_PNPM = `#!/usr/bin/env bash
printf '%s\\n' "$@" >"$OUT/args"
echo 'output of wxt submit'
exit "$PNPM_STATUS"
`;

let dir = '';
let zips = '';

function submit(tag: string, { folder = zips, env = {} }: { folder?: string; env?: NodeJS.ProcessEnv } = {}) {
  const out = mkdtempSync(join(dir, 'out-'));
  const { status, stdout, stderr } = spawnSync(SCRIPT, [tag, folder], {
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, OUT: out, PNPM_STATUS: '0', ...LOGIN, ...env },
    encoding: 'utf8',
  });
  const args = existsSync(join(out, 'args')) ? readFileSync(join(out, 'args'), 'utf8').split('\n').slice(0, -1) : [];
  return { status, stdout, stderr, args };
}
function expectRejected(result: ReturnType<typeof submit>, reason: string) {
  expect(result.stderr).toContain(reason);
  expect(result.stdout).toBe('');
  expect(result.args).toEqual([]);
  expect(result.status).toBe(1);
}
function folderWith(name: string): string {
  const folder = mkdtempSync(join(dir, 'the zips-'));
  writeFileSync(join(folder, name), '');
  return folder;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mqx-cws-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'pnpm'), FAKE_PNPM, { mode: 0o755 });
  zips = folderWith('quiztractor-1.2.3-chrome.zip');
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('submit-cws.sh', () => {
  it.each([
    ['v1.2.3', [], 'was submitted to the Chrome Web Store'],
    ['v1.2.3-rc.1', ['--dry-run'], 'nothing was uploaded'],
  ])('with %s calls wxt submit with the ZIP of 1.2.3 and %j', (tag, extra, message) => {
    const { status, stdout, stderr, args } = submit(tag);
    expect(stderr).toBe('');
    expect(stdout).toContain(message);
    expect(status).toBe(0);
    expect(args).toEqual([
      ...['exec', 'wxt', 'submit'],
      ...['--chrome-api-version', 'v2'],
      ...['--chrome-zip', join(zips, 'quiztractor-1.2.3-chrome.zip')],
      ...['--chrome-extension-id', EXTENSION_ID],
      ...['--chrome-publish-type', 'DEFAULT_PUBLISH'],
      ...extra,
    ]);
  });

  it('release.yml links to the item that the script updates', () => {
    const workflow = readFileSync(resolve('.github/workflows/release.yml'), 'utf8');
    expect(workflow).toContain(`url: https://chromewebstore.google.com/detail/${EXTENSION_ID}\n`);
  });

  it.each(['0', '1'])('does not show the token or the publisher id (pnpm exits with %s)', (PNPM_STATUS) => {
    const { args, stdout, stderr } = submit('v1.2.3', { env: { PNPM_STATUS } });
    expect(args).not.toEqual([]);
    for (const value of Object.values(LOGIN)) expect([...args, stdout, stderr].join('\n')).not.toContain(value);
  });

  it.each(['v1.2.3', 'v1.2.3-rc.1'])('with %s fails if wxt submit fails', (tag) => {
    const { status, stdout } = submit(tag, { env: { PNPM_STATUS: '3' } });
    expect(stdout).toBe('output of wxt submit\n');
    expect(status).toBe(3);
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3-beta', 'v1.2.3foo', 'v01.2.3', 'v1.2.3-rc.0', 'v1.2.3\nv1.2.3', '$(id)'])(
    'rejects the form %j',
    (tag) => expectRejected(submit(tag), 'does not have the form'),
  );

  it('rejects a folder without the Chrome ZIP', () => {
    const folder = folderWith('quiztractor-1.2.3-firefox.zip');
    expectRejected(submit('v1.2.3', { folder }), 'quiztractor-1.2.3-chrome.zip');
  });

  it.each(Object.keys(LOGIN))('rejects the submission without %s', (name) => {
    expectRejected(submit('v1.2.3', { env: { [name]: undefined } }), name);
    // A variable that does not exist in GitHub arrives as an empty text.
    expectRejected(submit('v1.2.3', { env: { [name]: '' } }), name);
  });
});
