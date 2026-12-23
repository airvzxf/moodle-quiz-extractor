// @vitest-environment node
// tools/release/verify-tag.sh, the filter before publishing, against throwaway
// repositories and PGP keys generated right here.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve('tools/release/verify-tag.sh');
const CHANGELOG = `# Changelog

## [Unreleased]

- Something half done.

## [1.2.3] - 2026-01-02

### Added

- What is new in 1.2.3.

## [1.2.2] - 2026-01-01

- What came before.

[1.2.3]: https://example.invalid/v1.2.3
`;

let dir = '';
let repo = '';
let env: NodeJS.ProcessEnv = {};
let trusted = '';
let stranger = '';

const run = (command: string, ...args: string[]) =>
  execFileSync(command, args, { cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...args: string[]) => run('git', ...args);

function newKey(name: string): string {
  run('gpg', '--batch', '--passphrase', '', '--quick-generate-key', `${name} <${name}@example.invalid>`, 'ed25519', 'sign', 'never');
  const keys = run('gpg', '--batch', '--with-colons', '--list-keys', name);
  return keys.split('\n').find((line) => line.startsWith('fpr:'))!.split(':')[9]!;
}
function commit(files: Record<string, string>, message: string): string {
  for (const [path, content] of Object.entries(files)) writeFileSync(join(repo, path), content);
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
}
const sign = (tag: string, target = 'main', key = trusted) => git('tag', '-s', '-u', key, '-m', tag, tag, target);
function verify(tag: string, ...args: string[]) {
  const { status, stdout, stderr } = spawnSync(SCRIPT, [tag, ...args], { cwd: repo, env, encoding: 'utf8' });
  return { status, stdout, stderr };
}
function expectRejected(tag: string, reason: string) {
  const { status, stdout, stderr } = verify(tag);
  expect(stderr).toContain(reason);
  expect(stdout).toBe('');
  expect(status).toBe(1);
}

beforeAll(() => {
  // Short folder: gpg-agent opens a socket there and the path has a limit.
  dir = mkdtempSync(join(tmpdir(), 'mqx-tag-'));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  mkdirSync(join(dir, 'gnupg'), { mode: 0o700 });
  // Neither the git configuration nor the keyring of whoever runs the test.
  env = {
    PATH: process.env.PATH,
    HOME: dir,
    LC_ALL: 'C.UTF-8',
    GNUPGHOME: join(dir, 'gnupg'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  };
  trusted = newKey('trusted');
  stranger = newKey('stranger');
  const armor = (...keys: string[]) => `${run('gpg', '--batch', '--armor', '--export', ...keys)}\n`;

  git('init', '-q', '--bare', '-b', 'main', join(dir, 'origin.git'));
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', join(dir, 'origin.git'));
  mkdirSync(join(repo, '.github'));
  // This commit still accepted the "stranger" key; main removes it later.
  const base = { 'package.json': '{ "version": "1.2.3" }\n', 'CHANGELOG.md': CHANGELOG };
  commit({ ...base, '.github/trusted-signers.asc': armor(trusted, stranger) }, 'before');
  git('branch', 'before');
  commit({ '.github/trusted-signers.asc': armor(trusted) }, 'remove a key');
  git('push', '-q', 'origin', 'main');
}, 60_000);

afterAll(() => {
  spawnSync('gpgconf', ['--kill', 'all'], { env });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('verify-tag.sh', () => {
  it.each(['v1.2.3', 'v1.2.3-rc.1'])('accepts %s signed and in main, and extracts only its notes', (tag) => {
    sign(tag);
    const notes = join(dir, `${tag}.md`);
    const { status, stdout, stderr } = verify(tag, notes);
    expect(stderr).toBe('');
    expect(stdout).toContain(trusted);
    expect(status).toBe(0);
    expect(readFileSync(notes, 'utf8').trim()).toBe('### Added\n\n- What is new in 1.2.3.');
  });

  it('does not depend on the trust level that the local git configuration asks for', () => {
    sign('v1.2.3-rc.2');
    git('config', 'gpg.minTrustLevel', 'fully');
    const { status, stderr } = verify('v1.2.3-rc.2');
    git('config', '--unset', 'gpg.minTrustLevel');
    expect(stderr).toBe('');
    expect(status).toBe(0);
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3-beta', 'v1.2.3foo', 'v01.2.3', 'v1.2.3-rc.0', 'v1.2.3\nv1.2.3', '$(id)'])(
    'rejects the form %j',
    (tag) => expectRejected(tag, 'does not have the form'),
  );

  it('rejects a tag that does not exist', () => expectRejected('v9.9.9', 'does not exist'));

  it('rejects a lightweight tag', () => {
    git('tag', 'v1.2.3-rc.10', 'main');
    expectRejected('v1.2.3-rc.10', 'it is a lightweight tag');
  });

  it('rejects an annotated tag that is not signed', () => {
    git('tag', '-a', '-m', 'no signature', 'v1.2.3-rc.11', 'main');
    expectRejected('v1.2.3-rc.11', 'is not signed by a key');
  });

  it('rejects a signature from a key that is not trusted, even if its commit accepted it', () => {
    sign('v1.2.3-rc.12', 'before', stranger);
    expectRejected('v1.2.3-rc.12', 'is not signed by a key');
  });

  it('rejects an SSH signature, even if the local configuration accepts it', () => {
    const key = join(dir, 'ssh');
    run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', key);
    writeFileSync(`${key}.allowed`, `test@example.invalid ${readFileSync(`${key}.pub`, 'utf8')}`);
    git('config', 'gpg.ssh.allowedSignersFile', `${key}.allowed`);
    git('-c', 'gpg.format=ssh', 'tag', '-s', '-u', `${key}.pub`, '-m', 'ssh', 'v1.2.3-rc.13', 'main');
    git('verify-tag', 'v1.2.3-rc.13');
    expectRejected('v1.2.3-rc.13', 'is not signed by a key');
  });

  it('rejects a signed tag that is published again under another name', () => {
    sign('v1.2.3-rc.14');
    git('update-ref', 'refs/tags/v1.2.3-rc.15', 'refs/tags/v1.2.3-rc.14');
    expectRejected('v1.2.3-rc.15', 'the signed tag is named "v1.2.3-rc.14"');
  });

  it('rejects a commit that is not in main', () => {
    git('checkout', '-q', '-b', 'branch');
    sign('v1.2.3-rc.16', commit({ 'other.txt': 'x' }, 'outside main'));
    git('checkout', '-q', 'main');
    expectRejected('v1.2.3-rc.16', 'is not in main');
  });

  it('rejects a version that is not the one in package.json', () => {
    sign('v1.2.2');
    expectRejected('v1.2.2', 'package.json says 1.2.3');
  });

  it('rejects a version without notes in CHANGELOG.md', () => {
    commit({ 'package.json': '{ "version": "1.3.0" }\n', 'CHANGELOG.md': `${CHANGELOG}\n## [1.3.0]\n\n` }, '1.3.0');
    git('push', '-q', 'origin', 'main');
    sign('v1.3.0');
    expectRejected('v1.3.0', 'has no notes for version 1.3.0');
  });
});
