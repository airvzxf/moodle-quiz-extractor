import { describe, expect, it } from 'vitest';
import { cleanUrl, normalizeSpace } from '@/shared/text';

describe('normalizeSpace', () => {
  it('collapses spaces, line breaks and &nbsp; into a single space', () => {
    expect(normalizeSpace('  1C,  2A,\n\t3D  ')).toBe('1C, 2A, 3D');
  });

  it('returns an empty string if there are only spaces', () => {
    expect(normalizeSpace(' \n ')).toBe('');
  });
});

describe('cleanUrl', () => {
  const base = 'https://moodle.example.test/mod/quiz/attempt.php?attempt=1';

  it('resolves relative paths against the page', () => {
    expect(cleanUrl('/pluginfile.php/1/a.png', base)).toBe('https://moodle.example.test/pluginfile.php/1/a.png');
  });

  it('removes the query and the fragment so as not to save tokens', () => {
    expect(cleanUrl('https://moodle.example.test/x.png?token=abc&time=1#f', base)).toBe(
      'https://moodle.example.test/x.png',
    );
  });

  it('discards schemes that are not http(s)', () => {
    expect(cleanUrl('data:image/png;base64,AAAA', base)).toBeNull();
    expect(cleanUrl('javascript:alert(1)', base)).toBeNull();
  });

  it('discards empty or null values', () => {
    expect(cleanUrl(null, base)).toBeNull();
    expect(cleanUrl('   ', base)).toBeNull();
  });
});
