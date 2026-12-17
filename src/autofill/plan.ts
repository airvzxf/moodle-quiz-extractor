import type { AnswerEntry, ChoiceHint, FillIssue, FillPlan, FillStep, LineError } from '@/autofill/types';
import type { Choice, ParsedPage, Question } from '@/domain/types';

/**
 * Decide qué hacer con cada respuesta respecto a la página actual.
 * Para cada entrada (en orden de número):
 * - Pregunta en esta página:
 *   - kind 'unsupported'                         → issue 'unsupported'
 *   - verdadero/falso (moodleType 'truefalse') con `truth` y alguna letra que
 *     no existe (p. ej. «F», «Falso»)            → la opción verdadera o falsa
 *   - sólo texto (`truth`, sin letras) en otra pregunta → issue 'not-true-false' (options)
 *   - alguna letra que no existe                 → issue 'unknown-letter' (letter = la primera, options)
 *   - single_choice con más de una letra         → issue 'too-many-letters'
 *   - single_choice                              → step {check:[id], uncheck:[]}
 *   - multiple_choice                            → step {check: ids de las letras,
 *                                                   uncheck: ids del resto}, ambos en orden de opciones
 * - No está en esta página pero sí en la navegación → issue 'other-page' (page)
 * - En ningún sitio                                → issue 'not-in-quiz'
 */
export function buildFillPlan(entries: AnswerEntry[], page: ParsedPage): FillPlan {
  const steps: FillStep[] = [];
  const issues: FillIssue[] = [];
  const onPage = new Map(page.questions.map((q) => [q.number, q]));
  const navPage = new Map(page.navigation.entries.map((e) => [e.number, e.page]));

  for (const entry of [...entries].sort((a, b) => a.number - b.number)) {
    const { number } = entry;
    const q = onPage.get(number);
    if (!q) {
      const other = navPage.get(number);
      issues.push(other === undefined ? { number, reason: 'not-in-quiz' } : { number, reason: 'other-page', page: other });
      continue;
    }
    if (q.kind === 'unsupported') {
      issues.push({ number, reason: 'unsupported' });
      continue;
    }
    const letters = new Set(q.choices.map((c) => c.letter));
    const unknown = entry.letters.find((l) => !letters.has(l));
    // Una letra que existe gana: «F» sólo es «Falso» si la pregunta no tiene opción f.
    const truthChoice =
      unknown !== undefined || entry.letters.length === 0 ? findTruthChoice(q, entry.truth) : undefined;
    if (truthChoice) {
      steps.push({ number, kind: 'single_choice', check: [truthChoice.inputId], uncheck: [] });
      continue;
    }
    if (entry.letters.length === 0) {
      issues.push({ number, reason: 'not-true-false', options: choiceHints(q) });
      continue;
    }
    if (unknown !== undefined) {
      issues.push({ number, reason: 'unknown-letter', letter: unknown, options: choiceHints(q) });
      continue;
    }
    if (q.kind === 'single_choice') {
      if (entry.letters.length > 1) {
        issues.push({ number, reason: 'too-many-letters' });
        continue;
      }
      const choice = q.choices.find((c) => c.letter === entry.letters[0]);
      steps.push({ number, kind: 'single_choice', check: choice ? [choice.inputId] : [], uncheck: [] });
      continue;
    }
    const wanted = new Set(entry.letters);
    steps.push({
      number,
      kind: 'multiple_choice',
      check: q.choices.filter((c) => wanted.has(c.letter)).map((c) => c.inputId),
      uncheck: q.choices.filter((c) => !wanted.has(c.letter)).map((c) => c.inputId),
    });
  }
  return { steps, issues };
}

/**
 * Añade a cada error de formato las opciones de su pregunta, si la línea
 * empieza por un número y esa pregunta está en la página con opciones.
 * Los demás errores quedan igual.
 */
export function hintLineErrors(errors: LineError[], page: ParsedPage): LineError[] {
  return errors.map((e) => {
    const q = e.reason === 'format' ? page.questions.find((p) => p.number === e.number) : undefined;
    return q && q.choices.length > 0 ? { ...e, options: choiceHints(q) } : e;
  });
}

function choiceHints(q: Question): ChoiceHint[] {
  return q.choices.map((c) => ({ letter: c.letter, text: c.text }));
}

/**
 * Opción de una pregunta de verdadero/falso de Moodle que corresponde a
 * `truth`. Moodle nombra los controles «…_answertrue» y «…_answerfalse» en
 * cualquier idioma, así que no depende del texto de la opción.
 */
function findTruthChoice(q: Question, truth: boolean | undefined): Choice | undefined {
  if (truth === undefined || q.moodleType !== 'truefalse') return undefined;
  const suffix = truth ? '_answertrue' : '_answerfalse';
  return q.choices.find((c) => c.inputId.endsWith(suffix));
}
