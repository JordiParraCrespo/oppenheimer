import { describe, expect, it } from 'vitest';
import { attentionBucketSchema, SECONDS_PER_HOUR } from '../session.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

describe('attentionBucketSchema', () => {
  const hour = (openSeconds: number, attendedSeconds: number) => ({
    hourStart: '2027-03-01T09:00:00Z',
    openSeconds,
    attendedSeconds,
  });

  it('takes attention as long as the tab was open, and no longer', () => {
    expect(refusedAt(attentionBucketSchema, hour(60, 60))).toEqual([]);
    expect(refusedAt(attentionBucketSchema, hour(60, 61))).toEqual(['attendedSeconds']);
  });

  it('takes no more than an hour in an hour', () => {
    expect(refusedAt(attentionBucketSchema, hour(SECONDS_PER_HOUR, 0))).toEqual([]);
    expect(refusedAt(attentionBucketSchema, hour(SECONDS_PER_HOUR + 1, 0))).toEqual([
      'openSeconds',
    ]);
  });
});
