import { describe, expect, it } from 'vitest';
import { parseAnswerList } from '@/autofill/answer-list';
import { buildFillPlan, hintLineErrors } from '@/autofill/plan';
import { parseAttemptPage } from '@/moodle/parse-page';
import { FIXTURE_URL, LAB_URL, loadFixture, loadLabFixture, type FixtureName } from '../helpers';

const plan = (name: FixtureName, text: string) =>
  buildFillPlan(parseAnswerList(text).entries, parseAttemptPage(loadFixture(name), FIXTURE_URL[name]));
const labPage = (name: string) => parseAttemptPage(loadLabFixture(name), LAB_URL[name]!);
const labPlan = (name: string, text: string) => buildFillPlan(parseAnswerList(text).entries, labPage(name));

// Laboratorio, «Una página»: 2 es verdadero/falso, 4 es de opción única (8, 10, 12).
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
  it('una opción: marca sólo el radio de esa letra', () => {
    expect(plan('dsop-02', '2. c').steps).toEqual([
      { number: 2, kind: 'single_choice', check: ['q13963:2_answer2'], uncheck: [] },
    ]);
  });

  it('varias opciones: marca las pedidas y desmarca el resto, en orden de opciones', () => {
    expect(plan('dsop-02', '1. d, a').steps).toEqual([
      {
        number: 1,
        kind: 'multiple_choice',
        check: ['q13963:10_choice0', 'q13963:10_choice3'],
        uncheck: ['q13963:10_choice1', 'q13963:10_choice2'],
      },
    ]);
  });

  it('ordena pasos y problemas por número de pregunta', () => {
    const p = plan('dsop-02', '3. a\n2. b\n12. a\n11. a');
    expect(p.steps.map((s) => s.number)).toEqual([2, 3]);
    expect(p.issues.map((i) => i.number)).toEqual([11, 12]);
  });

  it('una pregunta de otra página no se aplica y dice en qué página está', () => {
    const p = plan('multipage-free-p0', '1. a\n7. b');
    expect(p.steps.map((s) => s.number)).toEqual([1]);
    expect(p.issues).toEqual([{ number: 7, reason: 'other-page', page: 1 }]);
  });

  it('un número que no existe en el cuestionario se informa', () => {
    expect(plan('dsop-02', '42. a').issues).toEqual([{ number: 42, reason: 'not-in-quiz' }]);
  });

  it('rechaza letras inexistentes, varias letras en una de opción única y tipos no soportados', () => {
    expect(plan('dsop-02', '2. z').issues).toMatchObject([{ number: 2, reason: 'unknown-letter', letter: 'z' }]);
    expect(plan('dsop-02', '2. a,b').issues).toEqual([{ number: 2, reason: 'too-many-letters' }]);
    expect(plan('edge-cases', '2. a').issues).toEqual([{ number: 2, reason: 'unsupported' }]);
    expect(plan('dsop-02', '2. z').steps).toEqual([]);
  });

  it('verdadero/falso se autollena con a y b', () => {
    expect(plan('edge-cases', '1. b').steps).toEqual([
      { number: 1, kind: 'single_choice', check: ['q500:1_answerfalse'], uncheck: [] },
    ]);
  });

  it('una letra inexistente sugiere las opciones de la pregunta (#18)', () => {
    expect(labPlan('attempt-una-pagina', '4. z').issues).toEqual([
      { number: 4, reason: 'unknown-letter', letter: 'z', options: Q4_OPTIONS },
    ]);
  });

  it('verdadero/falso acepta Verdadero/Falso, True/False y V/F/T además de a y b (#18)', () => {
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

  it('en otras preguntas F es la letra f: se aplica si existe y si no, es una opción inexistente', () => {
    expect(labPlan('attempt-una-pagina', '4. F').issues).toEqual([
      { number: 4, reason: 'unknown-letter', letter: 'f', options: Q4_OPTIONS },
    ]);
    const page = parseAttemptPage(loadFixture('dsop-02'), FIXTURE_URL['dsop-02']);
    const q2 = page.questions.find((q) => q.number === 2)!;
    q2.choices.push({ ...q2.choices[0]!, letter: 'e', inputId: 'opcion-e' }, { ...q2.choices[0]!, letter: 'f', inputId: 'opcion-f' });
    expect(buildFillPlan(parseAnswerList('2. F').entries, page).steps).toEqual([
      { number: 2, kind: 'single_choice', check: ['opcion-f'], uncheck: [] },
    ]);
  });

  it('Verdadero/Falso escrito en una pregunta que no es de verdadero/falso sugiere las opciones', () => {
    expect(labPlan('attempt-una-pagina', '4. Falso')).toEqual({
      steps: [],
      issues: [{ number: 4, reason: 'not-true-false', options: Q4_OPTIONS }],
    });
    expect(plan('edge-cases', '2. Falso').issues).toEqual([{ number: 2, reason: 'unsupported' }]);
  });
});

describe('hintLineErrors', () => {
  it('añade las opciones de la pregunta a los errores de formato que la nombran (#18)', () => {
    const { errors } = parseAnswerList('2. 0\n4. Mi respuesta\n9. 1\nhola\n2. a\n2. b');
    expect(hintLineErrors(errors, labPage('attempt-una-pagina'))).toStrictEqual([
      { line: 1, text: '2. 0', reason: 'format', number: 2, options: TRUE_FALSE },
      { line: 2, text: '4. Mi respuesta', reason: 'format', number: 4, options: Q4_OPTIONS },
      { line: 3, text: '9. 1', reason: 'format', number: 9 },
      { line: 4, text: 'hola', reason: 'format' },
      { line: 6, text: '2. b', reason: 'duplicate' },
    ]);
  });

  it('sin opciones (tipo no soportado) no añade nada', () => {
    const { errors } = parseAnswerList('2. 0');
    expect(hintLineErrors(errors, parseAttemptPage(loadFixture('edge-cases'), FIXTURE_URL['edge-cases']))).toStrictEqual([
      { line: 1, text: '2. 0', reason: 'format', number: 2 },
    ]);
  });
});
