import type { ExportWarning, ParsedPage, Question, QuizDocument } from '@/domain/types';
import { parseAttemptPage, questionSelector, readNavigation } from '@/moodle/parse-page';

/** Loads a page of the attempt (GET with the session of the person) as a Document. */
export type LoadPage = (url: string) => Promise<Document>;

/** URL of the page `page` of the same attempt: sets `page` and removes the fragment. */
export function pageUrl(currentUrl: string, page: number): string {
  const url = new URL(currentUrl);
  url.searchParams.set('page', String(page));
  url.hash = '';
  return url.toString();
}

/**
 * Gathers the whole quiz starting from the current page.
 * - 'free' navigation with several pages: loads the other pages IN ascending
 *   ORDER with `loadPage(pageUrl(currentUrl, n))`, one at a time. A page is
 *   accepted only if it has form#responseform and its `thispage` is n; if not (or
 *   if loadPage throws), it adds the warning {code:'page-unavailable', detail:String(n)}.
 * - 'sequential' navigation with several pages: loads nothing and adds
 *   {code:'sequential-navigation', detail:String(currentPage)}.
 * - Each 'unsupported' question adds {code:'unsupported-question', detail:String(number)}.
 * - Review (review.php): if questions of the navigation are missing on the current
 *   page, it loads ONCE the version with all of them (`showAllUrl`); if that fails,
 *   it adds 'page-unavailable' for each page with missing questions.
 * Order of the warnings: navigation/pages first (by page), then questions (by number).
 * The questions are sorted by number; for a repeated number the first one is kept.
 */
/** URL of the review with all the questions on one page (showall=1, without page). */
export function showAllUrl(currentUrl: string): string {
  const url = new URL(currentUrl);
  url.searchParams.delete('page');
  url.searchParams.set('showall', '1');
  url.hash = '';
  return url.toString();
}

export async function collectQuiz(
  current: ParsedPage,
  currentUrl: string,
  loadPage: LoadPage,
): Promise<QuizDocument> {
  const { navigation } = current;
  const warnings: ExportWarning[] = [];
  const parsed: ParsedPage[] = [current];
  const included = [navigation.currentPage];

  if (current.kind === 'review') {
    const shown = new Set(current.questions.map((q) => q.number));
    const missing = navigation.entries.filter((e) => !shown.has(e.number));
    if (missing.length > 0) {
      const url = showAllUrl(currentUrl);
      try {
        const doc = await loadPage(url);
        if (!doc.querySelector(questionSelector('review'))) throw new Error('unexpected page');
        parsed.splice(0, parsed.length, parseAttemptPage(doc, url));
        included.splice(0, included.length, ...navigation.pages);
      } catch {
        for (const page of new Set(missing.map((e) => e.page))) {
          warnings.push({ code: 'page-unavailable', detail: String(page) });
        }
      }
    }
  } else if (navigation.pages.length > 1 && navigation.mode === 'sequential') {
    warnings.push({ code: 'sequential-navigation', detail: String(navigation.currentPage) });
  } else if (navigation.pages.length > 1) {
    for (const page of navigation.pages) {
      if (page === navigation.currentPage) continue;
      const url = pageUrl(currentUrl, page);
      try {
        const doc = await loadPage(url);
        const ok =
          doc.querySelector('form#responseform') !== null &&
          readNavigation(doc).currentPage === page;
        if (!ok) throw new Error('unexpected page');
        parsed.push(parseAttemptPage(doc, url));
        included.push(page);
      } catch {
        warnings.push({ code: 'page-unavailable', detail: String(page) });
      }
    }
  }

  const byNumber = new Map<number, Question>();
  for (const p of parsed) {
    for (const q of p.questions) if (!byNumber.has(q.number)) byNumber.set(q.number, q);
  }
  const questions = [...byNumber.values()].sort((a, b) => a.number - b.number);
  for (const q of questions) {
    if (q.kind === 'unsupported') {
      warnings.push({ code: 'unsupported-question', detail: String(q.number) });
    }
  }

  const url = new URL(currentUrl);
  return {
    schemaVersion: 2,
    kind: current.kind,
    summary: current.summary,
    course: current.course,
    unit: current.unit,
    title: current.title,
    section: current.section,
    source: {
      origin: url.origin,
      path: url.pathname,
      attemptId: current.attemptId,
      cmid: current.cmid,
    },
    navigation: navigation.mode,
    pages: included.sort((a, b) => a - b),
    questions,
    warnings,
  };
}
