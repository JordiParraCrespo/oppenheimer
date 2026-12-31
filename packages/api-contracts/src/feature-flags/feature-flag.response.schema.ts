import {
  FLAG_ATTRIBUTES,
  FLAG_BUCKET_UNITS,
  FLAG_KINDS,
  FLAG_OPERATORS,
  FLAG_REASONS,
} from '@oppenheimer/shared/feature-flags';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A flag value: a boolean, or the name of a variant. */
const flagValueSchema = z.union([z.boolean(), z.string()]);

export const flagConditionSchema = z
  .object({
    attribute: z.enum(FLAG_ATTRIBUTES),
    operator: z.enum(FLAG_OPERATORS),
    values: z.array(z.string()),
  })
  .meta({ id: 'FlagConditionDto' });

export const flagSplitArmSchema = z
  .object({
    value: flagValueSchema,
    weight: z
      .number()
      .meta({ description: 'Percentage of the audience, 0–100. The arms sum to 100.' }),
  })
  .meta({ id: 'FlagSplitArmDto' });

/** Exactly one of `value` or `split` is present. */
export const flagServeSchema = z
  .object({
    value: flagValueSchema.optional().meta({ description: 'Serve one value to everyone reached.' }),
    split: z
      .array(flagSplitArmSchema)
      .optional()
      .meta({ description: 'Split the audience between values by a deterministic hash.' }),
  })
  .meta({ id: 'FlagServeDto' });

export const flagRuleSchema = z
  .object({
    id: z.string(),
    description: z.string().optional(),
    conditions: z
      .array(flagConditionSchema)
      .meta({ description: 'ANDed. Empty matches everyone.' }),
    serve: flagServeSchema,
  })
  .meta({ id: 'FlagRuleDto' });

export const featureFlagConfigResponseSchema = z
  .object({
    enabled: z
      .boolean()
      .meta({ description: 'The master switch. Off serves the default to everyone.' }),
    rules: z.array(flagRuleSchema).meta({ description: 'Ordered; the first match decides.' }),
    fallthrough: flagServeSchema.meta({ description: 'Served when enabled and no rule matched.' }),
    updatedBy: z
      .string()
      .nullable()
      .meta({ description: 'The account that last changed it; null until somebody has.' }),
    updatedAt: instantSchema,
  })
  .meta({ id: 'FeatureFlagConfigResponseDto' });

/** A catalog flag, with its targeting on this deployment if any has been saved. */
export const featureFlagResponseSchema = z
  .object({
    key: z.string(),
    description: z.string(),
    kind: z.enum(FLAG_KINDS),
    owner: z.string(),
    type: z.enum(['boolean', 'variant']),
    variants: z
      .array(z.string())
      .meta({ description: 'The values a variant flag takes; empty for a boolean flag.' }),
    defaultValue: flagValueSchema.meta({
      description: 'The safe value, served when nothing else decides.',
    }),
    client: z.boolean().meta({ description: 'Whether clients may read it.' }),
    bucketBy: z.enum(FLAG_BUCKET_UNITS),
    expiresAt: z.string().nullable().meta({ description: 'YYYY-MM-DD, for temporary flags.' }),
    expired: z
      .boolean()
      .meta({ description: 'A temporary flag past its expiry date: remove it from the code.' }),
    config: featureFlagConfigResponseSchema
      .nullable()
      .meta({ description: 'Null until targeting is first saved; the flag serves its default.' }),
  })
  .meta({ id: 'FeatureFlagResponseDto' });

export const flagEvaluationResponseSchema = z
  .object({
    key: z.string(),
    value: flagValueSchema,
    reason: z.enum(FLAG_REASONS),
    ruleId: z.string().optional().meta({ description: 'The rule that decided, when one did.' }),
  })
  .meta({ id: 'FlagEvaluationResponseDto' });

export const clientFeatureFlagsResponseSchema = z
  .object({
    version: z
      .string()
      .meta({ description: 'Changes whenever any flag or segment configuration does.' }),
    flags: z
      .record(z.string(), flagValueSchema)
      .meta({ description: 'Every client flag, keyed by name.' }),
  })
  .meta({ id: 'ClientFeatureFlagsResponseDto' });
