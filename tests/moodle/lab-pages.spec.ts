// Real pages of Moodle 5.3 (lab, issue #12): the parser must read them just
// like the synthetic ones. Content in tools/moodle-lab/questions.xml.
import { describe, expect, it } from 'vitest';
import { parseAttemptPage, readNavigation } from '@/moodle/parse-page';
import { LAB_URL, loadLabFixture } from '../helpers';

const parse = (name: string) => parseAttemptPage(loadLabFixture(name), LAB_URL[name]!);
const summary = (name: string) =>
  parse(name).questions.map((q) => ({
    n: q.number,
    kind: q.kind,
    type: q.moodleType,
    choices: q.choices.map((c) => `${c.letter}${c.selected ? '*' : ''} ${c.text}`),
  }));

describe('Moodle 5.3 lab: attempt pages', () => {
  it('one page: single choice, true/false and a saved answer', () => {
    expect(summary('attempt-una-pagina')).toEqual([
      { n: 1, kind: 'single_choice', type: 'multichoice', choices: ['a* Linux', 'b HTTP', 'c HTML', 'd TCP'] },
      { n: 2, kind: 'single_choice', type: 'truefalse', choices: ['a Verdadero', 'b Falso'] },
      { n: 3, kind: 'single_choice', type: 'multichoice', choices: ['a Volátil', 'b Permanente', 'c Óptica'] },
      { n: 4, kind: 'single_choice', type: 'multichoice', choices: ['a 8', 'b 10', 'c 12'] },
    ]);
    const page = parse('attempt-una-pagina');
    expect(page.questions[0]!.state).toBe('Respuesta guardada');
    expect(page.questions[1]!.state).toBe('Sin responder aún');
    expect(page.questions[0]!.grade).toBe('Puntaje de 10.00');
    expect(page.questions[0]!.instruction).toBe('Seleccione una:');
    expect(page.unit).toBe('Unidad 1');
    expect(page.title).toBe('Una página');
  });

  it('several pages with free navigation: each page has its questions', () => {
    expect(parse('attempt-libre-p0').questions.map((q) => q.number)).toEqual([1, 2]);
    expect(parse('attempt-libre-p1').questions.map((q) => q.number)).toEqual([3, 4]);
    expect(parse('attempt-libre-p2').questions.map((q) => q.number)).toEqual([5, 6]);
    expect(summary('attempt-libre-p0')[1]).toEqual({
      n: 2, kind: 'multiple_choice', type: 'multichoice', choices: ['a TCP', 'b HTTP', 'c UDP', 'd FTP'],
    });
    expect(parse('attempt-libre-p0').questions[1]!.instruction).toBe('Seleccione una o más de una:');
  });

  it('free navigation: all the pages and the current page', () => {
    const nav = readNavigation(loadLabFixture('attempt-libre-p1'));
    expect(nav.mode).toBe('free');
    expect(nav.pages).toEqual([0, 1, 2]);
    expect(nav.currentPage).toBe(1);
    expect(nav.entries).toEqual([
      { number: 1, page: 0 }, { number: 2, page: 0 }, { number: 3, page: 1 },
      { number: 4, page: 1 }, { number: 5, page: 2 }, { number: 6, page: 2 },
    ]);
  });

  it('sequential navigation: Moodle uses <span class="qnbutton sequential">, not links', () => {
    const nav = readNavigation(loadLabFixture('attempt-secuencial'));
    expect(nav.mode).toBe('sequential');
    expect(nav.pages).toEqual([0, 1]);
    expect(nav.currentPage).toBe(0);
    expect(nav.entries).toEqual([
      { number: 1, page: 0 }, { number: 2, page: 0 }, { number: 3, page: 1 }, { number: 4, page: 1 },
    ]);
  });

  it('images of pluginfile.php in the question text and in the choices, without query', () => {
    const [diagram, colors] = parse('attempt-imagenes').questions;
    expect(diagram!.images).toHaveLength(1);
    expect(diagram!.images[0]!.alt).toBe('Diagrama de red');
    expect(diagram!.images[0]!.url).toMatch(/^https:\/\/moodle\.example\.test\/pluginfile\.php\/.+\/diagrama%20red\.png$/);
    expect(colors!.choices.map((c) => [c.letter, c.text, c.images.map((i) => i.alt)])).toEqual([
      ['a', '', ['Opción roja']],
      ['b', '', ['Opción verde']],
      ['c', 'Ninguna de las anteriores', []],
    ]);
    expect(colors!.choices[1]!.images[0]!.url).toMatch(/\/question\/answer\/.+\/verde\.png$/);
  });

  it('unsupported types: recognized as unsupported with their Moodle type', () => {
    expect(parse('attempt-no-soportadas').questions.map((q) => [q.kind, q.moodleType])).toEqual([
      ['single_choice', 'multichoice'],
      ['unsupported', 'match'],
      ['unsupported', 'shortanswer'],
      ['unsupported', 'numerical'],
      ['unsupported', 'essay'],
      ['unsupported', 'gapselect'],
      ['unsupported', 'multianswer'],
    ]);
  });
});
