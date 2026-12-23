/** Collapses any run of spaces (including &nbsp;) into one and trims. */
export function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Resolves `raw` against `base` and returns the absolute URL WITHOUT query or
 * fragment. Returns null if it is not http(s) or cannot be parsed.
 */
export function cleanUrl(raw: string | null, base: string): string | null {
  if (raw === null || raw.trim() === '') return null;
  let url: URL;
  try {
    url = new URL(raw.trim(), base);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  url.search = '';
  url.hash = '';
  return url.toString();
}
