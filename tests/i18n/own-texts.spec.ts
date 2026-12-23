// All of our own texts are in the catalogs. Two checks that complete each other:
// - The source code: outside es.ts there are no letters or quotes that only Spanish
//   uses. It does not catch Spanish without accents ("Listo"), or English written
//   outside en.ts, or what a " //" hides inside a text (see withoutComments).
// - What it writes: the same quiz in both languages, with only digits and signs from
//   Moodle. A word that comes out in both is not in the catalogs, whatever its language
//   is. It only sees the texts that this quiz makes it write; tests/popup/main.spec.ts
//   does the same with the popup after an export and a check.
import { describe, expect, it } from 'vitest';
import type { Choice, Question, QuizDocument } from '@/domain/types';
import { renderMarkdown } from '@/export/markdown';
import type { Locale } from '@/i18n/locale';
import { SOURCES, withoutComments } from '../helpers';

const SPANISH = /[áéíóúüñ¿¡«»]/i;

/** The only Spanish outside es.ts: the name of the language, which is always in its own language. */
const EXCEPTIONS: Record<string, string> = { 'src/entrypoints/popup/index.html': '>Español</option>' };

describe('own texts outside the catalogs', () => {
  it('there is no Spanish in the source code outside es.ts', () => {
    const offenders = SOURCES.filter(({ path }) => path !== 'src/i18n/es.ts').flatMap(({ path, text }) =>
      withoutComments(text)
        .replace(EXCEPTIONS[path] ?? '', '')
        .split('\n')
        .filter((line) => SPANISH.test(line))
        .map((line) => `${path}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });

  it('that check sees the texts and leaves out the comments', () => {
    const seen = (code: string) => SPANISH.test(withoutComments(code));
    expect(seen("node.textContent = 'Página';")).toBe(true);
    expect(seen("open('https://x.test/página');")).toBe(true);
    expect(seen("if (line.startsWith('//')) return 'línea';")).toBe(true);
    expect(seen('const text = 1; // «Página»')).toBe(false);
    expect(seen('/** «Página»\n * línea */\n<!-- página -->')).toBe(false);
    expect(seen('/<!-- 1 -->/ página')).toBe(true); // the two sides do not join into a "//"
  });

  it('quiz.md does not have a word of ours that is the same in both languages', () => {
    const image = { url: 'https://0.0/1', alt: '' };
    const choice: Choice = { letter: '1', text: '2', selected: true, inputId: '3', outcome: 'correct', feedback: '4', images: [image] };
    const question: Question = {
      number: 1, slot: 1, page: 0, kind: 'single_choice', moodleType: '5', text: '6', instruction: '7', state: '8', grade: '9',
      outcome: 'correct', rightAnswer: '10', generalFeedback: '11', choices: [choice], images: [image],
    };
    const doc: QuizDocument = {
      schemaVersion: 2, kind: 'review', summary: [{ label: '1', value: '2' }], course: '3', unit: '4', title: '', section: '5',
      source: { origin: 'https://0.0', path: '/1', attemptId: 6, cmid: 7 },
      navigation: 'free',
      pages: [0],
      questions: [
        question,
        { ...question, number: 2, kind: 'multiple_choice', outcome: 'partial' },
        { ...question, number: 3, kind: 'unsupported', outcome: 'incorrect', choices: [] },
        { ...question, number: 4, outcome: 'unanswered' },
      ],
      warnings: [
        { code: 'page-unavailable', detail: '1' },
        { code: 'sequential-navigation', detail: '1' },
        { code: 'unsupported-question', detail: '3' },
        { code: 'image-not-downloaded', detail: 'https://0.0/1' },
      ],
    };
    const words = (locale: Locale) => {
      const opts = { detailed: true, generatorVersion: '1', exportedAt: '2', imagePaths: new Map<string, string>(), locale };
      const texts = [doc, { ...doc, navigation: 'sequential' as const, questions: [] }].map((d) => renderMarkdown(d, opts));
      return new Set(texts.join('\n').toLowerCase().match(/\p{L}+/gu));
    };
    const spanish = words('es');
    const shared = [...words('en')].filter((word) => spanish.has(word)).sort();
    // HTML, addresses, names, the mark of a checkbox and the "v" of the version…
    const notText = ['cmid', 'details', 'https', 'moodle', 'quiztractor', 'summary', 'v', 'x'];
    // … and the words of the catalogs that English and Spanish write the same.
    expect(shared).toEqual([...notText, 'general', 'no', 'original', 'total'].sort());
  });
});
