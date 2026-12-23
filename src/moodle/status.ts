import type { PageStatus } from '@/domain/types';
import { parseAttemptPage, questionSelector, quizPageKind } from '@/moodle/parse-page';

/**
 * Classifies the tab:
 * - 'login' if there is a login form (form#login or input[name=password]);
 * - 'attempt' if the URL is /mod/quiz/attempt.php and there is a form#responseform
 *   with at least one div.que;
 * - 'review' if the URL is /mod/quiz/review.php and #region-main has some div.que;
 * - 'not-attempt' in any other case.
 */
export function readStatus(doc: Document, url: string): PageStatus {
  if (doc.querySelector('form#login, input[name="password"]')) return { kind: 'login' };
  const kind = quizPageKind(url);
  if (kind === null || !doc.querySelector(questionSelector(kind))) {
    return { kind: 'not-attempt' };
  }
  const page = parseAttemptPage(doc, url);
  if (kind === 'review') {
    const total = page.navigation.entries.length || page.questions.length;
    return { kind: 'review', title: page.title, total };
  }
  const { navigation } = page;
  const onPage = page.questions.map((q) => q.number);
  return {
    kind: 'attempt',
    title: page.title,
    currentPage: navigation.currentPage,
    pages: navigation.pages,
    mode: navigation.mode,
    onPage,
    total: navigation.entries.length > 0 ? navigation.entries.length : onPage.length,
  };
}
