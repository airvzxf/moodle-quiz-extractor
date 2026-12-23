import { describe, expect, it } from 'vitest';
import { parseAnswerList } from '@/autofill/answer-list';
import { buildFillPlan, hintLineErrors } from '@/autofill/plan';
import { parseAttemptPage } from '@/moodle/parse-page';
import { FIXTURE_URL, LAB_URL, loadFixture, loadLabFixture, type FixtureName } from '../helpers';

const plan = (name: FixtureName, text: string) =>
  buildFillPlan(parseAnswerList(text).entries, parseAttemptPage(loadFixture(name), FIXTURE_URL[name]));
const labPage = (name: string) => parseAttemptPage(loadLabFixture(name), LAB_URL[name]!);
const labPlan = (name: string, text: string) => buildFillPlan(parseAnswerList(text).entries, labPage(name));

// Lab, "Una página" (one page): 2 is true/false, 4 is single choice (8, 10, 12).
const TRUE_FALSE = [
  { letter: 'a', text: 'Verdadero' },
  { letter: 'b', text: 'Falso' },
];
const Q4_OPTIONS = [
  { letter: 'a', text: '8' },
  { letter: 'b', text: '10' },
  { letter: 'c', text: '12' },
];

describe('buildFillPlan', () => {
  it('one choice: checks only the radio of that letter', () => {
    expect(plan('dsop-02', '2. c').steps).toEqual([
      { number: 2, kind: 'single_choice', check: ['q13963:2_answer2'], uncheck: [] },
    ]);
  });

  it('several choices: checks the requested ones and unchecks the rest, in choice order', () => {
    expect(plan('dsop-02', '1. d, a').steps).toEqual([
      {
        number: 1,
        kind: 'multiple_choice',
        check: ['q13963:10_choice0', 'q13963:10_choice3'],
        uncheck: ['q13963:10_choice1', 'q13963:10_choice2'],
      },
    ]);
  });

  it('sorts steps and issues by question number', () => {
    const p = plan('dsop-02', '3. a\n2. b\n12. a\n11. a');
    expect(p.steps.map((s) => s.number)).toEqual([2, 3]);
    expect(p.issues.map((i) => i.number)).toEqual([11, 12]);
  });

  it('a question of another page is not applied and it says which page it is on', () => {
    const p = plan('multipage-free-p0', '1. a\n7. b');
    expect(p.steps.map((s) => s.number)).toEqual([1]);
    expect(p.issues).toEqual([{ number: 7, reason: 'other-page', page: 1 }]);
  });

  it('a number that does not exist in the quiz is reported', () => {
    expect(plan('dsop-02', '42. a').issues).toEqual([{ number: 42, reason: 'not-in-quiz' }]);
  });

  it('rejects letters that do not exist, several letters in a single choice question and unsupported types', () => {
    expect(plan('dsop-02', '2. z').issues).toMatchObject([{ number: 2, reason: 'unknown-letter', letter: 'z' }]);
    expect(plan('dsop-02', '2. a,b').issues).toEqual([{ number: 2, reason: 'too-many-letters' }]);
    expect(plan('edge-cases', '2. a').issues).toEqual([{ number: 2, reason: 'unsupported' }]);
    expect(plan('dsop-02', '2. z').steps).toEqual([]);
  });

  it('true/false is autofilled with a and b', () => {
    expect(plan('edge-cases', '1. b').steps).toEqual([
      { number: 1, kind: 'single_choice', check: ['q500:1_answerfalse'], uncheck: [] },
    ]);
  });

  it('a letter that does not exist suggests the choices of the question (#18)', () => {
    expect(labPlan('attempt-una-pagina', '4. z').issues).toEqual([
      { number: 4, reason: 'unknown-letter', letter: 'z', options: Q4_OPTIONS },
    ]);
  });

  it('true/false accepts Verdadero/Falso, True/False and V/F/T besides a and b (#18)', () => {
    const checks = (text: string) => labPlan('attempt-una-pagina', text);
    for (const text of ['2. Falso', '2. falso.', '2. False', '2. F', '2. f)', '2. b']) {
      expect(checks(text), text).toEqual({
        steps: [{ number: 2, kind: 'single_choice', check: ['q8:2_answerfalse'], uncheck: [] }],
        issues: [],
      });
    }
    for (const text of ['2. Verdadero', '2. TRUE', '2. V', '2. t', '2. a']) {
      expect(checks(text), text).toEqual({
        steps: [{ number: 2, kind: 'single_choice', check: ['q8:2_answertrue'], uncheck: [] }],
        issues: [],
      });
    }
    expect(labPlan('attempt-libre-p1', '3. F').steps).toEqual([
      { number: 3, kind: 'single_choice', check: ['q9:3_answerfalse'], uncheck: [] },
    ]);
  });

  it('in other questions F is the letter f: it is applied if it exists, and if not, it is a choice that does not exist', () => {
    expect(labPlan('attempt-una-pagina', '4. F').issues).toEqual([
      { number: 4, reason: 'unknown-letter', letter: 'f', options: Q4_OPTIONS },
    ]);
    const page = parseAttemptPage(loadFixture('dsop-02'), FIXTURE_URL['dsop-02']);
    const q2 = page.questions.find((q) => q.number === 2)!;
    q2.choices.push({ ...q2.choices[0]!, letter: 'e', inputId: 'choice-e' }, { ...q2.choices[0]!, letter: 'f', inputId: 'choice-f' });
    expect(buildFillPlan(parseAnswerList('2. F').entries, page).steps).toEqual([
      { number: 2, kind: 'single_choice', check: ['choice-f'], uncheck: [] },
    ]);
  });

  it('Verdadero/Falso written in a question that is not true/false suggests the choices', () => {
    expect(labPlan('attempt-una-pagina', '4. Falso')).toEqual({
      steps: [],
      issues: [{ number: 4, reason: 'not-true-false', options: Q4_OPTIONS }],
    });
    expect(plan('edge-cases', '2. Falso').issues).toEqual([{ number: 2, reason: 'unsupported' }]);
  });
});

describe('hintLineErrors', () => {
  it('adds the choices of the question to the format errors that name it (#18)', () => {
    const { errors } = parseAnswerList('2. 0\n4. Mi respuesta\n9. 1\nhola\n2. a\n2. b');
    expect(hintLineErrors(errors, labPage('attempt-una-pagina'))).toStrictEqual([
      { line: 1, text: '2. 0', reason: 'format', number: 2, options: TRUE_FALSE },
      { line: 2, text: '4. Mi respuesta', reason: 'format', number: 4, options: Q4_OPTIONS },
      { line: 3, text: '9. 1', reason: 'format', number: 9 },
      { line: 4, text: 'hola', reason: 'format' },
      { line: 6, text: '2. b', reason: 'duplicate' },
    ]);
  });

  it('without choices (unsupported type) it adds nothing', () => {
    const { errors } = parseAnswerList('2. 0');
    expect(hintLineErrors(errors, parseAttemptPage(loadFixture('edge-cases'), FIXTURE_URL['edge-cases']))).toStrictEqual([
      { line: 1, text: '2. 0', reason: 'format', number: 2 },
    ]);
  });
});
