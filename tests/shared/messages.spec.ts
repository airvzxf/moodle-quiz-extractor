import { describe, expect, it } from 'vitest';
import { describeDownload, describeFailure, describeIssue, describeLineError, describeWarning } from '@/shared/messages';

describe('messages for the person', () => {
  it('shows the pages counting from 1', () => {
    expect(describeWarning({ code: 'page-unavailable', detail: '1' })).toBe('No se pudo leer la página 2.');
    expect(describeWarning({ code: 'sequential-navigation', detail: '0' })).toBe(
      'Navegación secuencial: sólo se exportó la página 1.',
    );
    expect(describeIssue({ number: 7, reason: 'other-page', page: 1 })).toBe(
      'Pregunta 7: está en la página 2. Ve a esa página y vuelve a aplicar.',
    );
  });

  it('describes each export warning', () => {
    expect(describeWarning({ code: 'unsupported-question', detail: '2' })).toBe(
      'La pregunta 2 tiene un tipo no soportado; se exportó sin opciones.',
    );
    expect(describeWarning({ code: 'image-not-downloaded', detail: 'https://x.test/a.png' })).toBe(
      'No se descargó la imagen https://x.test/a.png; se enlaza la dirección original.',
    );
  });

  it('describes how the download ended and only says "Listo" if it finished', () => {
    expect(describeDownload('complete', 5, 'x.zip')).toBe('Listo: 5 preguntas en x.zip.');
    expect(describeDownload('interrupted', 5, 'x.zip')).toBe(
      'No se pudo descargar el ZIP. Pulsa «Descargar ZIP» para volver a intentarlo.',
    );
    expect(describeDownload('in_progress', 5, 'x.zip')).toBe(
      'La descarga sigue en curso: 5 preguntas en x.zip. Mira en las descargas del navegador si termina.',
    );
    expect(describeDownload('requested', 5, 'x.zip')).toBe(
      'ZIP preparado: 5 preguntas en x.zip. Confirma la descarga en Firefox.',
    );
  });

  it('describes each problem of the autofill', () => {
    expect(describeIssue({ number: 3, reason: 'not-in-quiz' })).toBe('Pregunta 3: no existe en este cuestionario.');
    expect(describeIssue({ number: 3, reason: 'unsupported' })).toBe('Pregunta 3: su tipo no se puede autollenar.');
    expect(describeIssue({ number: 3, reason: 'unknown-letter', letter: 'z' })).toBe('Pregunta 3: la opción «z» no existe.');
    expect(describeIssue({ number: 3, reason: 'too-many-letters' })).toBe(
      'Pregunta 3: admite una sola respuesta y la lista trae varias.',
    );
    expect(describeLineError({ line: 4, text: '4. hola', reason: 'format' })).toBe('Línea 4: formato no reconocido («4. hola»).');
    expect(describeLineError({ line: 5, text: '1. b', reason: 'duplicate' })).toBe(
      'Línea 5: esa pregunta ya tenía respuesta en una línea anterior.',
    );
    expect(describeFailure({ number: 2, reason: 'missing-input' })).toBe('Pregunta 2: no se encontró el control en la página.');
    expect(describeFailure({ number: 2, reason: 'not-confirmed' })).toBe('Pregunta 2: no se pudo confirmar la selección.');
  });

  it('suggests the valid choices and an example (#18)', () => {
    const trueFalse = [
      { letter: 'a', text: 'Verdadero' },
      { letter: 'b', text: 'Falso' },
    ];
    expect(describeIssue({ number: 2, reason: 'unknown-letter', letter: 'c', options: trueFalse })).toBe(
      'Pregunta 2: la opción «c» no existe. Opciones: a. Verdadero · b. Falso.',
    );
    expect(describeIssue({ number: 4, reason: 'not-true-false', options: [{ letter: 'a', text: '8' }, { letter: 'b', text: '10' }] })).toBe(
      'Pregunta 4: no es de verdadero/falso; responde con la letra. Opciones: a. 8 · b. 10.',
    );
    expect(describeLineError({ line: 3, text: '2. 0', reason: 'format', number: 2, options: trueFalse })).toBe(
      'Línea 3: formato no reconocido («2. 0»). Opciones de la pregunta 2: a. Verdadero · b. Falso. Ejemplo: «2. a».',
    );
    expect(describeLineError({ line: 3, text: '9. 0', reason: 'format', number: 9 })).toBe('Línea 3: formato no reconocido («9. 0»).');
  });

  it('shortens long choices, leaves only the letter if there is no text and does not repeat the final period', () => {
    const options = [
      { letter: 'a', text: 'Un sistema operativo que administra la memoria virtual' },
      { letter: 'b', text: '' },
      { letter: 'c', text: 'Ninguna de las anteriores.' },
    ];
    expect(describeIssue({ number: 5, reason: 'unknown-letter', letter: 'e', options })).toBe(
      'Pregunta 5: la opción «e» no existe. Opciones: a. Un sistema operativo que administra la… · b. · c. Ninguna de las anteriores.',
    );
  });
});
