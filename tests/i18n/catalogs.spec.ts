import { describe, expect, it } from 'vitest';
import { messagesFor, type Locale } from '@/i18n/locale';

type Leaf = string | ((...args: never[]) => string);

/** "page.tagline" → text or function, at every depth. */
function leaves(node: object, path = ''): Map<string, Leaf> {
  return new Map(
    Object.entries(node).flatMap(([key, value]: [string, Leaf | object]): [string, Leaf][] => {
      const at = path ? `${path}.${key}` : key;
      return typeof value === 'object' ? [...leaves(value, at)] : [[at, value]];
    }),
  );
}
const en = leaves(messagesFor('en'));
const es = leaves(messagesFor('es'));

/** Values that work for any parameter: they are read as a number, a text and a list. */
function write(leaf: Leaf, n: number): string {
  if (typeof leaf === 'string') return leaf;
  const value = Object.assign(Array.from({ length: n }, (_, i) => i + 1), { toString: () => String(n), valueOf: () => n });
  return leaf(...(Array.from({ length: leaf.length }, () => value) as never[]));
}

describe('catalogs', () => {
  it('have the same keys at every depth', () => {
    expect([...es.keys()].sort()).toEqual([...en.keys()].sort());
    expect(en.size).toBeGreaterThan(80);
  });

  it('each key is of the same kind in both: a text, or a function with the same parameters', () => {
    const kinds = (catalog: Map<string, Leaf>) =>
      Object.fromEntries([...catalog].map(([key, leaf]) => [key, typeof leaf === 'function' ? leaf.length : 'text']));
    expect(kinds(es)).toEqual(kinds(en));
  });

  it('no text is empty or has spaces left over', () => {
    // These are added after another sentence, so they start with a space on purpose.
    const CONTINUE = ['status.sequential', 'fill.formatHint', 'fill.options'];
    for (const [key, leaf] of [...en, ...es]) {
      const text = write(leaf, 2);
      expect(text.trim(), key).not.toBe('');
      expect(text, key).toBe(CONTINUE.includes(key) ? ` ${text.trim()}` : text.trim());
      expect(text, key).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it('no text is the same in both languages: nothing was left without translating', () => {
    const same = [...en].filter(([key, leaf]) => [0, 1, 2].some((n) => write(leaf, n) === write(es.get(key)!, n)));
    // If a text must be the same in both, its key goes in this list.
    expect(same.map(([key]) => key)).toEqual([]);
  });

  it('each language uses its own quotes and punctuation', () => {
    for (const [key, leaf] of en) expect(write(leaf, 2), key).not.toMatch(/[«»¿¡áéíóúñ]/i);
    for (const [key, leaf] of es) expect(write(leaf, 2), key).not.toMatch(/[“”]/);
  });

  it.each(['en', 'es'] as const)('the parts of the file names are safe (%s)', (locale) => {
    for (const part of Object.values(messagesFor(locale).file)) expect(part).toMatch(/^[a-z0-9-]+$/);
  });

  it.each(['en', 'es'] as const)('the message that names the download button names it as it is (%s)', (locale) => {
    const t = messagesFor(locale);
    expect(t.export.interrupted).toMatch(new RegExp(`[“«]${t.page.exportButton}[”»]`));
  });
});

describe('singular and plural', () => {
  const COUNTS = [0, 1, 2];
  const list = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  const texts = (locale: Locale) => {
    const t = messagesFor(locale);
    return {
      review: COUNTS.map((n) => t.status.review('X', n)),
      here: [[1, 1], [1, 6], [2, 6], [0, 0]].map(([here, total]) => t.status.attempt('X', t.status.singlePage, here!, total!)),
      complete: COUNTS.map((n) => t.export.complete(n, 'x.zip')),
      inProgress: COUNTS.map((n) => t.export.inProgress(n, 'x.zip').split('.')[0]),
      requested: COUNTS.map((n) => t.export.requested(n, 'x.zip').split('.')[0]),
      applied: [1, 2].map((n) => t.fill.applied(list(n))),
      applicable: [1, 2].map((n) => t.fill.applicable(list(n))),
      outcome: Object.values(t.markdown.outcome).map((write) => COUNTS.map(write).join(', ')),
    };
  };

  it('English', () => {
    expect(texts('en')).toEqual({
      review: ['Review: X · 0 questions', 'Review: X · 1 question', 'Review: X · 2 questions'],
      here: [
        'X — Single page · 1 of 1 question here',
        'X — Single page · 1 of 6 questions here',
        'X — Single page · 2 of 6 questions here',
        'X — Single page · 0 of 0 questions here',
      ],
      complete: ['Done: 0 questions in x.zip.', 'Done: 1 question in x.zip.', 'Done: 2 questions in x.zip.'],
      inProgress: [
        'The download is still in progress: 0 questions in x',
        'The download is still in progress: 1 question in x',
        'The download is still in progress: 2 questions in x',
      ],
      requested: ['ZIP ready: 0 questions in x', 'ZIP ready: 1 question in x', 'ZIP ready: 2 questions in x'],
      applied: ['Applied on this page: 1.', 'Applied on this page: 1, 2.'],
      applicable: ['Can be applied on this page: 1.', 'Can be applied on this page: 1, 2.'],
      outcome: [
        '0 correct, 1 correct, 2 correct',
        '0 partially correct, 1 partially correct, 2 partially correct',
        '0 incorrect, 1 incorrect, 2 incorrect',
        '0 not answered, 1 not answered, 2 not answered',
      ],
    });
  });

  it('Spanish', () => {
    expect(texts('es')).toEqual({
      review: ['Revisión: X · 0 preguntas', 'Revisión: X · 1 pregunta', 'Revisión: X · 2 preguntas'],
      here: [
        'X — Una sola página · 1 de 1 pregunta aquí',
        'X — Una sola página · 1 de 6 preguntas aquí',
        'X — Una sola página · 2 de 6 preguntas aquí',
        'X — Una sola página · 0 de 0 preguntas aquí',
      ],
      complete: ['Listo: 0 preguntas en x.zip.', 'Listo: 1 pregunta en x.zip.', 'Listo: 2 preguntas en x.zip.'],
      inProgress: [
        'La descarga sigue en curso: 0 preguntas en x',
        'La descarga sigue en curso: 1 pregunta en x',
        'La descarga sigue en curso: 2 preguntas en x',
      ],
      requested: ['ZIP preparado: 0 preguntas en x', 'ZIP preparado: 1 pregunta en x', 'ZIP preparado: 2 preguntas en x'],
      applied: ['Aplicada en esta página: 1.', 'Aplicadas en esta página: 1, 2.'],
      applicable: ['Se puede aplicar en esta página: 1.', 'Se pueden aplicar en esta página: 1, 2.'],
      outcome: [
        '0 correctas, 1 correcta, 2 correctas',
        '0 parcialmente correctas, 1 parcialmente correcta, 2 parcialmente correctas',
        '0 incorrectas, 1 incorrecta, 2 incorrectas',
        '0 sin contestar, 1 sin contestar, 2 sin contestar',
      ],
    });
  });
});
