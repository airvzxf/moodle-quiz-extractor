import { zipSync, strToU8, type Zippable } from 'fflate';
import type { QuizDocument } from '@/domain/types';
import { fetchAssets, planAssets, type FetchImage } from '@/export/assets';
import { renderMarkdown } from '@/export/markdown';
import { messagesFor, type Locale } from '@/i18n/locale';

export interface ExportOptions {
  detailed: boolean;
  generatorVersion: string;
  /** ISO 8601 date of the export. */
  exportedAt: string;
  /** Language of quiz.md and of the file names; quiz.json is the same in all of them. */
  locale: Locale;
}

export interface ExportResult {
  /** "<slug>.zip" */
  fileName: string;
  zip: Uint8Array;
  /** The document exactly as saved in quiz.json (includes the image warnings). */
  document: QuizDocument;
}

/** Fixed date of the files inside the ZIP: same content → same bytes. */
const ZIP_MTIME = new Date(2000, 0, 1);

/**
 * Base name of the files: course, unit and title joined by a space, without
 * accents (NFD without marks), in lower case, each run outside [a-z0-9]
 * replaced by '-', without '-' at the start or the end, cut to 80 characters
 * (and the final '-' cleaned again). Without a title, or if nothing is left,
 * "quiz". In the review, "-review" is added so as not to overwrite the export of
 * the attempt. Both words are in the language of the export.
 */
export function slugFor(doc: QuizDocument, locale: Locale): string {
  const { file } = messagesFor(locale);
  const raw = [doc.course, doc.unit, doc.title || file.untitled].filter((p) => p !== null).join(' ');
  const slug = raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  const name = slug || file.untitled;
  return doc.kind === 'review' ? name + file.reviewSuffix : name;
}

/**
 * Exports the quiz to a ZIP with a folder "<slug>/" that contains:
 *   quiz.md      renderMarkdown(document, …) with imagePaths of the downloaded images
 *   quiz.json    JSON.stringify(document, null, 2) + "\n"
 *   quiz/<img>   each downloaded image
 * `document` = doc with the warnings of fetchAssets added at the end of warnings.
 * All the entries use ZIP_MTIME.
 */
export async function exportQuiz(
  doc: QuizDocument,
  fetchImage: FetchImage,
  opts: ExportOptions,
): Promise<ExportResult> {
  const { files, warnings } = await fetchAssets(planAssets(doc, opts.locale), doc.source.origin, fetchImage);
  const document: QuizDocument = { ...doc, warnings: [...doc.warnings, ...warnings] };
  const imagePaths = new Map([...files].map(([url, f]) => [url, f.path]));
  const markdown = renderMarkdown(document, { ...opts, imagePaths });

  const slug = slugFor(document, opts.locale);
  const entries: Zippable = {
    [`${slug}/quiz.md`]: strToU8(markdown),
    [`${slug}/quiz.json`]: strToU8(`${JSON.stringify(document, null, 2)}\n`),
  };
  for (const file of files.values()) entries[`${slug}/${file.path}`] = file.bytes;

  return { fileName: `${slug}.zip`, zip: zipSync(entries, { mtime: ZIP_MTIME }), document };
}
