import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { QuizDocument } from '@/domain/types';
import { renderMarkdown, type MarkdownOptions } from '@/export/markdown';
import { collectQuiz } from '@/moodle/collect';
import { parseAttemptPage } from '@/moodle/parse-page';
import { JSDOM } from 'jsdom';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { FIXTURE_URL, LAB_URL, loadFixture, loadLabFixture, REAL_FIXTURES, type FixtureName } from '../helpers';

const base = { generatorVersion: '0.1.0', exportedAt: '2026-10-13T12:00:00.000Z', locale: 'es' } as const;
const golden = (file: string) => readFileSync(join(process.cwd(), 'tests', 'golden', file), 'utf8');
const docOf = (n: FixtureName): Promise<QuizDocument> =>
  collectQuiz(parseAttemptPage(loadFixture(n), FIXTURE_URL[n]), FIXTURE_URL[n], vi.fn());
const EDGE_PATHS = new Map([
  ['https://moodle.example.test/pluginfile.php/1/question/questiontext/500/4/9/diagrama%20red.png', 'quiz/diagrama_red.png'],
]);

describe('renderMarkdown, default format', () => {
  it.each(REAL_FIXTURES)('%s matches the contract byte for byte', async (name) => {
    const doc = await docOf(name);
    const imagePaths = new Map(doc.questions.flatMap((q) => q.images).map((i) => [i.url, `quiz/${i.url.split('/').pop()}`]));
    expect(renderMarkdown(doc, { ...base, detailed: false, imagePaths })).toBe(golden(`${name}.md`));
  });

  it('edge cases: no unit, unsupported questions, images not downloaded link the original URL', async () => {
    const md = renderMarkdown(await docOf('edge-cases'), { ...base, detailed: false, imagePaths: EDGE_PATHS });
    expect(md).toBe(golden('edge-cases.md'));
  });

  it('never marks [x] even if there are selected choices', async () => {
    const md = renderMarkdown(await docOf('edge-cases'), { ...base, detailed: false, imagePaths: new Map() });
    expect(md).not.toContain('[x]');
  });

  it('the choices are a Markdown task list (- [ ] / - [x])', async () => {
    const doc = await docOf('edge-cases');
    const plain = renderMarkdown(doc, { ...base, detailed: false, imagePaths: new Map() });
    const detailed = renderMarkdown(doc, { ...base, detailed: true, imagePaths: new Map() });
    expect(plain).toMatch(/^- \[ \] a\. /m);
    expect(detailed).toMatch(/^- \[x\] [a-z]\. /m);
    expect(`${plain}\n${detailed}`).not.toMatch(/^\[( |x)\] /m);
  });

  it('does not make up a grade or a state when the page does not have them', async () => {
    const doc = await docOf('edge-cases');
    doc.questions = [{ ...doc.questions[0]!, grade: null, state: null }];
    const md = renderMarkdown(doc, { ...base, detailed: false, imagePaths: new Map() });
    expect(md).toContain('<details><summary>Datos</summary>\n\n- **Tipo:** opción única\n\n</details>');
  });

  it('without course and unit it only writes the title, and without questions it says so', async () => {
    const doc = await docOf('edge-cases');
    const md = renderMarkdown(
      { ...doc, course: null, unit: null, section: null, questions: [] },
      { ...base, detailed: false, imagePaths: new Map() },
    );
    expect(md).toBe('# Casos límite\n\n---\n\n_Sin preguntas._\n\n> Generado por Quiztractor v0.1.0 — 2026-10-13T12:00:00.000Z\n');
  });

  it('without a title it uses "Cuestionario Moodle"', async () => {
    const doc = await docOf('edge-cases');
    const md = renderMarkdown({ ...doc, title: '' }, { ...base, detailed: false, imagePaths: new Map() });
    expect(md.startsWith('# Cuestionario Moodle\n')).toBe(true);
  });
});

describe('renderMarkdown in English', () => {
  const en = { ...base, locale: 'en', imagePaths: EDGE_PATHS } as const;

  it('edge cases (golden)', async () => {
    expect(renderMarkdown(await docOf('edge-cases'), { ...en, detailed: false })).toBe(golden('en/edge-cases.md'));
  });

  it('edge cases, detailed (golden)', async () => {
    expect(renderMarkdown(await docOf('edge-cases'), { ...en, detailed: true })).toBe(golden('en/edge-cases.detailed.md'));
  });

  it('without a title or questions, and with sequential navigation', async () => {
    const doc = await docOf('edge-cases');
    const md = renderMarkdown(
      { ...doc, title: '', unit: 'Unidad 1', section: 'Sección A', questions: [], pages: [0, 2], navigation: 'sequential', warnings: [] },
      { ...en, detailed: true },
    );
    expect(md).toBe(
      [
        '# Moodle quiz',
        '**Course:** Curso de prueba · **Unit:** Unidad 1 · **Section:** Sección A',
        '<details><summary>Quiz data</summary>',
        [
          '- **Source:** <https://moodle.example.test/mod/quiz/attempt.php>',
          '- **Attempt:** 500',
          '- **Module (cmid):** 600',
          '- **Navigation:** sequential',
          '- **Exported pages:** 1, 3',
          '- **Total questions:** 0',
          '- **Exported:** 2026-10-13T12:00:00.000Z',
        ].join('\n'),
        '</details>',
        '---',
        '_No questions._',
        '> Generated by Quiztractor v0.1.0 — 2026-10-13T12:00:00.000Z\n',
      ].join('\n\n'),
    );
  });

  it('an image without alternative text says so only in the data', async () => {
    const doc = await docOf('edge-cases');
    const question = doc.questions[2]!;
    doc.questions = [{ ...question, images: [{ url: 'https://x.test/a.png', alt: '' }], choices: [] }];
    const md = renderMarkdown(doc, { ...en, detailed: true });
    expect(md).toContain('\n![](https://x.test/a.png)\n');
    expect(md).toContain('\n- **Image:** (no alternative text) — <https://x.test/a.png>\n');
  });
});

