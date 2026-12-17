import { describe, expect, it } from 'vitest';
import { parseAnswerList } from '@/autofill/answer-list';

describe('parseAnswerList', () => {
  it('acepta las formas habituales de escribir una respuesta', () => {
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

  it('acepta letras separadas por espacios y con paréntesis', () => {
    expect(parseAnswerList('10. a) c) d)').entries).toEqual([{ number: 10, letters: ['a', 'c', 'd'], line: 1 }]);
  });

  it('quita letras repetidas conservando el orden', () => {
    expect(parseAnswerList('3. c, a, c').entries[0]!.letters).toEqual(['c', 'a']);
  });

  it('ignora líneas vacías y comentarios, y cuenta las líneas desde 1', () => {
    const { entries, errors } = parseAnswerList('# respuestas\n\n// unidad 1\n  2. b  \r\n');
    expect(errors).toEqual([]);
    expect(entries).toEqual([{ number: 2, letters: ['b'], line: 4 }]);
  });

  it('marca como formato no reconocido lo que no es número y letras', () => {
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

  it('verdadero/falso como texto: Verdadero/Falso, True/False y V/F/T (#18)', () => {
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

  it('las demás letras, las listas y los números inválidos no son verdadero/falso', () => {
    expect(parseAnswerList('1. a\n2. f, a').entries.map((e) => e.truth)).toEqual([undefined, undefined]);
    expect(parseAnswerList('3. Falso, a\n4. Verdadero falso\n0. Falso\n5. Cierto').errors.map((e) => e.text)).toEqual([
      '3. Falso, a',
      '4. Verdadero falso',
      '0. Falso',
      '5. Cierto',
    ]);
  });

  it('un error de formato guarda el número de la pregunta si se puede leer', () => {
    expect(parseAnswerList('2. 0\nhola\n0. a').errors).toStrictEqual([
      { line: 1, text: '2. 0', reason: 'format', number: 2 },
      { line: 2, text: 'hola', reason: 'format' },
      { line: 3, text: '0. a', reason: 'format' },
    ]);
  });

  it('si una pregunta aparece dos veces gana la primera y la segunda es un error', () => {
    const { entries, errors } = parseAnswerList('1. a\n2. b\n1. c');
    expect(entries.map((e) => [e.number, e.letters])).toEqual([
      [1, ['a']],
      [2, ['b']],
    ]);
    expect(errors).toEqual([{ line: 3, text: '1. c', reason: 'duplicate' }]);
  });

  it('una lista vacía no produce nada', () => {
    expect(parseAnswerList('')).toEqual({ entries: [], errors: [] });
  });
});
