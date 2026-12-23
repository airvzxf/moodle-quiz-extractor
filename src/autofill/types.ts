// Types of the autofill. Types only: no logic.

/** A valid line of the answer list. */
export interface AnswerEntry {
  /** Visible number of the question (>= 1). */
  number: number;
  /**
   * Letters in lower case, without repeats, in order of appearance. Empty only
   * if the answer is a true/false word (see `truth`).
   */
  letters: string[];
  /**
   * True/false answer written as text: true for Verdadero, True, V or T; false
   * for Falso, False or F. Case does not matter. Absent in any other answer.
   * V, F and T are also kept in `letters`: the plan decides whether they are
   * letters or text, depending on the question.
   */
  truth?: boolean;
  /** Source line (from 1). */
  line: number;
}

/** A choice of the question, to suggest it in the messages. */
export interface ChoiceHint {
  letter: string;
  /** Visible text of the choice ('' if it only has an image). */
  text: string;
}

export interface LineError {
  line: number;
  /** The original line, trimmed. */
  text: string;
  /** 'format': does not follow the format; 'duplicate': the number already appeared. */
  reason: 'format' | 'duplicate';
  /** Only with 'format': question number if the line starts with one (>= 1). */
  number?: number;
  /** Only with 'format': choices of that question if it is on the current page. */
  options?: ChoiceHint[];
}

export interface ParsedAnswers {
  entries: AnswerEntry[];
  errors: LineError[];
}

/** What to do in a question of the current page. */
export interface FillStep {
  number: number;
  kind: 'single_choice' | 'multiple_choice';
  /** ids of the <input>s that must end up checked (choice order). */
  check: string[];
  /** ids of the <input>s that must end up unchecked (only multiple_choice; choice order). */
  uncheck: string[];
}

export type FillIssueReason =
  | 'other-page'
  | 'not-in-quiz'
  | 'unsupported'
  | 'unknown-letter'
  | 'not-true-false'
  | 'too-many-letters';

export interface FillIssue {
  number: number;
  reason: FillIssueReason;
  /** Only with 'other-page': page (from 0) where the question is. */
  page?: number;
  /** Only with 'unknown-letter': the first letter that does not exist. */
  letter?: string;
  /** With 'unknown-letter' and 'not-true-false': the choices of the question. */
  options?: ChoiceHint[];
}

export interface FillPlan {
  /** Sorted by question number. */
  steps: FillStep[];
  /** Sorted by question number. */
  issues: FillIssue[];
}

export interface ApplyFailure {
  number: number;
  reason: 'missing-input' | 'not-confirmed';
}

export interface ApplyReport {
  /** Numbers applied and confirmed, in the order of the plan. */
  applied: number[];
  failed: ApplyFailure[];
}
