// Textos para la persona. Única fuente de los mensajes que muestran el popup y
// el Markdown detallado. Las páginas se guardan desde 0 y se muestran desde 1.
import type { DownloadResult, ExportWarning } from '@/domain/types';
import type { ApplyFailure, ChoiceHint, FillIssue, LineError } from '@/autofill/types';

export function describeWarning(w: ExportWarning): string {
  switch (w.code) {
    case 'page-unavailable':
      return `No se pudo leer la página ${Number(w.detail) + 1}.`;
    case 'sequential-navigation':
      return `Navegación secuencial: sólo se exportó la página ${Number(w.detail) + 1}.`;
    case 'unsupported-question':
      return `La pregunta ${w.detail} tiene un tipo no soportado; se exportó sin opciones.`;
    case 'image-not-downloaded':
      return `No se descargó la imagen ${w.detail}; se enlaza la dirección original.`;
  }
}

export function describeDownload(result: DownloadResult, questions: number, fileName: string): string {
  switch (result) {
    case 'complete':
      return `Listo: ${questions} preguntas en ${fileName}.`;
    case 'interrupted':
      return 'No se pudo descargar el ZIP. Pulsa «Descargar ZIP» para volver a intentarlo.';
    case 'in_progress':
      return `La descarga sigue en curso: ${questions} preguntas en ${fileName}. Mira en las descargas del navegador si termina.`;
    case 'requested':
      return `ZIP preparado: ${questions} preguntas en ${fileName}. Confirma la descarga en Firefox.`;
  }
}

export function describeLineError(e: LineError): string {
  if (e.reason === 'duplicate') return `Línea ${e.line}: esa pregunta ya tenía respuesta en una línea anterior.`;
  const base = `Línea ${e.line}: formato no reconocido («${e.text}»).`;
  const options = e.options ?? [];
  const first = options[0];
  if (!first || e.number === undefined) return base;
  return `${base} Opciones de la pregunta ${e.number}: ${endSentence(describeOptions(options))} Ejemplo: «${e.number}. ${first.letter}».`;
}

export function describeIssue(i: FillIssue): string {
  switch (i.reason) {
    case 'other-page':
      return `Pregunta ${i.number}: está en la página ${(i.page ?? 0) + 1}. Ve a esa página y vuelve a aplicar.`;
    case 'not-in-quiz':
      return `Pregunta ${i.number}: no existe en este cuestionario.`;
    case 'unsupported':
      return `Pregunta ${i.number}: su tipo no se puede autollenar.`;
    case 'unknown-letter':
      return `Pregunta ${i.number}: la opción «${i.letter ?? ''}» no existe.${withOptions(i.options)}`;
    case 'not-true-false':
      return `Pregunta ${i.number}: no es de verdadero/falso; responde con la letra.${withOptions(i.options)}`;
    case 'too-many-letters':
      return `Pregunta ${i.number}: admite una sola respuesta y la lista trae varias.`;
  }
}

/** Texto más largo que se muestra de cada opción en las sugerencias. */
const OPTION_TEXT_MAX = 40;

/** «a. Verdadero · b. Falso»; los textos largos se cortan con «…». */
function describeOptions(options: ChoiceHint[]): string {
  return options
    .map((o) => {
      const text = o.text.length > OPTION_TEXT_MAX ? `${o.text.slice(0, OPTION_TEXT_MAX - 1).trimEnd()}…` : o.text;
      return text === '' ? `${o.letter}.` : `${o.letter}. ${text}`;
    })
    .join(' · ');
}

function withOptions(options: ChoiceHint[] | undefined): string {
  return options && options.length > 0 ? ` Opciones: ${endSentence(describeOptions(options))}` : '';
}

/** Añade el punto final si el texto no termina ya en «.», «?», «!» o «…». */
function endSentence(text: string): string {
  return /[.?!…]$/.test(text) ? text : `${text}.`;
}

export function describeFailure(f: ApplyFailure): string {
  return f.reason === 'missing-input'
    ? `Pregunta ${f.number}: no se encontró el control en la página.`
    : `Pregunta ${f.number}: no se pudo confirmar la selección.`;
}