describe('renderMarkdown looks good when rendered (CommonMark + GFM)', () => {
  const html = (md: string) => new JSDOM(micromark(md, { extensions: [gfm()], htmlExtensions: [gfmHtml()], allowDangerousHtml: true })).window.document;
  const modes = [false, true].map((detailed) => ({ ...base, detailed, imagePaths: EDGE_PATHS }));

  it.each(modes)('no paragraph joins several lines (detailed: $detailed)', async (opts) => {
    for (const name of [...REAL_FIXTURES, 'edge-cases'] as const) {
      const doc = html(renderMarkdown(await docOf(name), opts));
      const merged = [...doc.querySelectorAll('p')].map((p) => p.textContent ?? '').filter((t) => t.includes('\n'));
      expect(merged, name).toEqual([]);
    }
  });

  it.each(modes)('choices as checkboxes and visible images (detailed: $detailed)', async (opts) => {
    const doc = html(renderMarkdown(await docOf('edge-cases'), opts));
    const boxes = [...doc.querySelectorAll('li > input[type="checkbox"]')] as HTMLInputElement[];
    expect(boxes).toHaveLength(7);
    expect(boxes.filter((b) => b.checked)).toHaveLength(opts.detailed ? 3 : 0);
    const images = [...doc.querySelectorAll('img')].map((i) => [i.getAttribute('alt'), i.getAttribute('src')]);
    expect(images).toEqual([
      ['Diagrama de red', './quiz/diagrama_red.png'],
      ['Logo externo', 'https://cdn.example.org/logo.png'],
      ['Opción con imagen', 'https://moodle.example.test/pluginfile.php/1/question/answer/500/4/11/opcion.png'],
      ['Otro diagrama', 'https://moodle.example.test/pluginfile.php/1/question/questiontext/500/5/9/diagrama%20red.png'],
    ]);
  });

  it('the data of each question is collapsed in <details> as a list', async () => {
    const doc = html(renderMarkdown(await docOf('edge-cases'), { ...base, detailed: false, imagePaths: EDGE_PATHS }));
    const details = [...doc.querySelectorAll('details')];
    expect(details).toHaveLength(4);
    expect(details.map((d) => d.querySelector('summary')?.textContent)).toEqual(['Datos', 'Datos', 'Datos', 'Datos']);
    expect([...details[0]!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'Tipo: opción única',
      'Puntaje de 5.00',
      'Respuesta guardada',
    ]);
  });

  it('the text of the exam is not interpreted as Markdown or HTML', async () => {
    const doc = await docOf('edge-cases');
    // A bare URL can become a link (GFM autolink); [text](target) cannot.
    const tricky = 'Calcula 2*3*4, usa _x_ y <b>no</b> [enlace](pagina.html) `code` ~~no~~';
    doc.questions = [{ ...doc.questions[0]!, text: tricky, choices: [{ ...doc.questions[0]!.choices[0]!, text: tricky }] }];
    const out = html(renderMarkdown(doc, { ...base, detailed: false, imagePaths: new Map() }));
    expect(out.querySelector('h3')?.textContent).toBe(`1. ${tricky}`);
    expect(out.querySelector('li')?.textContent?.trim()).toBe(`a. ${tricky}`);
    const fromMoodle = [out.querySelector('h3')!, out.querySelector('li')!];
    expect(fromMoodle.flatMap((el) => [...el.querySelectorAll('b, a, code, del, em, strong')])).toHaveLength(0);
  });
});

describe('renderMarkdown with pages of the Moodle 5.3 lab', () => {
  it('images in the question text and in the choices (golden)', async () => {
    const url = LAB_URL['attempt-imagenes']!;
    const doc = await collectQuiz(parseAttemptPage(loadLabFixture('attempt-imagenes'), url), url, vi.fn());
    const paths = new Map(
      [...doc.questions.flatMap((q) => q.images), ...doc.questions.flatMap((q) => q.choices.flatMap((c) => c.images))].map(
        (i) => [i.url, `quiz/${decodeURIComponent(i.url.split('/').pop()!).replaceAll(' ', '_')}`],
      ),
    );
    expect(renderMarkdown(doc, { ...base, detailed: false, imagePaths: paths })).toBe(golden('lab-imagenes.md'));
  });
});

describe('renderMarkdown, detailed mode', () => {
  const opts: MarkdownOptions = { ...base, detailed: true, imagePaths: EDGE_PATHS };

  it('adds technical metadata and warnings, and marks what is selected', async () => {
    expect(renderMarkdown(await docOf('edge-cases'), opts)).toBe(golden('edge-cases.detailed.md'));
  });

  it('shows the exported pages counting from 1 and the sequential navigation', async () => {
    const doc = await docOf('edge-cases');
    const md = renderMarkdown({ ...doc, pages: [0, 2], navigation: 'sequential' }, opts);
    expect(md).toContain('\n- **Navegación:** secuencial\n- **Páginas exportadas:** 1, 3\n');
  });

  it('leaves out the attempt and the module if they are not known', async () => {
    const doc = await docOf('edge-cases');
    const md = renderMarkdown({ ...doc, source: { ...doc.source, attemptId: null, cmid: null } }, opts);
    expect(md).not.toContain('**Intento:**');
    expect(md).not.toContain('**Módulo (cmid):**');
  });
});
