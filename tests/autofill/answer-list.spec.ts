import { describe, expect, it } from 'vitest';
import { parseAnswerList } from '@/autofill/answer-list';

describe('parseAnswerList', () => {
  it('accepts the usual ways of writing an answer', () => {
    const { entries, errors } = parseAnswerList(['1. a)', '2) B', '3. a,c', '4 a; c', '5- d.', '6:e', '7.f'].join('\n'));
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.number, e.letters])).toEqual([
      [1, ['a']],
      [2, ['b']],
      [3, ['a', 'c']],
      [4, ['a', 'c']],
      [5, ['d']],
      [6, ['e']],
      [7, ['f']],
    ]);
  });

  it('accepts letters separated by spaces and with parentheses', () => {
    expect(parseAnswerList('10. a) c) d)').entries).toEqual([{ number: 10, letters: ['a', 'c', 'd'], line: 1 }]);
  });

  it('removes repeated letters and keeps the order', () => {
    expect(parseAnswerList('3. c, a, c').entries[0]!.letters).toEqual(['c', 'a']);
  });

  it('ignores empty lines and comments, and counts the lines from 1', () => {
    const { entries, errors } = parseAnswerList('# respuestas\n\n// unidad 1\n  2. b  \r\n');
    expect(errors).toEqual([]);
    expect(entries).toEqual([{ number: 2, letters: ['b'], line: 4 }]);
  });

  it('marks as unrecognized format whatever is not a number and letters', () => {
    const { entries, errors } = parseAnswerList(['a. 1', '5. Mi respuesta', '6.', '0. a', '7. ab', 'x'].join('\n'));
    expect(entries).toEqual([]);
    expect(errors.map((e) => [e.line, e.text, e.reason])).toEqual([
      [1, 'a. 1', 'format'],
      [2, '5. Mi respuesta', 'format'],
      [3, '6.', 'format'],
      [4, '0. a', 'format'],
      [5, '7. ab', 'format'],
      [6, 'x', 'format'],
    ]);
  });

  it('true/false as text: Verdadero/Falso, True/False and V/F/T (#18)', () => {
    const { entries, errors } = parseAnswerList(
      ['1. Verdadero', '2. falso', '3) TRUE', '4. False.', '5. V', '6. f', '7. T'].join('\n'),
    );
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.number, e.letters, e.truth])).toEqual([
      [1, [], true],
      [2, [], false],
      [3, [], true],
      [4, [], false],
      [5, ['v'], true],
      [6, ['f'], false],
      [7, ['t'], true],
    ]);
  });

  it('the other letters, the lists and the invalid numbers are not true/false', () => {
    expect(parseAnswerList('1. a\n2. f, a').entries.map((e) => e.truth)).toEqual([undefined, undefined]);
    expect(parseAnswerList('3. Falso, a\n4. Verdadero falso\n0. Falso\n5. Cierto').errors.map((e) => e.text)).toEqual([
      '3. Falso, a',
      '4. Verdadero falso',
      '0. Falso',
      '5. Cierto',
    ]);
  });

  it('a format error keeps the question number if it can be read', () => {
    expect(parseAnswerList('2. 0\nhola\n0. a').errors).toStrictEqual([
      { line: 1, text: '2. 0', reason: 'format', number: 2 },
      { line: 2, text: 'hola', reason: 'format' },
      { line: 3, text: '0. a', reason: 'format' },
    ]);
  });

  it('if a question appears twice the first one wins and the second one is an error', () => {
    const { entries, errors } = parseAnswerList('1. a\n2. b\n1. c');
    expect(entries.map((e) => [e.number, e.letters])).toEqual([
      [1, ['a']],
      [2, ['b']],
    ]);
    expect(errors).toEqual([{ line: 3, text: '1. c', reason: 'duplicate' }]);
  });

  it('an empty list gives nothing', () => {
    expect(parseAnswerList('')).toEqual({ entries: [], errors: [] });
  });
});
