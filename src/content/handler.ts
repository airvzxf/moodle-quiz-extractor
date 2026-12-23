import { applyFillPlan } from '@/autofill/apply';
import { parseAnswerList } from '@/autofill/answer-list';
import { buildFillPlan, hintLineErrors } from '@/autofill/plan';
import { exportQuiz } from '@/export/export-quiz';
import type { FetchImage } from '@/export/assets';
import type { ExportReply, FillReply, MqxReply, MqxRequest } from '@/messaging/protocol';
import { collectQuiz, type LoadPage } from '@/moodle/collect';
import { parseAttemptPage } from '@/moodle/parse-page';
import { readStatus } from '@/moodle/status';
import { toBase64 } from '@/shared/base64';

/** Everything the handler needs from the browser. */
export interface ContentEnv {
  doc: Document;
  /** Current URL of the tab. */
  url: string;
  loadPage: LoadPage;
  fetchImage: FetchImage;
}

/**
 * Handles a request from the popup. Each request reads the DOM again: there is
 * no state between calls.
 * - 'mqx:status'  → readStatus(doc, url)
 * - 'mqx:export'  → if the status is neither 'attempt' nor 'review': {ok:false, error: 'login'|'not-attempt'};
 *                   otherwise, collectQuiz + exportQuiz (in the language of the request) →
 *                   {ok:true, fileName, zipBase64, questions: number of questions,
 *                   warnings: those of the exported document};
 *                   if something throws: {ok:false, error:'failed'}.
 * - 'mqx:preview' → only in 'attempt' (in the review: error 'not-attempt').
 *                   parseAnswerList + buildFillPlan; format errors carry the choices of
 *                   their question (hintLineErrors); report = null. It does not touch the page.
 * - 'mqx:apply'   → same as preview, plus report = applyFillPlan(doc, plan).
 */
export async function handleRequest(req: MqxRequest, env: ContentEnv): Promise<MqxReply> {
  const status = readStatus(env.doc, env.url);
  if (req.type === 'mqx:status') return status;

  if (req.type === 'mqx:export') {
    if (status.kind !== 'attempt' && status.kind !== 'review') {
      return { ok: false, error: status.kind } satisfies ExportReply;
    }
    try {
      const page = parseAttemptPage(env.doc, env.url);
      const doc = await collectQuiz(page, env.url, env.loadPage);
      const result = await exportQuiz(doc, env.fetchImage, {
        detailed: req.detailed,
        generatorVersion: req.generatorVersion,
        exportedAt: req.exportedAt,
        locale: req.locale,
      });
      return {
        ok: true,
        fileName: result.fileName,
        zipBase64: toBase64(result.zip),
        questions: result.document.questions.length,
        warnings: result.document.warnings,
      } satisfies ExportReply;
    } catch {
      return { ok: false, error: 'failed' } satisfies ExportReply;
    }
  }

  if (status.kind !== 'attempt') {
    return { ok: false, error: status.kind === 'login' ? 'login' : 'not-attempt' } satisfies FillReply;
  }
  const parsed = parseAnswerList(req.answers);
  const page = parseAttemptPage(env.doc, env.url);
  const plan = buildFillPlan(parsed.entries, page);
  const report = req.type === 'mqx:apply' ? applyFillPlan(env.doc, plan) : null;
  return { ok: true, parseErrors: hintLineErrors(parsed.errors, page), plan, report } satisfies FillReply;
}
