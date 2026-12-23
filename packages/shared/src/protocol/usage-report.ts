import { z } from 'zod/v4';

/**
 * What a runner reports, about once a minute, of the work a session's agent
 * did: tokens per model, calls per tool and the plan's limits, read off the
 * agent's own transcript on the host whether or not anyone is attached.
 *
 * Like `turn.ended`, this is an **event payload**, not a link message: it
 * rides `events.append` as a `kind` and a JSON-string `payload` (so at most
 * `PROTOCOL_MAX_EVENT_PAYLOAD_BYTES`; the runner splits a larger report across
 * events). The Go twin is generated from this file
 * (`scripts/emit-usage-report.cjs`).
 *
 * Every bucket is a **running total**, not what changed since the last
 * report: the control plane keeps the greater of what it has and what it
 * gets, column by column, so a report resent, replayed or read again from the
 * start by a restarted runner never counts twice. The one exception is a runner
 * that learned to count better, which may come out lower: it raises
 * `counting`, a bucket counted a newer way replaces the stored one, and one
 * that turns out to hold nothing is sent as zero, which removes it.
 *
 * A bucket is one transcript file (`source`: a conversation, or a subagent's
 * own file), one hour (`hour`, Unix seconds at the hour's start, by the
 * transcript's own timestamps) and one model or tool. Nothing of the
 * conversation is in it: counts, model ids, tool names and the plan's
 * percentages.
 */
export const USAGE_REPORTED_EVENT_KIND = 'usage.reported';

/** The bounds of a usage report, in characters and items. */
export const USAGE_REPORT_LIMITS = {
  source: 128,
  model: 64,
  tool: 128,
  tokens: 64,
  tools: 64,
  limits: 8,
  counting: 32_767,
} as const;

const count = z.number().int().nonnegative();
const unixSeconds = z.number().int().nonnegative();
const hour = unixSeconds.refine((seconds) => seconds % 3600 === 0, 'an hour starts on the hour');
const source = z.string().min(1).max(USAGE_REPORT_LIMITS.source);

export const usageTokensBucketSchema = z.object({
  source,
  hour,
  model: z.string().min(1).max(USAGE_REPORT_LIMITS.model),
  /** Assistant messages the model answered with. */
  messages: count,
  /** Uncached input tokens. */
  inputTokens: count,
  outputTokens: count,
  /** Input tokens served from the prompt cache. */
  cacheReadTokens: count,
  /** Input tokens written to the prompt cache. */
  cacheWriteTokens: count,
});

export const usageToolBucketSchema = z
  .object({
    source,
    hour,
    /** The tool's name as the agent calls it; an MCP tool keeps `mcp__server__tool`. */
    tool: z.string().min(1).max(USAGE_REPORT_LIMITS.tool),
    calls: count,
    /** Calls whose result was an error; absent where the agent does not say. */
    errors: count.optional(),
  })
  .refine((bucket) => bucket.errors === undefined || bucket.errors <= bucket.calls, {
    message: 'a tool cannot fail more often than it was called',
    path: ['errors'],
  });

export const PLAN_LIMIT_WINDOWS = ['five_hour', 'seven_day'] as const;
export type PlanLimitWindow = (typeof PLAN_LIMIT_WINDOWS)[number];

export const usageLimitSampleSchema = z.object({
  window: z.enum(PLAN_LIMIT_WINDOWS),
  /** How much of the window the account has used, 0 to 100. */
  usedPercent: z.number().min(0).max(100),
  /** When the window resets, in Unix seconds; absent when the agent did not say. */
  resetsAt: unixSeconds.optional(),
  /** When the agent reported it, in Unix seconds. */
  observedAt: unixSeconds,
});

export const usageReportedPayloadSchema = z.object({
  /** The way the runner counted these buckets; an older runner does not say, which is the first. */
  counting: z.number().int().min(1).max(USAGE_REPORT_LIMITS.counting).default(1),
  tokens: z.array(usageTokensBucketSchema).max(USAGE_REPORT_LIMITS.tokens).default([]),
  tools: z.array(usageToolBucketSchema).max(USAGE_REPORT_LIMITS.tools).default([]),
  limits: z.array(usageLimitSampleSchema).max(USAGE_REPORT_LIMITS.limits).default([]),
});

export type UsageTokensBucket = z.infer<typeof usageTokensBucketSchema>;
export type UsageToolBucket = z.infer<typeof usageToolBucketSchema>;
export type UsageLimitSample = z.infer<typeof usageLimitSampleSchema>;
export type UsageReportedPayload = z.infer<typeof usageReportedPayloadSchema>;
