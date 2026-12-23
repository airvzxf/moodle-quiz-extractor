import { describe, expect, it } from 'vitest';
import { isAttemptUrl, parseAttemptPage, readNavigation } from '@/moodle/parse-page';
import { FIXTURE_URL, loadFixture, ORIGIN, REAL_FIXTURES } from '../helpers';

const parse = (name: keyof typeof FIXTURE_URL) => parseAttemptPage(loadFixture(name), FIXTURE_URL[name]);

describe('isAttemptUrl', () => {
  it('recognizes the attempt page with or without parameters', () => {
    expect(isAttemptUrl(`${ORIGIN}/mod/quiz/attempt.php?attempt=1&cmid=2&page=3`)).toBe(true);
    expect(isAttemptUrl(`${ORIGIN}/moodle/mod/quiz/attempt.php`)).toBe(true);
  });

  it('rejects other Moodle pages and invalid URLs', () => {
    expect(isAttemptUrl(`${ORIGIN}/mod/quiz/summary.php?attempt=1`)).toBe(false);
    expect(isAttemptUrl(`${ORIGIN}/mod/quiz/view.php?id=1`)).toBe(false);
    expect(isAttemptUrl('not a url')).toBe(false);
  });
});

describe('parseAttemptPage with the real quizzes', () => {
  it.each(REAL_FIXTURES)('%s has 10 questions numbered from 1 to 10 in order', (name) => {
    expect(parse(name).questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('reads course, unit, title and section from the header', () => {
    const page = parse('dsop-02');
    expect(page.course).toBe('02 – Sistemas operativos – DSOP');
    expect(page.unit).toBe('Unidad 1');
    expect(page.title).toBe('Actividad 1. Cuestionario');
    expect(page.section).toBe('Actividad 1. Cuestionario');
  });

  it('leaves the title empty when the page has none: the text that replaces it is not data', () => {
    const doc = loadFixture('dsop-02');
    doc.querySelector('.page-header-headings h1')!.remove();
    doc.title = '';
    expect(parseAttemptPage(doc, FIXTURE_URL['dsop-02']).title).toBe('');
  });

  it('leaves the section as null when the page does not have it', () => {
    expect(parse('ddoo-02').section).toBeNull();
  });

  it('reads the attempt and the module from the URL', () => {
    const page = parse('dsop-02');
    expect(page.attemptId).toBe(13963);
    expect(page.cmid).toBe(11256);
  });

  it('uses the form when the URL has no attempt or cmid', () => {
    const page = parseAttemptPage(loadFixture('dsop-02'), `${ORIGIN}/mod/quiz/attempt.php`);
    expect(page.attemptId).toBe(13963);
    expect(page.cmid).toBe(11256);
  });

  it('classifies the questions by their controls: radio is one choice, checkbox is several', () => {
    const kinds = parse('dsop-02').questions.map((q) => q.kind);
    expect(kinds[0]).toBe('multiple_choice');
    expect(kinds.slice(1).every((k) => k === 'single_choice')).toBe(true);
  });

  it('the "flag question" checkboxes do not turn a question into one with several answers', () => {
    expect(parse('ddoo-01').questions.every((q) => q.kind === 'single_choice')).toBe(true);
  });

  it('extracts letter, text and id of each choice without the control "Borrar mi elección"', () => {
    const q2 = parse('dsop-02').questions[1]!;
    expect(q2.choices.map((c) => [c.letter, c.text, c.inputId])).toEqual([
      ['a', '1A, 2C, 3D, 4B', 'q13963:2_answer0'],
      ['b', '1C, 2A, 3D, 4B', 'q13963:2_answer1'],
      ['c', '1D, 2B, 3A, 4C', 'q13963:2_answer2'],
      ['d', '1B, 2A, 3C, 4D', 'q13963:2_answer3'],
    ]);
    expect(q2.choices.every((c) => !c.selected)).toBe(true);
  });

  it('reads question text, image without query, instruction, grade, state, slot and Moodle type', () => {
    const q2 = parse('dsop-02').questions[1]!;
    expect(q2.text).toBe('Relaciona las siguientes columnas:');
    expect(q2.images).toEqual([
      {
        url: `${ORIGIN}/pluginfile.php/11978/question/questiontext/13963/2/5896/A2_Examen_U1.png`,
        alt: 'Unir elementos segun corresponda la descripción',
      },
    ]);
    expect(q2.instruction).toBe('Seleccione una:');
    expect(q2.grade).toBe('Puntaje de 10.00');
    expect(q2.state).toBe('Sin responder aún');
    expect(q2.slot).toBe(2);
    expect(q2.moodleType).toBe('multichoice');
    expect(q2.page).toBe(0);
  });
});

describe('parseAttemptPage with edge cases', () => {

  it('skips the information blocks without a number', () => {
    const page = parse('edge-cases');
    expect(page.questions.map((q) => q.number)).toEqual([1, 2, 3, 4]);
  });

  it('with only two breadcrumbs there is a course but no unit', () => {
    const page = parse('edge-cases');
    expect(page.course).toBe('Curso de prueba');
    expect(page.unit).toBeNull();
  });

  it('true/false without letters gets a and b in order and keeps what is checked', () => {
    const page = parse('edge-cases');
    const tf = page.questions[0]!;
    expect(tf.kind).toBe('single_choice');
    expect(tf.moodleType).toBe('truefalse');
    expect(tf.choices.map((c) => [c.letter, c.text, c.selected])).toEqual([
      ['a', 'Verdadero', true],
      ['b', 'Falso', false],
    ]);
    expect(tf.instruction).toBe('Seleccione uno:');
  });

  it('a short answer question is unsupported and has no choices', () => {
    const page = parse('edge-cases');
    const sa = page.questions[1]!;
    expect(sa.kind).toBe('unsupported');
    expect(sa.moodleType).toBe('shortanswer');
    expect(sa.choices).toEqual([]);
    expect(sa.text).toBe('¿Cuál es el comando para listar archivos?');
    expect(sa.instruction).toBeNull();
  });

  it('resolves relative images, removes the query and keeps those of another domain', () => {
    const page = parse('edge-cases');
    const q3 = page.questions[2]!;
    expect(q3.images).toEqual([
      { url: `${ORIGIN}/pluginfile.php/1/question/questiontext/500/4/9/diagrama%20red.png`, alt: 'Diagrama de red' },
      { url: 'https://cdn.example.org/logo.png', alt: 'Logo externo' },
    ]);
    expect(q3.choices[0]).toEqual({
      letter: 'a',
      text: '',
      selected: false,
      outcome: null,
      feedback: null,
      inputId: 'q500:4_answer0',
      images: [{ url: `${ORIGIN}/pluginfile.php/1/question/answer/500/4/11/opcion.png`, alt: 'Opción con imagen' }],
    });
  });

  it('marks as selected the checkboxes that were already checked', () => {
    const page = parse('edge-cases');
    const q4 = page.questions[3]!;
    expect(q4.kind).toBe('multiple_choice');
    expect(q4.choices.map((c) => c.selected)).toEqual([true, false, true]);
    expect(q4.choices[2]!.text).toBe('UDP.');
  });
});

describe('readNavigation', () => {
  it('a single free page: all the questions on page 0', () => {
    const nav = readNavigation(loadFixture('dsop-02'));
    expect(nav.entries).toHaveLength(10);
    expect(nav.pages).toEqual([0]);
    expect(nav.currentPage).toBe(0);
    expect(nav.mode).toBe('free');
  });

  it('several pages: knows which page each question is on and which one is shown', () => {
    const nav = readNavigation(loadFixture('multipage-free-p1'));
    expect(nav.pages).toEqual([0, 1]);
    expect(nav.currentPage).toBe(1);
    expect(nav.entries.filter((e) => e.page === 1).map((e) => e.number)).toEqual([6, 7, 8, 9, 10]);
  });

  it('without the class free the navigation is sequential', () => {
    expect(readNavigation(loadFixture('multipage-seq-p0')).mode).toBe('sequential');
  });

  it('ignores the "i" button of the information blocks', () => {
    expect(readNavigation(loadFixture('edge-cases')).entries.map((e) => e.number)).toEqual([1, 2, 3, 4]);
  });

  it('without a navigation block it uses the current page and sequential mode', () => {
    const nav = readNavigation(
      new DOMParser().parseFromString('<input type="hidden" name="thispage" value="2">', 'text/html'),
    );
    expect(nav).toEqual({ entries: [], pages: [2], currentPage: 2, mode: 'sequential' });
  });
});
