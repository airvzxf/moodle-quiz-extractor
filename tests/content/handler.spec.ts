import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleRequest, type ContentEnv } from '@/content/handler';
import { fromBase64 } from '@/shared/base64';
import { FIXTURE_URL, htmlDocument, imageResponse, loadFixture, PNG_BYTES, type FixtureName } from '../helpers';

function env(name: FixtureName, overrides: Partial<ContentEnv> = {}): ContentEnv {
  return {
    doc: loadFixture(name),
    url: FIXTURE_URL[name],
    loadPage: vi.fn(async (url: string) => loadFixture('multipage-free-p1', url)),
    fetchImage: vi.fn(async () => imageResponse(PNG_BYTES)),
    ...overrides,
  };
}
afterEach(() => vi.restoreAllMocks());

const exportRequest = {
  type: 'mqx:export',
  detailed: false,
  generatorVersion: '0.1.0',
  exportedAt: '2026-10-13T12:00:00.000Z',
  locale: 'en',
} as const;

describe('handleRequest', () => {
  it('status describes the tab', async () => {
    expect(await handleRequest({ type: 'mqx:status' }, env('dsop-02'))).toMatchObject({ kind: 'attempt', total: 10 });
  });

  it('export of an attempt with several pages returns a ZIP with all the questions', async () => {
    const e = env('multipage-free-p0');
    const reply = await handleRequest(exportRequest, e);
    expect(reply).toMatchObject({ ok: true, questions: 10, warnings: [] });
    if (!('ok' in reply) || !reply.ok || !('zipBase64' in reply)) throw new Error('unexpected reply');
    const files = unzipSync(fromBase64(reply.zipBase64));
    const json = JSON.parse(strFromU8(files[reply.fileName.replace(/\.zip$/, '/quiz.json')]!));
    expect(json.pages).toEqual([0, 1]);
    expect(e.fetchImage).toHaveBeenCalledTimes(1);
  });

  it('export writes in the language of the request, not in the one of the page or the browser', async () => {
    for (const [locale, prompt, other] of [['en', 'Select one:', 'Selecciona'], ['es', 'Selecciona una opción:', 'Select one']] as const) {
      const reply = await handleRequest({ ...exportRequest, locale }, env('dsop-02'));
      if (!('zipBase64' in reply)) throw new Error('unexpected reply');
      const md = strFromU8(unzipSync(fromBase64(reply.zipBase64))[reply.fileName.replace(/\.zip$/, '/quiz.md')]!);
      expect(md).toContain(`\n${prompt}\n- [ ] a. `);
      expect(md).not.toContain(other);
      expect(md).toContain('\n- Sin responder aún\n'); // from Moodle
    }
  });

  it('export outside an attempt does nothing and says so', async () => {
    const e = env('dsop-02', { doc: htmlDocument('<p>curso</p>') });
    expect(await handleRequest(exportRequest, e)).toEqual({ ok: false, error: 'not-attempt' });
    expect(e.fetchImage).not.toHaveBeenCalled();
  });

  it('export with the session expired says so', async () => {
    const e = env('dsop-02', { doc: htmlDocument('<form id="login"><input name="password"></form>') });
    expect(await handleRequest(exportRequest, e)).toEqual({ ok: false, error: 'login' });
  });

  it('if the export fails unexpectedly it replies failed', async () => {
    const e = env('dsop-02', {
      fetchImage: vi.fn(async () => {
        throw new Error('x');
      }),
    });
    vi.spyOn(JSON, 'stringify').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(await handleRequest(exportRequest, e)).toEqual({ ok: false, error: 'failed' });
  });

  it('preview makes the plan without touching the page', async () => {
    const e = env('dsop-02');
    const reply = await handleRequest({ type: 'mqx:preview', answers: '2. c\nhola' }, e);
    expect(reply).toMatchObject({
      ok: true,
      report: null,
      parseErrors: [{ line: 2, text: 'hola', reason: 'format' }],
      plan: { steps: [{ number: 2 }], issues: [] },
    });
    expect((e.doc.getElementById('q13963:2_answer2') as HTMLInputElement).checked).toBe(false);
  });

  it('the format errors carry the choices of their question (#18)', async () => {
    const reply = await handleRequest({ type: 'mqx:preview', answers: '2. 0' }, env('edge-cases'));
    expect(reply).toMatchObject({ ok: true, parseErrors: [{ line: 1, number: 2 }] });
    const tf = await handleRequest({ type: 'mqx:preview', answers: '1. 0\n3. Falso' }, env('edge-cases'));
    expect(tf).toMatchObject({
      ok: true,
      parseErrors: [{ line: 1, number: 1, options: [{ letter: 'a' }, { letter: 'b' }] }],
      plan: { issues: [{ number: 3, reason: 'not-true-false' }] },
    });
  });

  it('apply applies on the page and returns the report', async () => {
    const e = env('multipage-free-p0');
    const reply = await handleRequest({ type: 'mqx:apply', answers: '2. c\n7. a' }, e);
    expect(reply).toMatchObject({
      ok: true,
      report: { applied: [2], failed: [] },
      plan: { issues: [{ number: 7, reason: 'other-page', page: 1 }] },
    });
    expect((e.doc.getElementById('q13963:2_answer2') as HTMLInputElement).checked).toBe(true);
    expect(e.loadPage).not.toHaveBeenCalled();
  });

  it('autofill outside an attempt does nothing', async () => {
    const e = env('dsop-02', { doc: htmlDocument('<p>curso</p>') });
    expect(await handleRequest({ type: 'mqx:apply', answers: '1. a' }, e)).toEqual({ ok: false, error: 'not-attempt' });
  });
});
