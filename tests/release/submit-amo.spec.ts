// @vitest-environment node
// tools/release/submit-amo.sh con un pnpm falso delante en PATH, que guarda sus
// argumentos y una copia de los metadatos: aquí nunca se llama a AMO.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import config from '../../wxt.config';

const SCRIPT = resolve('tools/release/submit-amo.sh');
const NOTES = readFileSync(resolve('store/amo-notas-revisores.txt'), 'utf8');
const KEYS = { FIREFOX_JWT_ISSUER: 'emisor-de-prueba', FIREFOX_JWT_SECRET: 'secreto-de-prueba' };
const FAKE_PNPM = `#!/usr/bin/env bash
printf '%s\\n' "$@" >"$OUT/args"
while [ $# -gt 0 ]; do
  if [ "$1" = --firefox-amo-metadata-file ]; then cp "$2" "$OUT/amo.json"; fi
  shift
done
exit "$PNPM_STATUS"
`;

let dir = '';
let zips = '';

function submit(tag: string, { folder = zips, env = {} }: { folder?: string; env?: NodeJS.ProcessEnv } = {}) {
  const out = mkdtempSync(join(dir, 'out-'));
  const { status, stdout, stderr } = spawnSync(SCRIPT, [tag, folder], {
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, OUT: out, PNPM_STATUS: '0', ...KEYS, ...env },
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
  const folder = mkdtempSync(join(dir, 'los zip-'));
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
    ['v1.2.3', [], 'se envió a AMO'],
    ['v1.2.3-rc.1', ['--dry-run'], 'no se envió nada'],
  ])('con %s llama a wxt submit con los ZIP de la 1.2.3 y %j', (tag, extra, message) => {
    const { status, stdout, stderr, args } = submit(tag);
    expect(stderr).toBe('');
    expect(stdout).toContain(message);
    expect(status).toBe(0);
    const metadataFile = args[args.indexOf('--firefox-amo-metadata-file') + 1]!;
    // El id del manifiesto: con otro, AMO buscaría una ficha distinta.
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

  it.each(['v1.2.3', 'v1.2.3-rc.1'])('con %s manda las notas de la versión y nada de la ficha', (tag) => {
    const metadata = JSON.parse(submit(tag).metadata);
    const url = `https://github.com/airvzxf/quiztractor/releases/tag/${tag}`;
    const spanish = `Notas de la versión: ${url}`;
    const release_notes = {
      'en-US': `Release notes (in Spanish): ${url}`,
      'es-ES': spanish,
      'es-MX': spanish,
      'es-AR': spanish,
      'es-CL': spanish,
    };
    expect(metadata).toEqual({ version: { approval_notes: NOTES, release_notes } });
    // Límite de AMO para cada texto.
    for (const text of [NOTES, ...Object.values(release_notes)]) expect(text.length).toBeLessThanOrEqual(3000);
  });

  it.each(['0', '1'])('no enseña las claves (pnpm sale con %s)', (PNPM_STATUS) => {
    const { args, metadata, stdout, stderr } = submit('v1.2.3', { env: { PNPM_STATUS } });
    expect(args).not.toEqual([]);
    for (const key of Object.values(KEYS)) expect([...args, metadata, stdout, stderr].join('\n')).not.toContain(key);
  });

  it('falla si falla wxt submit', () => {
    const { status, stdout } = submit('v1.2.3', { env: { PNPM_STATUS: '3' } });
    expect(stdout).toBe('');
    expect(status).toBe(3);
  });

  it.each(['1.2.3', 'v1.2', 'v1.2.3-beta', 'v1.2.3foo', 'v01.2.3', 'v1.2.3-rc.0', 'v1.2.3\nv1.2.3', '$(id)'])(
    'rechaza la forma %j',
    (tag) => expectRejected(submit(tag), 'no tiene la forma'),
  );

  it.each([
    ['firefox', 'sources'],
    ['sources', 'firefox'],
  ])('rechaza una carpeta sin el ZIP «%s»', (missing, present) => {
    const folder = folderWith(`quiztractor-1.2.3-${present}.zip`);
    expectRejected(submit('v1.2.3', { folder }), `quiztractor-1.2.3-${missing}.zip`);
  });

  it.each(Object.keys(KEYS))('rechaza el envío sin %s', (name) => {
    expectRejected(submit('v1.2.3', { env: { [name]: undefined } }), name);
    // Un secreto que no existe llega como texto vacío.
    expectRejected(submit('v1.2.3', { env: { [name]: '' } }), name);
  });
});
