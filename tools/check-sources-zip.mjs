// Comprueba el ZIP de fuentes que se envía a AMO: que sólo traiga lo necesario
// y que, compilado desde cero con las instrucciones del README, produzca
// exactamente la misma extensión que el paquete de Firefox.
// Uso: pnpm zip:firefox && pnpm check:sources
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const zipPath = (dir, kind) => join(dir, '.output', `${name}-${version}-${kind}.zip`);
// fflate incluye las carpetas como entradas que acaban en «/».
const unzip = (path) =>
  Object.entries(unzipSync(new Uint8Array(readFileSync(path)))).filter(([entry]) => !entry.endsWith('/'));

const ALLOWED = /^(src\/.+|public\/.+|LICENSE|PRIVACY\.md|README\.md|package\.json|pnpm-lock\.yaml|tsconfig\.json|wxt\.config\.ts)$/;
const sources = unzip(zipPath('.', 'sources'));
const extra = sources.map(([entry]) => entry).filter((entry) => !ALLOWED.test(entry) || /\.html?$/.test(entry) && !entry.startsWith('src/entrypoints/'));
if (extra.length > 0) throw new Error(`El ZIP de fuentes trae archivos que no debe: ${extra.join(', ')}`);
console.log(`ok - el ZIP de fuentes trae ${sources.length} archivos, todos permitidos`);

const dir = mkdtempSync(join(tmpdir(), 'mqx-sources-'));
try {
  for (const [entry, bytes] of sources) {
    const target = join(dir, entry);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  // Las mismas órdenes que da el README a quien revisa en AMO.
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
  if (different.length > 0) throw new Error(`La extensión recompilada no es idéntica: ${different.join(', ')}`);
  console.log(`ok - recompilada desde el ZIP de fuentes, la extensión es idéntica (${names.length} archivos)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
