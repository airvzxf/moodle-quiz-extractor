// Turns the codes of the export and of the autofill into texts for the person, for
// the popup and the detailed Markdown. The words are in src/i18n/; here is only
// which one is used. Pages are stored from 0 and shown from 1.
import type { DownloadResult, ExportWarning } from '@/domain/types';
import type { ApplyFailure, ChoiceHint, FillIssue, LineError } from '@/autofill/types';
import type { Messages } from '@/i18n/locale';

export function describeWarning(w: ExportWarning, t: Messages): string {
  switch (w.code) {
    case 'page-unavailable':
      return t.warning.pageUnavailable(Number(w.detail) + 1);
    case 'sequential-navigation':
      return t.warning.sequential(Number(w.detail) + 1);
    case 'unsupported-question':
      return t.warning.unsupported(w.detail);
    case 'image-not-downloaded':
      return t.warning.image(w.detail);
  }
}

export function describeDownload(result: DownloadResult, questions: number, fileName: string, t: Messages): string {
  switch (result) {
    case 'complete':
      return t.export.complete(questions, fileName);
    case 'interrupted':
      return t.export.interrupted;
    case 'in_progress':
      return t.export.inProgress(questions, fileName);
    case 'requested':
      return t.export.requested(questions, fileName);
  }
}

export function describeLineError(e: LineError, t: Messages): string {
  if (e.reason === 'duplicate') return t.fill.duplicate(e.line);
  const base = t.fill.format(e.line, e.text);
  const options = e.options ?? [];
  const first = options[0];
  if (!first || e.number === undefined) return base;
  return base + t.fill.formatHint(e.number, endSentence(describeOptions(options)), first.letter);
}

export function describeIssue(i: FillIssue, t: Messages): string {
  switch (i.reason) {
    case 'other-page':
      return t.fill.otherPage(i.number, (i.page ?? 0) + 1);
    case 'not-in-quiz':
      return t.fill.notInQuiz(i.number);
    case 'unsupported':
      return t.fill.unsupported(i.number);
    case 'unknown-letter':
      return t.fill.unknownLetter(i.number, i.letter ?? '') + withOptions(i.options, t);
    case 'not-true-false':
      return t.fill.notTrueFalse(i.number) + withOptions(i.options, t);
    case 'too-many-letters':
      return t.fill.tooManyLetters(i.number);
  }
}

/** Longest text shown for each choice in the suggestions. */
const OPTION_TEXT_MAX = 40;

/** "a. True · b. False"; long texts are cut with "…". */
function describeOptions(options: ChoiceHint[]): string {
  return options
    .map((o) => {
      const text = o.text.length > OPTION_TEXT_MAX ? `${o.text.slice(0, OPTION_TEXT_MAX - 1).trimEnd()}…` : o.text;
      return text === '' ? `${o.letter}.` : `${o.letter}. ${text}`;
    })
    .join(' · ');
}

function withOptions(options: ChoiceHint[] | undefined, t: Messages): string {
  return options && options.length > 0 ? t.fill.options(endSentence(describeOptions(options))) : '';
}

/** Adds the final period if the text does not already end in ".", "?", "!" or "…". */
function endSentence(text: string): string {
  return /[.?!…]$/.test(text) ? text : `${text}.`;
}

export function describeFailure(f: ApplyFailure, t: Messages): string {
  return f.reason === 'missing-input' ? t.fill.missingInput(f.number) : t.fill.notConfirmed(f.number);
}
