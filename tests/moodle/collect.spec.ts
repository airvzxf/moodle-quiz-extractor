import { describe, expect, it, vi } from 'vitest';
import { collectQuiz, pageUrl } from '@/moodle/collect';
import { parseAttemptPage } from '@/moodle/parse-page';
import { FIXTURE_URL, htmlDocument, loadFixture, type FixtureName } from '../helpers';

const start = (name: FixtureName) => parseAttemptPage(loadFixture(name), FIXTURE_URL[name]);

describe('pageUrl', () => {
  it('sets the page parameter and removes the fragment without losing attempt or cmid', () => {
    expect(pageUrl('https://m.test/mod/quiz/attempt.php?attempt=7&cmid=9#question-7-1', 2)).toBe(
      'https://m.test/mod/quiz/attempt.php?attempt=7&cmid=9&page=2',
    );
    expect(pageUrl('https://m.test/mod/quiz/attempt.php?attempt=7&page=3&cmid=9', 0)).toBe(
      'https://m.test/mod/quiz/attempt.php?attempt=7&page=0&cmid=9',
    );
  });
});

describe('collectQuiz', () => {
  it('with a single page it requests nothing else and builds the document', async () => {
    const loadPage = vi.fn();
    const doc = await collectQuiz(start('dsop-02'), FIXTURE_URL['dsop-02'], loadPage);
    expect(loadPage).not.toHaveBeenCalled();
    expect(doc.schemaVersion).toBe(2);
    expect(doc.kind).toBe('attempt');
    expect(doc.summary).toEqual([]);
    expect(doc.source).toEqual({
      origin: 'https://moodle.example.test',
      path: '/mod/quiz/attempt.php',
      attemptId: 13963,
      cmid: 11256,
    });
    expect(doc.navigation).toBe('free');
    expect(doc.pages).toEqual([0]);
    expect(doc.questions).toHaveLength(10);
    expect(doc.warnings).toEqual([]);
  });

  it('with free navigation it reads the other pages and joins the questions in order', async () => {
    const loadPage = vi.fn(async (url: string) => {
      expect(url).toBe('https://moodle.example.test/mod/quiz/attempt.php?attempt=13963&cmid=11256&page=1');
      return loadFixture('multipage-free-p1', url);
    });
    const doc = await collectQuiz(start('multipage-free-p0'), FIXTURE_URL['multipage-free-p0'], loadPage);
    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(doc.pages).toEqual([0, 1]);
    expect(doc.questions.map((q) => [q.number, q.page])).toEqual([
      [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 1], [7, 1], [8, 1], [9, 1], [10, 1],
    ]);
    expect(doc.warnings).toEqual([]);
  });

  it('from the second page it also gets the first one', async () => {
    const loadPage = vi.fn(async (url: string) => loadFixture('multipage-free-p0', url));
    const doc = await collectQuiz(start('multipage-free-p1'), FIXTURE_URL['multipage-free-p1'], loadPage);
    expect(loadPage).toHaveBeenCalledWith('https://moodle.example.test/mod/quiz/attempt.php?attempt=13963&cmid=11256&page=0');
    expect(doc.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('if a page fails it exports the rest and warns', async () => {
    const doc = await collectQuiz(start('multipage-free-p0'), FIXTURE_URL['multipage-free-p0'], async () => {
      throw new Error('network down');
    });
    expect(doc.pages).toEqual([0]);
    expect(doc.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(doc.warnings).toEqual([{ code: 'page-unavailable', detail: '1' }]);
  });

  it('a login page (expired session) instead of the attempt counts as unavailable', async () => {
    const doc = await collectQuiz(start('multipage-free-p0'), FIXTURE_URL['multipage-free-p0'], async () =>
      htmlDocument('<form id="login"><input name="password"></form>'),
    );
    expect(doc.warnings).toEqual([{ code: 'page-unavailable', detail: '1' }]);
  });

  it('if Moodle returns a page other than the requested one, it is not mixed in', async () => {
    const doc = await collectQuiz(start('multipage-free-p0'), FIXTURE_URL['multipage-free-p0'], async (url) =>
      loadFixture('multipage-free-p0', url),
    );
    expect(doc.questions.map((q) => q.number)).toEqual([1, 2, 3, 4, 5]);
    expect(doc.warnings).toEqual([{ code: 'page-unavailable', detail: '1' }]);
  });

  it('with sequential navigation it does not visit other pages and warns', async () => {
    const loadPage = vi.fn();
    const doc = await collectQuiz(start('multipage-seq-p0'), FIXTURE_URL['multipage-seq-p0'], loadPage);
    expect(loadPage).not.toHaveBeenCalled();
    expect(doc.navigation).toBe('sequential');
    expect(doc.pages).toEqual([0]);
    expect(doc.warnings).toEqual([{ code: 'sequential-navigation', detail: '0' }]);
  });

  it('warns about each unsupported question', async () => {
    const doc = await collectQuiz(start('edge-cases'), FIXTURE_URL['edge-cases'], vi.fn());
    expect(doc.warnings).toEqual([{ code: 'unsupported-question', detail: '2' }]);
  });

  it('is deterministic: two equal reads give equal documents', async () => {
    const a = await collectQuiz(start('dsop-02'), FIXTURE_URL['dsop-02'], vi.fn());
    const b = await collectQuiz(start('dsop-02'), FIXTURE_URL['dsop-02'], vi.fn());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
