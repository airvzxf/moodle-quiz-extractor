// @vitest-environment node
// tools/release/verify-tag.sh, el filtro previo a publicar, contra repositorios
// de usar y tirar y claves PGP generadas aquí mismo.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve('tools/release/verify-tag.sh');
const CHANGELOG = `# Cambios

## [Sin publicar]

- Algo a medias.

## [1.2.3] - 2026-01-02

### Añadido

- Lo nuevo de 1.2.3.

## [1.2.2] - 2026-01-01

- Lo anterior.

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
  // Carpeta corta: gpg-agent abre ahí un socket y la ruta tiene un límite.
  dir = mkdtempSync(join(tmpdir(), 'mqx-tag-'));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  mkdirSync(join(dir, 'gnupg'), { mode: 0o700 });
  // Ni la configuración de git ni el llavero de quien ejecuta la prueba.
  env = {
    PATH: process.env.PATH,
    HOME: dir,
    LC_ALL: 'C.UTF-8',
    GNUPGHOME: join(dir, 'gnupg'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Prueba',
    GIT_AUTHOR_EMAIL: 'prueba@example.invalid',
    GIT_COMMITTER_NAME: 'Prueba',
    GIT_COMMITTER_EMAIL: 'prueba@example.invalid',
  };
  trusted = newKey('confianza');
  stranger = newKey('ajena');
  const armor = (...keys: string[]) => `${run('gpg', '--batch', '--armor', '--export', ...keys)}\n`;

  git('init', '-q', '--bare', '-b', 'main', join(dir, 'origin.git'));
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', join(dir, 'origin.git'));
  mkdirSync(join(repo, '.github'));
  // Este commit todavía aceptaba la clave «ajena»; main la retira después.
  const base = { 'package.json': '{ "version": "1.2.3" }\n', 'CHANGELOG.md': CHANGELOG };
  commit({ ...base, '.github/trusted-signers.asc': armor(trusted, stranger) }, 'antes');
  git('branch', 'antes');
  commit({ '.github/trusted-signers.asc': armor(trusted) }, 'retirar una clave');
  git('push', '-q', 'origin', 'main');
}, 60_000);

afterAll(() => {
  spawnSync('gpgconf', ['--kill', 'all'], { env });
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('verify-tag.sh', () => {
  it.each(['v1.2.3', 'v1.2.3-rc.1'])('acepta %s firmado y en main, y saca sólo sus notas', (tag) => {
    sign(tag);
    const notes = join(dir, `${tag}.md`);
    const { status, stdout, stderr } = verify(tag, notes);
    expect(stderr).toBe('');
    expect(stdout).toContain(trusted);
    expect(status).toBe(0);
    expect(readFileSync(notes, 'utf8').trim()).toBe('### Añadido\n\n- Lo nuevo de 1.2.3.');
  });

  it('no depende de la confianza que pida la configuración local de git', () => {
    sign('v1.2.3-rc.2');
    git('config', 'gpg.minTrustLevel', 'fully');
    const { status, stderr } = verify('v1.2.3-rc.2');
    git('config', '--unset', 'gpg.minTrustLevel');
    expect(stderr).toBe('');
    expect(status).toBe(0);
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3-beta', 'v1.2.3foo', 'v01.2.3', 'v1.2.3-rc.0', 'v1.2.3\nv1.2.3', '$(id)'])(
    'rechaza la forma %j',
    (tag) => expectRejected(tag, 'no tiene la forma'),
  );

  it('rechaza un tag que no existe', () => expectRejected('v9.9.9', 'no existe'));

  it('rechaza un tag ligero', () => {
    git('tag', 'v1.2.3-rc.10', 'main');
    expectRejected('v1.2.3-rc.10', 'es un tag ligero');
  });

  it('rechaza un tag anotado sin firmar', () => {
    git('tag', '-a', '-m', 'sin firma', 'v1.2.3-rc.11', 'main');
    expectRejected('v1.2.3-rc.11', 'no está firmado por una clave');
  });

  it('rechaza una firma de una clave que no es de confianza, aunque su commit la aceptara', () => {
    sign('v1.2.3-rc.12', 'antes', stranger);
    expectRejected('v1.2.3-rc.12', 'no está firmado por una clave');
  });

  it('rechaza una firma SSH, aunque la configuración local la dé por buena', () => {
    const key = join(dir, 'ssh');
    run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', key);
    writeFileSync(`${key}.allowed`, `prueba@example.invalid ${readFileSync(`${key}.pub`, 'utf8')}`);
    git('config', 'gpg.ssh.allowedSignersFile', `${key}.allowed`);
    git('-c', 'gpg.format=ssh', 'tag', '-s', '-u', `${key}.pub`, '-m', 'ssh', 'v1.2.3-rc.13', 'main');
    git('verify-tag', 'v1.2.3-rc.13');
    expectRejected('v1.2.3-rc.13', 'no está firmado por una clave');
  });

  it('rechaza un tag firmado que se vuelve a publicar con otro nombre', () => {
    sign('v1.2.3-rc.14');
    git('update-ref', 'refs/tags/v1.2.3-rc.15', 'refs/tags/v1.2.3-rc.14');
    expectRejected('v1.2.3-rc.15', 'el tag firmado se llama «v1.2.3-rc.14»');
  });

  it('rechaza un commit que no está en main', () => {
    git('checkout', '-q', '-b', 'rama');
    sign('v1.2.3-rc.16', commit({ 'otro.txt': 'x' }, 'fuera de main'));
    git('checkout', '-q', 'main');
    expectRejected('v1.2.3-rc.16', 'no está en main');
  });

  it('rechaza una versión distinta de la de package.json', () => {
    sign('v1.2.2');
    expectRejected('v1.2.2', 'package.json dice 1.2.3');
  });

  it('rechaza una versión sin notas en CHANGELOG.md', () => {
    commit({ 'package.json': '{ "version": "1.3.0" }\n', 'CHANGELOG.md': `${CHANGELOG}\n## [1.3.0]\n\n` }, '1.3.0');
    git('push', '-q', 'origin', 'main');
    sign('v1.3.0');
    expectRejected('v1.3.0', 'no tiene notas para la versión 1.3.0');
  });
});
