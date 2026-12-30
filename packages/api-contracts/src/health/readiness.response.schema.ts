import { z } from 'zod';

const PROBE_STATUSES = ['ok', 'error'] as const;

/**
 * The only reason a readiness answer gives for a dependency it could not use.
 * The probe is public, so a driver message, a host, a port or a refused
 * credential never reaches it: the log carries those. Typing the field as
 * this one value makes leaking a message a compile error.
 */
export const DEPENDENCY_UNAVAILABLE = 'unavailable';

export const dependencyStatusSchema = z
  .object({
    status: z
      .enum(PROBE_STATUSES)
      .meta({ description: '`ok` when the dependency answered in time, `error` otherwise.' }),
    message: z.literal(DEPENDENCY_UNAVAILABLE).optional().meta({
      description:
        'Present only with `error`, and always this one word. Why it failed is in the API log, never here.',
    }),
  })
  .meta({ id: 'DependencyStatusDto' });

export const readinessChecksSchema = z
  .object({
    database: dependencyStatusSchema.meta({
      description: 'PostgreSQL, proved by a ping within `HEALTH_DATABASE_TIMEOUT_MS`.',
    }),
    redis: dependencyStatusSchema.meta({
      description: 'Redis, proved by a `PING` within `HEALTH_REDIS_TIMEOUT_MS`.',
    }),
  })
  .meta({ id: 'ReadinessChecksDto' });

export const readinessResponseSchema = z
  .object({
    status: z.enum(PROBE_STATUSES).meta({
      description: '`ok` only when every check is `ok`; served with 200, and `error` with 503.',
    }),
    checks: readinessChecksSchema,
  })
  .meta({ id: 'ReadinessResponseDto' });

export const livenessResponseSchema = z
  .object({
    status: z.literal('ok').meta({ description: 'Always `ok`: the process answered.' }),
  })
  .meta({ id: 'LivenessResponseDto' });
