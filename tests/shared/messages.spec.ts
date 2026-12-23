import { describe, expect, it } from 'vitest';
import { messagesFor, type Messages } from '@/i18n/locale';
import { describeDownload, describeFailure, describeIssue, describeLineError, describeWarning } from '@/shared/messages';

/** The same message in both languages: [English, Spanish]. */
const both = (describe: (t: Messages) => string) => [describe(messagesFor('en')), describe(messagesFor('es'))];

describe('messages for the person', () => {
  it('shows the pages counting from 1', () => {
    expect(both((t) => describeWarning({ code: 'page-unavailable', detail: '1' }, t))).toEqual([
      'Page 2 could not be read.',
      'No se pudo leer la página 2.',
    ]);
    expect(both((t) => describeWarning({ code: 'sequential-navigation', detail: '0' }, t))).toEqual([
      'Sequential navigation: only page 1 was exported.',
      'Navegación secuencial: sólo se exportó la página 1.',
    ]);
    expect(both((t) => describeIssue({ number: 7, reason: 'other-page', page: 1 }, t))).toEqual([
      'Question 7: it is on page 2. Go to that page and apply again.',
      'Pregunta 7: está en la página 2. Ve a esa página y vuelve a aplicar.',
    ]);
  });

  it('describes each export warning', () => {
    expect(both((t) => describeWarning({ code: 'unsupported-question', detail: '2' }, t))).toEqual([
      'Question 2 has an unsupported type; it was exported without options.',
      'La pregunta 2 tiene un tipo no soportado; se exportó sin opciones.',
    ]);
    expect(both((t) => describeWarning({ code: 'image-not-downloaded', detail: 'https://x.test/a.png' }, t))).toEqual([
      'The image https://x.test/a.png was not downloaded; the original URL is linked instead.',
      'No se descargó la imagen https://x.test/a.png; se enlaza la dirección original.',
    ]);
  });

  it('describes how the download ended and only says "Done" if it finished', () => {
    expect(both((t) => describeDownload('complete', 5, 'x.zip', t))).toEqual([
      'Done: 5 questions in x.zip.',
      'Listo: 5 preguntas en x.zip.',
    ]);
    expect(both((t) => describeDownload('interrupted', 5, 'x.zip', t))).toEqual([
      'The ZIP could not be downloaded. Click “Download ZIP” to try again.',
      'No se pudo descargar el ZIP. Pulsa «Descargar ZIP» para volver a intentarlo.',
    ]);
    expect(both((t) => describeDownload('in_progress', 5, 'x.zip', t))).toEqual([
      "The download is still in progress: 5 questions in x.zip. Check the browser's downloads to see if it finishes.",
      'La descarga sigue en curso: 5 preguntas en x.zip. Mira en las descargas del navegador si termina.',
    ]);
    expect(both((t) => describeDownload('requested', 5, 'x.zip', t))).toEqual([
      'ZIP ready: 5 questions in x.zip. Confirm the download in Firefox.',
      'ZIP preparado: 5 preguntas en x.zip. Confirma la descarga en Firefox.',
    ]);
  });

  it('describes each problem of the autofill', () => {
    expect(both((t) => describeIssue({ number: 9, reason: 'not-in-quiz' }, t))).toEqual([
      'Question 9: it does not exist in this quiz.',
      'Pregunta 9: no existe en este cuestionario.',
    ]);
    expect(both((t) => describeIssue({ number: 4, reason: 'unsupported' }, t))).toEqual([
      'Question 4: its type cannot be autofilled.',
      'Pregunta 4: su tipo no se puede autollenar.',
    ]);
    expect(both((t) => describeIssue({ number: 3, reason: 'unknown-letter', letter: 'z' }, t))).toEqual([
      'Question 3: option “z” does not exist.',
      'Pregunta 3: la opción «z» no existe.',
    ]);
    expect(both((t) => describeIssue({ number: 1, reason: 'too-many-letters' }, t))).toEqual([
      'Question 1: it takes a single answer and the list has more than one.',
      'Pregunta 1: admite una sola respuesta y la lista trae varias.',
    ]);
    expect(both((t) => describeLineError({ line: 4, text: '4. hello', reason: 'format' }, t))).toEqual([
      'Line 4: format not recognized (“4. hello”).',
      'Línea 4: formato no reconocido («4. hello»).',
    ]);
    expect(both((t) => describeLineError({ line: 3, text: '1. b', reason: 'duplicate' }, t))).toEqual([
      'Line 3: that question already had an answer on an earlier line.',
      'Línea 3: esa pregunta ya tenía respuesta en una línea anterior.',
    ]);
    expect(both((t) => describeFailure({ number: 1, reason: 'missing-input' }, t))).toEqual([
      'Question 1: its control was not found on the page.',
      'Pregunta 1: no se encontró el control en la página.',
    ]);
    expect(both((t) => describeFailure({ number: 1, reason: 'not-confirmed' }, t))).toEqual([
      'Question 1: the selection could not be confirmed.',
      'Pregunta 1: no se pudo confirmar la selección.',
    ]);
  });

  it('suggests the valid choices, exactly as Moodle writes them, and an example (#18)', () => {
    const trueFalse = [
      { letter: 'a', text: 'Verdadero' },
      { letter: 'b', text: 'Falso' },
    ];
    const numbers = [{ letter: 'a', text: '8' }, { letter: 'b', text: '10' }];
    expect(both((t) => describeIssue({ number: 2, reason: 'unknown-letter', letter: 'c', options: trueFalse }, t))).toEqual([
      'Question 2: option “c” does not exist. Options: a. Verdadero · b. Falso.',
      'Pregunta 2: la opción «c» no existe. Opciones: a. Verdadero · b. Falso.',
    ]);
    expect(both((t) => describeIssue({ number: 1, reason: 'not-true-false', options: numbers }, t))).toEqual([
      'Question 1: it is not true/false; answer with the letter. Options: a. 8 · b. 10.',
      'Pregunta 1: no es de verdadero/falso; responde con la letra. Opciones: a. 8 · b. 10.',
    ]);
    expect(both((t) => describeLineError({ line: 2, text: '2. 0', reason: 'format', number: 2, options: trueFalse }, t))).toEqual([
      'Line 2: format not recognized (“2. 0”). Options for question 2: a. Verdadero · b. Falso. Example: “2. a”.',
      'Línea 2: formato no reconocido («2. 0»). Opciones de la pregunta 2: a. Verdadero · b. Falso. Ejemplo: «2. a».',
    ]);
    expect(both((t) => describeLineError({ line: 3, text: '9. 0', reason: 'format', number: 9 }, t))).toEqual([
      'Line 3: format not recognized (“9. 0”).',
      'Línea 3: formato no reconocido («9. 0»).',
    ]);
  });

  it('shortens long choices, leaves only the letter if there is no text and does not repeat the final period', () => {
    const options = [
      { letter: 'a', text: 'Un sistema operativo que administra la memoria virtual' },
      { letter: 'b', text: '' },
      { letter: 'c', text: 'Ninguna de las anteriores.' },
    ];
    const list = 'a. Un sistema operativo que administra la… · b. · c. Ninguna de las anteriores.';
    expect(both((t) => describeIssue({ number: 5, reason: 'unknown-letter', letter: 'e', options }, t))).toEqual([
      `Question 5: option “e” does not exist. Options: ${list}`,
      `Pregunta 5: la opción «e» no existe. Opciones: ${list}`,
    ]);
  });
});
