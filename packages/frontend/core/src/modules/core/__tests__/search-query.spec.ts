import { describe, expect, it } from 'vitest';
import { searchQueryOf } from '../search-query';

/**
 * A search box sends what the API's `q` takes: a paste past its limit is cut
 * to it rather than refused with a 400 Try again cannot get past, and the cut
 * never leaves half an emoji (a lone surrogate Postgres refuses).
 */
describe('searchQueryOf', () => {
  it('trims and keeps a search within the limit as typed, wildcards and all', () => {
    expect(searchQueryOf('  50%_off  ', 200)).toBe('50%_off');
  });

  it('cuts a long paste on a code point, never inside an emoji', () => {
    const cut = searchQueryOf(`${'a'.repeat(199)}😀b`, 200);
    expect(cut).toBe('a'.repeat(199));
    expect(searchQueryOf(`${'a'.repeat(198)}😀b`, 200)).toBe(`${'a'.repeat(198)}😀`);
  });

  it('drops the spaces a cut leaves at the end', () => {
    expect(searchQueryOf('ab cd', 3)).toBe('ab');
  });
});
