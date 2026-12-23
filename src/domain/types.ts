// Data model shared by all the layers. Types only: no logic.
//
// Rule: the model holds deterministic, comparable DATA. The texts for the
// person (Markdown, popup messages) are built when they are shown.

/** Question type according to the controls it contains (not to the CSS class). */
export type QuestionKind = 'single_choice' | 'multiple_choice' | 'unsupported';

/** Attempt page (attempt.php) or review page of a finished attempt (review.php). */
export type QuizPageKind = 'attempt' | 'review';

/** Result of a question in the review (class of `.que`); null outside the review. */
export type QuestionOutcome = 'correct' | 'partial' | 'incorrect' | 'unanswered';

/** Row of the review summary (`table.quizreviewsummary`), exactly as Moodle shows it. */
export interface ReviewRow {
  label: string;
  value: string;
}

/** Image referenced by a question or a choice. */
export interface QuizImage {
  /** Absolute URL, WITHOUT query or fragment (it never carries sesskey or tokens). */
  url: string;
  /** Alternative text exactly as it appears on the page ('' if it has none). */
  alt: string;
}

export interface Choice {
  /** Letter in lower case: the one in `.answernumber` or, if there is none, a, b, c… in order. */
  letter: string;
  /** Visible text of the choice with normalized spaces ('' if it only has an image). */
  text: string;
  /** true if the control is checked on the exported page. */
  selected: boolean;
  /** `id` of the <input> on the page (e.g. "q13963:2_answer1"). */
  inputId: string;
  /** Review: 'correct' | 'partial' | 'incorrect' if the chosen choice says so; otherwise, null. */
  outcome: Exclude<QuestionOutcome, 'unanswered'> | null;
  /** Review: feedback of the choice (`.specificfeedback` inside it), or null. */
  feedback: string | null;
  images: QuizImage[];
}

export interface Question {
  /** Visible number (`.qno`). Never the slot. */
  number: number;
  /** Moodle slot: last segment of the id "question-<usage>-<slot>". */
  slot: number;
  /** Page of the attempt (0 = first), as Moodle uses it. */
  page: number;
  kind: QuestionKind;
  /** First class after `que` (e.g. "multichoice", "truefalse", "shortanswer"). */
  moodleType: string;
  /** Question text: textContent of `.qtext` with normalized spaces. */
  text: string;
  /** Text of `legend.prompt` without the hidden number (e.g. "Seleccione una:"), or null. */
  instruction: string | null;
  /** Text of `.info .state` (e.g. "Sin responder aún"), or null. */
  state: string | null;
  /** Text of `.info .grade` (e.g. "Puntaje de 10.00"), or null. */
  grade: string | null;
  /** Review: result according to the class of `.que`; null in an attempt. */
  outcome: QuestionOutcome | null;
  /** Review: text of `.rightanswer` (e.g. "La respuesta correcta es: Linux"), or null. */
  rightAnswer: string | null;
  /** Review: text of `.generalfeedback`, or null. */
  generalFeedback: string | null;
  /** Empty when kind === 'unsupported'. */
  choices: Choice[];
  /** Images of the question text, in order of appearance. */
  images: QuizImage[];
}

/** Question according to the navigation block (it exists even if it is on another page). */
export interface NavEntry {
  number: number;
  page: number;
}

export interface Navigation {
  /** One entry per numbered question, sorted by number. */
  entries: NavEntry[];
  /** Distinct pages, in ascending order. Never empty if there are entries. */
  pages: number[];
  /** Page being shown (input name="thispage"). */
  currentPage: number;
  /** 'free' if all the buttons have the class `free`; 'sequential' if none does. */
  mode: 'free' | 'sequential';
}

/** What is read from ONE attempt page. */
export interface ParsedPage {
  kind: QuizPageKind;
  /** Summary of the review; empty in an attempt. */
  summary: ReviewRow[];
  course: string | null;
  unit: string | null;
  /** '' if the page has none: the text that replaces it depends on the language. */
  title: string;
  section: string | null;
  attemptId: number | null;
  cmid: number | null;
  navigation: Navigation;
  /** Only the numbered questions of this page, in document order. */
  questions: Question[];
}

export type WarningCode =
  /** Page N could not be read (expired session, HTTP error, unexpected page). */
  | 'page-unavailable'
  /** Sequential navigation: only the current page is exported. */
  | 'sequential-navigation'
  /** Question with unsupported controls: it is exported without choices. */
  | 'unsupported-question'
  /** Image that could not be downloaded; the Markdown links the original URL. */
  | 'image-not-downloaded';

export interface ExportWarning {
  code: WarningCode;
  /** Deterministic value that goes with the code: page number, question number or URL. */
  detail: string;
}

/** Canonical document of a quiz (this is what is saved as JSON). */
export interface QuizDocument {
  /** 2: adds kind, summary and the review fields of questions and choices. */
  schemaVersion: 2;
  kind: QuizPageKind;
  /** Summary of the review; empty in an attempt. */
  summary: ReviewRow[];
  course: string | null;
  unit: string | null;
  /** '' if the page has none: the text that replaces it depends on the language. */
  title: string;
  section: string | null;
  source: {
    /** e.g. "https://moodle.example.test" */
    origin: string;
    /** "/mod/quiz/attempt.php" or "/mod/quiz/review.php". */
    path: string;
    attemptId: number | null;
    cmid: number | null;
  };
  navigation: 'free' | 'sequential';
  /** Pages included in the export, ascending. */
  pages: number[];
  /** All the exported questions, sorted by number. */
  questions: Question[];
  warnings: ExportWarning[];
}

/** State of the active tab that the popup needs to draw itself. */
export type PageStatus =
  | { kind: 'not-attempt' }
  | { kind: 'login' }
  | {
      kind: 'attempt';
      title: string;
      currentPage: number;
      pages: number[];
      mode: 'free' | 'sequential';
      /** Question numbers on the current page. */
      onPage: number[];
      /** Total of numbered questions according to the navigation. */
      total: number;
    }
  | { kind: 'review'; title: string; total: number };

/**
 * How the download of the ZIP ended: the states of browser.downloads or, on
 * Android, 'requested': Firefox asks and does not report the answer.
 */
export type DownloadResult = 'complete' | 'interrupted' | 'in_progress' | 'requested';
