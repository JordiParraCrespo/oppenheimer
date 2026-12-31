import { describe, expect, it } from 'vitest';
import { refusedAt } from '../../schemas/__tests__/refused-at.spec-support.js';
import {
  createFlagSegmentSchema,
  flagServeSchema,
  updateFeatureFlagSchema,
  updateFlagSegmentSchema,
} from '../schema.js';

const onPlatform = { attribute: 'platform', operator: 'in', values: ['web'] };
const onSegment = { attribute: 'segment', operator: 'in', values: ['staff'] };

describe('a segment’s conditions', () => {
  // What breaks this: a segment that names a segment, which the evaluator would follow in a circle.
  it('may not name another segment, when it is made or changed', () => {
    const segment = { key: 'staff', name: 'Staff' };
    expect(refusedAt(createFlagSegmentSchema, { ...segment, conditions: [onPlatform] })).toEqual(
      [],
    );
    expect(
      refusedAt(createFlagSegmentSchema, { ...segment, conditions: [onPlatform, onSegment] }),
    ).toEqual(['conditions.1.attribute']);
    expect(refusedAt(updateFlagSegmentSchema, { conditions: [onSegment] })).toEqual([
      'conditions.0.attribute',
    ]);
  });
});

describe('a flag’s targeting', () => {
  const split = (...weights: number[]) => ({
    split: weights.map((weight, at) => ({ value: `arm-${at}`, weight })),
  });

  it('takes a split whose weights cover everyone, and no other', () => {
    expect(flagServeSchema.safeParse(split(33.33, 33.33, 33.34)).success).toBe(true);
    expect(flagServeSchema.safeParse(split(33.33, 33.33, 33.33)).success).toBe(false);
    expect(flagServeSchema.safeParse(split(33.333, 66.667)).success).toBe(false);
  });

  it('names each rule once', () => {
    const rule = (id: string) => ({ id, conditions: [], serve: { value: true } });
    const targeting = (...rules: unknown[]) => ({
      enabled: true,
      rules,
      fallthrough: { value: false },
    });
    expect(refusedAt(updateFeatureFlagSchema, targeting(rule('a'), rule('b')))).toEqual([]);
    expect(refusedAt(updateFeatureFlagSchema, targeting(rule('a'), rule('a')))).toEqual(['rules']);
  });
});
