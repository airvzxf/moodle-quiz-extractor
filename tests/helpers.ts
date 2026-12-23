// Utilities shared by the tests. It has no product logic.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { JSDOM } from 'jsdom';

export const ORIGIN = 'https://moodle.example.test';

/** URL with which each fixture was "opened" in the browser. */
export const FIXTURE_URL = {
  'ddoo-01': `${ORIGIN}/mod/quiz/attempt.php?attempt=13843&cmid=11291`,
  'ddoo-02': `${ORIGIN}/mod/quiz/attempt.php?attempt=14070&cmid=11292`,
  'dsop-01': `${ORIGIN}/mod/quiz/attempt.php?attempt=13833&cmid=11255`,
  'dsop-02': `${ORIGIN}/mod/quiz/attempt.php?attempt=13963&cmid=11256`,
  'multipage-free-p0': `${ORIGIN}/mod/quiz/attempt.php?attempt=13963&cmid=11256`,
  'multipage-free-p1': `${ORIGIN}/mod/quiz/attempt.php?attempt=13963&cmid=11256&page=1`,
  'multipage-seq-p0': `${ORIGIN}/mod/quiz/attempt.php?attempt=13963&cmid=11256`,
  'edge-cases': `${ORIGIN}/mod/quiz/attempt.php?attempt=500&cmid=600`,
} as const;

export type FixtureName = keyof typeof FIXTURE_URL;

export const REAL_FIXTURES = ['ddoo-01', 'ddoo-02', 'dsop-01', 'dsop-02'] as const;

export function fixtureHtml(name: FixtureName): string {
  // In the jsdom environment import.meta.url is not file://: it is resolved from the root.
  return readFileSync(join(process.cwd(), 'tests', 'fixtures', `${name}.html`), 'utf8');
}

/** Document of the fixture with its URL (relative URLs are resolved against it). */
export function loadFixture(name: FixtureName, url: string = FIXTURE_URL[name]): Document {
  return new JSDOM(fixtureHtml(name), { url }).window.document;
}

export function htmlDocument(html: string, url = `${ORIGIN}/mod/quiz/attempt.php?attempt=1&cmid=2`): Document {
  return new JSDOM(html, { url }).window.document;
}

/** Fake HTTP response to inject into fetchImage. */
export function imageResponse(bytes: Uint8Array<ArrayBuffer>, type = 'image/png', status = 200): Response {
  return new Response(bytes, { status, headers: { 'content-type': type } });
}

export const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** Pages captured from the Moodle 5.3 lab (tools/moodle-lab/capture.mjs). */
export const LAB_URL = JSON.parse(
  readFileSync(join(process.cwd(), 'tests', 'fixtures', 'lab', 'manifest.json'), 'utf8'),
) as Record<string, string>;

export function loadLabFixture(name: string): Document {
  const url = LAB_URL[name];
  if (!url) throw new Error(`Unknown lab fixture: ${name}`);
  return new JSDOM(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'lab', `${name}.html`), 'utf8'), { url })
    .window.document;
}

/** All the files of src/, with their path from the root ("src/…/x.ts"). */
export const SOURCES = readdirSync(join(process.cwd(), 'src'), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name))
  .map((path) => ({ path: relative(process.cwd(), path), text: readFileSync(path, 'utf8') }));

/**
 * The code without its comments. It does not read the language: a comment with two
 * slashes counts only at the start of the line or after a space, so the slashes of
 * an address or of a text ('//') stay. A text with " //" inside would be cut.
 * A block comment leaves a space, so that its two sides never join into a new comment.
 */
export function withoutComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|\s)\/\/.*$/gm, '$1');
}
