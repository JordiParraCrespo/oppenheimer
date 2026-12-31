import { describe, expect, it } from 'vitest';
import { ifMatchVersion } from './if-match-version';

describe('ifMatchVersion', () => {
  it('reads the version with quotes and without', () => {
    expect(ifMatchVersion('3')).toBe(3);
    expect(ifMatchVersion(' "3" ')).toBe(3);
  });

  // Regression: a header that is no version read as 0 or NaN, and the write refused as stale.
  it('names no version for anything else', () => {
    for (const header of [undefined, '', '*', '0', '-1', '1.5', 'W/"3"']) {
      expect(ifMatchVersion(header)).toBeNull();
    }
  });
});
