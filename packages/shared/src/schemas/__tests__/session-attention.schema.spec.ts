import { describe, expect, it } from 'vitest';
import {
  ATTENTION_SPAN_MAX_HOURS,
  attentionBucketSchema,
  recordSessionAttentionSchema,
  SECONDS_PER_HOUR,
} from '../session.schema.js';
import { heldAt, limitsHeldBy, listOf, refusedAt } from './refused-at.spec-support.js';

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

it('holds a report of attention to its hours', () => {
  const hour = { hourStart: '2027-03-01T09:00:00Z', openSeconds: 60, attendedSeconds: 60 };
  expect(
    limitsHeldBy(recordSessionAttentionSchema, (over) => ({
      buckets: listOf(ATTENTION_SPAN_MAX_HOURS + over, () => hour),
    })),
  ).toEqual(heldAt('buckets'));
});
