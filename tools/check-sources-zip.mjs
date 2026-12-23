// Checks the source ZIP that is sent to AMO: that it only has what is needed and
// that, built from scratch with the instructions of the README, it produces
// exactly the same extension as the Firefox package.
// Usage: pnpm zip:firefox && pnpm check:sources
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const zipPath = (dir, kind) => join(dir, '.output', `${name}-${version}-${kind}.zip`);
// fflate includes the folders as entries that end in "/".
const unzip = (path) =>
  Object.entries(unzipSync(new Uint8Array(readFileSync(path)))).filter(([entry]) => !entry.endsWith('/'));

const ALLOWED = /^(src\/.+|public\/.+|LICENSE|PRIVACY\.md|README\.md|package\.json|pnpm-lock\.yaml|tsconfig\.json|wxt\.config\.ts)$/;
const sources = unzip(zipPath('.', 'sources'));
const extra = sources.map(([entry]) => entry).filter((entry) => !ALLOWED.test(entry) || /\.html?$/.test(entry) && !entry.startsWith('src/entrypoints/'));
if (extra.length > 0) throw new Error(`The source ZIP has files that it should not have: ${extra.join(', ')}`);
console.log(`ok - the source ZIP has ${sources.length} files, all of them allowed`);

const dir = mkdtempSync(join(tmpdir(), 'mqx-sources-'));
try {
  for (const [entry, bytes] of sources) {
    const target = join(dir, entry);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  // The same commands that the README gives to the AMO reviewer.
  for (const args of [['install', '--frozen-lockfile'], ['zip:firefox']]) {
    execFileSync('pnpm', args, { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const expected = new Map(unzip(zipPath('.', 'firefox')));
  const rebuilt = new Map(unzip(zipPath(dir, 'firefox')));
  const names = [...new Set([...expected.keys(), ...rebuilt.keys()])].sort();
  const different = names.filter((entry) => {
    const [a, b] = [expected.get(entry), rebuilt.get(entry)];
    return !a || !b || Buffer.compare(a, b) !== 0;
  });
  if (different.length > 0) throw new Error(`The rebuilt extension is not identical: ${different.join(', ')}`);
  console.log(`ok - rebuilt from the source ZIP, the extension is identical (${names.length} files)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
