import { describe, expect, it } from 'vitest';
import {
  heldAt,
  letters,
  limitsHeldBy,
  listOf,
  refusedAt,
} from '../../schemas/__tests__/refused-at.spec-support.js';
import {
  createFlagSegmentSchema,
  evaluateFeatureFlagSchema,
  FLAG_APP_VERSION_MAX,
  FLAG_DESCRIPTION_MAX,
  FLAG_SEGMENT_NAME_MAX,
  flagServeSchema,
  MAX_FLAG_CONDITIONS,
  MAX_FLAG_RULES,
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

describe('a flag’s limits', () => {
  it('hold its rules, the arms of a split and the reason of a change', () => {
    expect(
      limitsHeldBy(updateFeatureFlagSchema, (over) => ({
        enabled: true,
        rules: listOf(MAX_FLAG_RULES + over, (at) => ({
          id: at === 0 ? letters(64 + over) : `rule-${at}`,
          description: at === 0 ? letters(FLAG_DESCRIPTION_MAX + over) : undefined,
          conditions: [],
          serve: { value: true },
        })),
        fallthrough: { value: false },
        comment: letters(500 + over),
      })),
    ).toEqual(heldAt('rules.0.id', 'rules.0.description', 'rules', 'comment'));
    const arms = (length: number) =>
      listOf(length, (at) => ({ value: `arm-${at}`, weight: at < 10 ? 10 : 0 }));
    expect(limitsHeldBy(flagServeSchema, (over) => ({ split: arms(10 + over) }))).toEqual(
      heldAt('split'),
    );
  });

  it.each([
    ['made', createFlagSegmentSchema],
    ['changed', updateFlagSegmentSchema],
  ])('hold a segment that is %s', (_, schema) => {
    expect(
      limitsHeldBy(schema, (over) => ({
        key: 'staff',
        name: letters(FLAG_SEGMENT_NAME_MAX + over),
        description: letters(FLAG_DESCRIPTION_MAX + over),
        conditions: listOf(MAX_FLAG_CONDITIONS + over, () => onPlatform),
      })),
    ).toEqual(heldAt('name', 'description', 'conditions'));
  });

  it('hold who a flag is evaluated for', () => {
    expect(
      limitsHeldBy(evaluateFeatureFlagSchema, (over) => ({
        userId: letters(64 + over),
        organizationId: letters(64 + over),
        email: letters(320 + over),
        platformRole: letters(64 + over),
        appVersion: letters(FLAG_APP_VERSION_MAX + over),
      })),
    ).toEqual(heldAt('userId', 'organizationId', 'email', 'platformRole', 'appVersion'));
  });
});
