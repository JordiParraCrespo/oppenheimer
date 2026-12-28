import { describe, expect, it } from 'vitest';
import { shareOf } from './share-of';

describe('shareOf', () => {
  it('is 0 of nothing rather than NaN', () => {
    expect(shareOf(0, 0)).toBe(0);
    expect(shareOf(1, 3)).toBe(33);
  });
});
