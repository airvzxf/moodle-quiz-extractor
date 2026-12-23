// The samples of the README are what the code writes, byte for byte.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hintLineErrors, buildFillPlan } from '@/autofill/plan';
import { parseAnswerList } from '@/autofill/answer-list';
import type { ParsedPage, Question, QuizDocument } from '@/domain/types';
import { renderMarkdown } from '@/export/markdown';
import { messagesFor } from '@/i18n/locale';
import { describeIssue, describeLineError } from '@/shared/messages';

const README = readFileSync(join(process.cwd(), 'README.md'), 'utf8');
const blocks = (language: string) => [...README.matchAll(new RegExp(`\`\`\`${language}\\n([^]*?)\`\`\``, 'g'))].map((m) => m[1]!);

function question(number: number, text: string, choices: string[], rest: Partial<Question> = {}): Question {
  return {
    number, slot: number, page: 0, kind: 'single_choice', moodleType: 'multichoice', text,
    instruction: 'Select one:', state: 'Not yet answered', grade: 'Marked out of 10.00',
    outcome: null, rightAnswer: null, generalFeedback: null, images: [],
    choices: choices.map((choice, i) => ({
      letter: 'abc'[i]!, text: choice, selected: false, inputId: `q1:${number}_answer${i}`, outcome: null, feedback: null, images: [],
    })),
    ...rest,
  };
}

describe('samples of the README', () => {
  it('format of the Markdown', () => {
    const image = { url: 'https://moodle.example.test/pluginfile.php/1/parts-and-jobs.png', alt: 'Two columns: parts and jobs' };
    const doc: QuizDocument = {
      schemaVersion: 2, kind: 'attempt', summary: [],
      course: 'Introduction to computing', unit: 'Unit 1', title: 'Parts of a computer', section: null,
      source: { origin: 'https://moodle.example.test', path: '/mod/quiz/attempt.php', attemptId: 1, cmid: 2 },
      navigation: 'free', pages: [0], warnings: [],
      questions: [
        question(1, 'Match each part with its job:', ['1A, 2C, 3B', '1C, 2A, 3B', '1B, 2A, 3C'], { images: [image] }),
        question(2, 'Which of these are input devices?', ['Keyboard', 'Screen', 'Mouse'], { kind: 'multiple_choice' }),
      ],
    };
    const written = renderMarkdown(doc, {
      detailed: false, locale: 'en', generatorVersion: '0.3.0', exportedAt: '2026-12-23T18:00:00.000Z',
      imagePaths: new Map([[image.url, 'quiz/parts-and-jobs.png']]),
    });
    expect(blocks('markdown')).toEqual([written]);
  });

  it('messages of the answers that cannot be applied', () => {
    const page = {
      questions: [
        question(2, 'The kernel is part of the operating system.', ['True', 'False'], { moodleType: 'truefalse' }),
        question(3, 'RAM memory is:', ['Volatile', 'Permanent', 'Optical']),
      ],
      navigation: { entries: [], pages: [0], currentPage: 0, mode: 'free' },
    } as unknown as ParsedPage;
    const parsed = parseAnswerList('1. a\n2. 0\n3. e');
    const t = messagesFor('en');
    const messages = [
      ...hintLineErrors(parsed.errors, page).map((e) => describeLineError(e, t)),
      ...buildFillPlan(parsed.entries.filter((e) => e.number > 1), page).issues.map((i) => describeIssue(i, t)),
    ];
    expect(blocks('text')).toContain(`${messages.join('\n')}\n`);
  });

  it('the sample of the answer list is valid', () => {
    const sample = blocks('text').find((block) => block.startsWith('1. a\n'))!;
    const { entries, errors } = parseAnswerList(sample);
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.number, e.letters.join('') || e.truth])).toEqual([[1, 'a'], [2, 'c'], [3, 'ac'], [4, 'bd'], [5, false]]);
  });
});
