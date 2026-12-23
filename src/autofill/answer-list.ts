import type { AnswerEntry, LineError, ParsedAnswers } from '@/autofill/types';

/**
 * Parses the list pasted by the person, one answer per line:
 *   "1. a)"  "2) B"  "3. a,c"  "4 a; c"  "5- d."  "6. Falso"  "7. V"
 * Rules:
 * - Empty lines and lines that start with "#" or "//" (after trimming) are ignored.
 * - Line = number (>= 1), optional separator [.):-], and one or more letters
 *   separated by commas, semicolons or spaces; each letter may be followed by
 *   "." or ")".
 * - True/false: instead of letters, a single word Verdadero, Falso, True or
 *   False (with an optional "." or ")") gives `truth` and empty `letters`. A
 *   single letter V, T or F gives `truth` and is also kept as a letter.
 * - Anything else is {reason:'format'}; if the line starts with a number >= 1,
 *   the error carries it in `number`.
 * - Letters in lower case, without repeats, in order of appearance.
 * - A number that already appeared in an earlier valid line is {reason:'duplicate'}
 *   and that line is dropped (the first one wins).
 * `entries` and `errors` are in line order.
 */
export function parseAnswerList(text: string): ParsedAnswers {
  const entries: AnswerEntry[] = [];
  const errors: LineError[] = [];
  const seen = new Set<number>();

  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = index + 1;
    const trimmed = rawLine.trim();
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('//')) return;

    const match = trimmed.match(/^(\d+)\s*[.):-]?\s*(.*)$/);
    const number = match?.[1] ? Number.parseInt(match[1], 10) : 0;
    const tokens = (match?.[2] ?? '').split(/[\s,;]+/).filter((t) => t !== '');
    const truth = tokens.length === 1 ? truthWord(tokens[0]!) : undefined;
    const letters: string[] = [];
    let valid = number >= 1 && tokens.length > 0;
    for (const token of tokens) {
      const m = token.match(/^([a-z])[.)]?$/i);
      if (!m?.[1]) {
        // A true/false word (not a letter): no letters.
        valid &&= truth !== undefined;
        break;
      }
      const letter = m[1].toLowerCase();
      if (!letters.includes(letter)) letters.push(letter);
    }

    if (!valid) {
      errors.push(number >= 1 ? { line, text: trimmed, reason: 'format', number } : { line, text: trimmed, reason: 'format' });
    } else if (seen.has(number)) {
      errors.push({ line, text: trimmed, reason: 'duplicate' });
    } else {
      seen.add(number);
      entries.push(truth === undefined ? { number, letters, line } : { number, letters, truth, line });
    }
  });

  return { entries, errors };
}

const TRUTH_WORDS = new Map<string, boolean>([
  ['verdadero', true],
  ['true', true],
  ['v', true],
  ['t', true],
  ['falso', false],
  ['false', false],
  ['f', false],
]);

/** true/false if `token` is a true/false word (with an optional "." or ")"). */
function truthWord(token: string): boolean | undefined {
  return TRUTH_WORDS.get(token.replace(/[.)]$/, '').toLowerCase());
}
