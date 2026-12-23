import type { AnswerEntry, ChoiceHint, FillIssue, FillPlan, FillStep, LineError } from '@/autofill/types';
import type { Choice, ParsedPage, Question } from '@/domain/types';

/**
 * Decides what to do with each answer, given the current page.
 * For each entry (in number order):
 * - Question on this page:
 *   - kind 'unsupported'                         → issue 'unsupported'
 *   - true/false (moodleType 'truefalse') with `truth` and some letter that
 *     does not exist (e.g. "F", "Falso")         → the true or false choice
 *   - only text (`truth`, no letters) in another question → issue 'not-true-false' (options)
 *   - some letter that does not exist            → issue 'unknown-letter' (letter = the first one, options)
 *   - single_choice with more than one letter    → issue 'too-many-letters'
 *   - single_choice                              → step {check:[id], uncheck:[]}
 *   - multiple_choice                            → step {check: ids of the letters,
 *                                                   uncheck: ids of the rest}, both in choice order
 * - Not on this page but in the navigation       → issue 'other-page' (page)
 * - Nowhere                                      → issue 'not-in-quiz'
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
    // A letter that exists wins: "F" only means "Falso" if the question has no choice f.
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
 * Adds to each format error the choices of its question, if the line starts
 * with a number and that question is on the page and has choices.
 * The other errors stay the same.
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
 * Choice of a Moodle true/false question that matches `truth`. Moodle names
 * the controls "…_answertrue" and "…_answerfalse" in every language, so this
 * does not depend on the text of the choice.
 */
function findTruthChoice(q: Question, truth: boolean | undefined): Choice | undefined {
  if (truth === undefined || q.moodleType !== 'truefalse') return undefined;
  const suffix = truth ? '_answertrue' : '_answerfalse';
  return q.choices.find((c) => c.inputId.endsWith(suffix));
}
