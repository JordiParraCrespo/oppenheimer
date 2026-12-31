import { describe, expect, it } from 'vitest';
import { MODEL_ID_MAX } from '../primitives';
import { sessionLaunchSchema } from '../session.schema';

/** What a session starts with: a model id past the column would fail its insert, not its form. */
describe('sessionLaunchSchema', () => {
  it('takes a model id up to its bound, and never an empty one', () => {
    const takes = (model: string) => sessionLaunchSchema.safeParse({ model }).success;
    expect(takes('m'.repeat(MODEL_ID_MAX))).toBe(true);
    expect(takes('m'.repeat(MODEL_ID_MAX + 1))).toBe(false);
    expect(takes('')).toBe(false);
  });
});
