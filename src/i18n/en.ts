// Texts of the extension in English, the default language. The type of this object
// is the contract of the other catalogs: a missing key does not compile.
// What comes from Moodle is a parameter: it is never translated.
import type { QuestionKind, QuestionOutcome } from '@/domain/types';
import { plural } from './plural';

const questions = (n: number): string => `${n} ${plural(n, 'question', 'questions')}`;

export const en = {
  /** Texts of index.html: each key is the `data-text` of one element. */
  page: {
    language: 'Language',
    automatic: 'Automatic',
    tagline: 'Quiz exporter for Moodle™',
    exportHeading: 'Export',
    detailed: 'Detailed mode (marks what is selected and adds technical data)',
    exportButton: 'Download ZIP',
    fillHeading: 'Autofill',
    /** Followed by an example of a line, `or` and another example. */
    answers: 'One answer per line, for example',
    or: 'or',
    checkButton: 'Check',
    applyButton: 'Apply on this page',
    note: 'The extension never submits the attempt. Review the page and finish the attempt yourself.',
  },
  /** Name of a quiz without a title, in the popup and in quiz.md. */
  untitled: 'Moodle quiz',
  status: {
    reading: 'Reading the tab…',
    noTab: 'There is no active tab.',
    noAccess:
      'Open an attempt (…/mod/quiz/attempt.php) or its review (…/mod/quiz/review.php) and open the extension again.',
    login: 'Your Moodle session has expired. Log in and open the attempt again.',
    notAttempt:
      'This tab is not a Moodle quiz attempt (…/mod/quiz/attempt.php) or its review (…/mod/quiz/review.php).',
    review: (title: string, total: number) => `Review: ${title} · ${questions(total)}`,
    attempt: (title: string, paging: string, here: number, total: number) =>
      `${title} — ${paging} · ${here} of ${questions(total)} here`,
    page: (page: number, pages: number) => `Page ${page} of ${pages}`,
    singlePage: 'Single page',
    sequential: ' · sequential navigation: only this page is exported',
  },
  export: {
    working: 'Exporting…',
    login: 'Your Moodle session has expired.',
    failed: 'The quiz could not be exported.',
    complete: (total: number, file: string) => `Done: ${questions(total)} in ${file}.`,
    interrupted: 'The ZIP could not be downloaded. Click “Download ZIP” to try again.',
    inProgress: (total: number, file: string) =>
      `The download is still in progress: ${questions(total)} in ${file}. Check the browser's downloads to see if it finishes.`,
    requested: (total: number, file: string) => `ZIP ready: ${questions(total)} in ${file}. Confirm the download in Firefox.`,
  },
  warning: {
    pageUnavailable: (page: number) => `Page ${page} could not be read.`,
    sequential: (page: number) => `Sequential navigation: only page ${page} was exported.`,
    unsupported: (question: string) => `Question ${question} has an unsupported type; it was exported without options.`,
    image: (url: string) => `The image ${url} was not downloaded; the original URL is linked instead.`,
  },
  fill: {
    noAttempt: 'This tab no longer shows a quiz attempt.',
    noReply: 'Could not reach the tab. Reload the page and try again.',
    applied: (numbers: number[]) => `Applied on this page: ${numbers.join(', ')}.`,
    noneApplied: 'No answer was applied on this page.',
    applicable: (numbers: number[]) => `Can be applied on this page: ${numbers.join(', ')}.`,
    noneApplicable: 'No answer can be applied on this page.',
    duplicate: (line: number) => `Line ${line}: that question already had an answer on an earlier line.`,
    format: (line: number, text: string) => `Line ${line}: format not recognized (“${text}”).`,
    formatHint: (question: number, options: string, letter: string) =>
      ` Options for question ${question}: ${options} Example: “${question}. ${letter}”.`,
    options: (options: string) => ` Options: ${options}`,
    otherPage: (question: number, page: number) =>
      `Question ${question}: it is on page ${page}. Go to that page and apply again.`,
    notInQuiz: (question: number) => `Question ${question}: it does not exist in this quiz.`,
    unsupported: (question: number) => `Question ${question}: its type cannot be autofilled.`,
    unknownLetter: (question: number, letter: string) => `Question ${question}: option “${letter}” does not exist.`,
    notTrueFalse: (question: number) => `Question ${question}: it is not true/false; answer with the letter.`,
    tooManyLetters: (question: number) =>
      `Question ${question}: it takes a single answer and the list has more than one.`,
    missingInput: (question: number) => `Question ${question}: its control was not found on the page.`,
    notConfirmed: (question: number) => `Question ${question}: the selection could not be confirmed.`,
  },
  markdown: {
    reviewTitle: (title: string) => `${title} — Review`,
    course: 'Course',
    unit: 'Unit',
    section: 'Section',
    result: 'Result',
    outcome: {
      correct: (n: number) => `${n} correct`,
      partial: (n: number) => `${n} partially correct`,
      incorrect: (n: number) => `${n} incorrect`,
      unanswered: (n: number) => `${n} not answered`,
    } satisfies Record<QuestionOutcome, (n: number) => string>,
    quizData: 'Quiz data',
    source: 'Source',
    attempt: 'Attempt',
    module: 'Module (cmid)',
    navigation: 'Navigation',
    free: 'free',
    sequential: 'sequential',
    pages: 'Exported pages',
    total: 'Total questions',
    exportedAt: 'Exported',
    warning: 'Warning',
    noQuestions: '_No questions._',
    noOptions: '_No options are recognized for this type of question._',
    selectOne: 'Select one:',
    selectSeveral: 'Select one or more:',
    rightAnswer: 'Correct answer',
    feedback: 'Feedback',
    generalFeedback: 'General feedback',
    data: 'Data',
    type: 'Type',
    kind: {
      single_choice: 'single choice',
      multiple_choice: 'multiple choice',
      unsupported: 'unsupported',
    } satisfies Record<QuestionKind, string>,
    moodleType: 'Moodle type',
    page: 'Page',
    instruction: 'Instruction',
    image: 'Image',
    noAlt: '(no alternative text)',
    footer: (version: string, date: string) => `Generated by Quiztractor v${version} — ${date}`,
  },
  /** Parts of file names: only [a-z0-9-]. */
  file: {
    untitled: 'quiz',
    reviewSuffix: '-review',
    image: 'image',
  },
};

export type Messages = typeof en;
