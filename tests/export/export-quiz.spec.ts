import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { QuizDocument } from '@/domain/types';
import { exportQuiz, slugFor } from '@/export/export-quiz';
import { renderMarkdown } from '@/export/markdown';
import { collectQuiz } from '@/moodle/collect';
import { parseAttemptPage } from '@/moodle/parse-page';
import { FIXTURE_URL, imageResponse, loadFixture, PNG_BYTES, type FixtureName } from '../helpers';

const opts = { detailed: false, generatorVersion: '0.1.0', exportedAt: '2026-10-13T12:00:00.000Z' };
const docOf = (n: FixtureName): Promise<QuizDocument> =>
  collectQuiz(parseAttemptPage(loadFixture(n), FIXTURE_URL[n]), FIXTURE_URL[n], vi.fn());

describe('slugFor', () => {
  it('joins course, unit and title without accents or symbols', async () => {
    expect(slugFor(await docOf('dsop-02'))).toBe('02-sistemas-operativos-dsop-unidad-1-actividad-1-cuestionario');
  });

  it('cuts to 80 characters without a final hyphen and uses "cuestionario" if nothing is left', async () => {
    const doc = await docOf('edge-cases');
    expect(slugFor({ ...doc, course: null, title: '¿¿??' })).toBe('cuestionario');
    const long = slugFor({ ...doc, course: null, title: `${'a'.repeat(79)} b` });
    expect(long).toBe('a'.repeat(79));
  });
});

describe('exportQuiz', () => {
  it('generates a folder with quiz.md, quiz.json and the downloaded images', async () => {
    const doc = await docOf('dsop-02');
    const result = await exportQuiz(doc, async () => imageResponse(PNG_BYTES), opts);
    const slug = '02-sistemas-operativos-dsop-unidad-1-actividad-1-cuestionario';
    expect(result.fileName).toBe(`${slug}.zip`);
    const files = unzipSync(result.zip);
    expect(Object.keys(files).sort()).toEqual([`${slug}/quiz.json`, `${slug}/quiz.md`, `${slug}/quiz/A2_Examen_U1.png`]);
    expect(files[`${slug}/quiz/A2_Examen_U1.png`]).toEqual(PNG_BYTES);
    expect(strFromU8(files[`${slug}/quiz.md`]!)).toMatch(/!\[[^\]]*\]\(\.\/quiz\/A2_Examen_U1\.png\)/);
    expect(JSON.parse(strFromU8(files[`${slug}/quiz.json`]!))).toEqual(result.document);
    expect(strFromU8(files[`${slug}/quiz.json`]!).endsWith('}\n')).toBe(true);
  });

  it('the Markdown of the ZIP is exactly renderMarkdown with the downloaded paths', async () => {
    const doc = await docOf('edge-cases');
    const result = await exportQuiz(doc, async () => imageResponse(PNG_BYTES), { ...opts, detailed: true });
    const md = strFromU8(unzipSync(result.zip)['curso-de-prueba-casos-limite/quiz.md']!);
    const imagePaths = new Map([
      ['https://moodle.example.test/pluginfile.php/1/question/questiontext/500/4/9/diagrama%20red.png', 'quiz/diagrama_red.png'],
      ['https://moodle.example.test/pluginfile.php/1/question/answer/500/4/11/opcion.png', 'quiz/opcion.png'],
      ['https://moodle.example.test/pluginfile.php/1/question/questiontext/500/5/9/diagrama%20red.png', 'quiz/diagrama_red-2.png'],
    ]);
    expect(md).toBe(renderMarkdown(result.document, { ...opts, detailed: true, imagePaths }));
  });

  it('adds at the end the warnings of images that were not downloaded', async () => {
    const doc = await docOf('edge-cases');
    const result = await exportQuiz(doc, async () => imageResponse(PNG_BYTES), opts);
    expect(result.document.warnings).toEqual([
      { code: 'unsupported-question', detail: '2' },
      { code: 'image-not-downloaded', detail: 'https://cdn.example.org/logo.png' },
    ]);
    expect(doc.warnings).toEqual([{ code: 'unsupported-question', detail: '2' }]);
  });

  it('is deterministic: same input, same bytes', async () => {
    const doc = await docOf('dsop-02');
    const a = await exportQuiz(doc, async () => imageResponse(PNG_BYTES), opts);
    const b = await exportQuiz(doc, async () => imageResponse(PNG_BYTES), opts);
    expect(a.zip).toEqual(b.zip);
  });

  it('no exported file contains the sesskey of the page', async () => {
    for (const name of ['dsop-02', 'edge-cases'] as const) {
      const result = await exportQuiz(await docOf(name), async () => imageResponse(PNG_BYTES), { ...opts, detailed: true });
      for (const bytes of Object.values(unzipSync(result.zip))) {
        expect(strFromU8(bytes, true)).not.toContain('SESSKEY_REDACTED');
      }
    }
  });
});
