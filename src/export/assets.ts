import type { ExportWarning, QuizDocument, QuizImage } from '@/domain/types';
import { messagesFor, type Locale } from '@/i18n/locale';

export interface AssetPlan {
  url: string;
  /** Path inside the folder of the ZIP, always "quiz/<name>". */
  path: string;
}

export interface FetchedAsset {
  path: string;
  bytes: Uint8Array;
}

/** Downloads a URL with the session of the person. */
export type FetchImage = (url: string) => Promise<Response>;

/** Maximum accepted size per image. */
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/** All the images of the document in order: per question, question text and then choices. */
export function documentImages(doc: QuizDocument): QuizImage[] {
  return doc.questions.flatMap((q) => [...q.images, ...q.choices.flatMap((c) => c.images)]);
}

/**
 * Assigns a local path to each distinct URL, in order of appearance.
 * Name = last segment of the URL path, decoded (as is if that fails), with each
 * run of characters outside [A-Za-z0-9._-] replaced by '_' ('image', in the
 * language of the export, if it ends up empty). If the name was already used:
 * "<base>-2<ext>", "-3"…, where <ext> goes from the last '.' (if there is one and
 * it is not the first character).
 */
export function planAssets(doc: QuizDocument, locale: Locale): AssetPlan[] {
  const plans: AssetPlan[] = [];
  const seenUrls = new Set<string>();
  const usedNames = new Set<string>();
  for (const image of documentImages(doc)) {
    if (seenUrls.has(image.url)) continue;
    seenUrls.add(image.url);
    const base = safeName(image.url) || messagesFor(locale).file.image;
    let name = base;
    for (let n = 2; usedNames.has(name); n++) name = withSuffix(base, n);
    usedNames.add(name);
    plans.push({ url: image.url, path: `quiz/${name}` });
  }
  return plans;
}

/**
 * Downloads the planned images, one at a time and in order.
 * Only URLs of the same `origin` are requested; the rest are not requested.
 * An image is accepted if the response is ok, its Content-Type starts with
 * "image/" and it is at most MAX_IMAGE_BYTES in size. Each image that is not
 * accepted (or whose download throws) gives {code:'image-not-downloaded', detail:url}.
 * Returns the map url → file only for the accepted ones.
 */
export async function fetchAssets(
  plans: AssetPlan[],
  origin: string,
  fetchImage: FetchImage,
): Promise<{ files: Map<string, FetchedAsset>; warnings: ExportWarning[] }> {
  const files = new Map<string, FetchedAsset>();
  const warnings: ExportWarning[] = [];
  for (const plan of plans) {
    let accepted = false;
    if (new URL(plan.url).origin === origin) {
      try {
        const response = await fetchImage(plan.url);
        const type = response.headers.get('content-type') ?? '';
        if (response.ok && type.toLowerCase().startsWith('image/')) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length <= MAX_IMAGE_BYTES) {
            files.set(plan.url, { path: plan.path, bytes });
            accepted = true;
          }
        }
      } catch {
        accepted = false;
      }
    }
    if (!accepted) warnings.push({ code: 'image-not-downloaded', detail: plan.url });
  }
  return { files, warnings };
}

function safeName(url: string): string {
  const last = new URL(url).pathname.split('/').pop() ?? '';
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    decoded = last;
  }
  return decoded.replace(/[^A-Za-z0-9._-]+/g, '_');
}

function withSuffix(name: string, n: number): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)}-${n}${name.slice(dot)}` : `${name}-${n}`;
}
