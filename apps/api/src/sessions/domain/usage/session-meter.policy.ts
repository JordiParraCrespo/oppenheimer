import {
  USAGE_REPORTED_EVENT_KIND,
  type UsageReportedPayload,
  usageReportedPayloadSchema,
} from '@oppenheimer/shared/protocol';

/** A usage report from a runner's batch, or why it cannot be stored. */
export type MeterReport =
  | { idempotencyKey: string; payload: UsageReportedPayload }
  | { idempotencyKey: string; refused: string };

/**
 * Takes the usage reports out of a runner's batch. They go to the meter's
 * tables, not the session's log: one a minute would grow the log by a row a
 * minute and move the session's last event on each. A report that does not
 * parse is refused, so the runner stops resending it.
 */
export function takeMeterReports<
  E extends { idempotencyKey: string; kind: string; payload: string },
>(events: readonly E[]): { reports: MeterReport[]; rest: E[] } {
  const reports: MeterReport[] = [];
  const rest: E[] = [];
  for (const event of events) {
    if (event.kind !== USAGE_REPORTED_EVENT_KIND) {
      rest.push(event);
      continue;
    }
    const parsed = usageReportedPayloadSchema.safeParse(parseJson(event.payload));
    reports.push(
      parsed.success
        ? { idempotencyKey: event.idempotencyKey, payload: oneRowPerBucket(parsed.data) }
        : { idempotencyKey: event.idempotencyKey, refused: 'not a usage report' },
    );
  }
  return { reports, rest };
}

/**
 * One bucket per key, at the greatest of each count: an upsert cannot touch a
 * row twice in one statement, and the stored row keeps the greatest anyway.
 */
function oneRowPerBucket(payload: UsageReportedPayload): UsageReportedPayload {
  const tokens = new Map<string, UsageReportedPayload['tokens'][number]>();
  for (const bucket of payload.tokens) {
    const key = JSON.stringify([bucket.source, bucket.hour, bucket.model]);
    const held = tokens.get(key);
    tokens.set(
      key,
      held
        ? {
            ...held,
            messages: Math.max(held.messages, bucket.messages),
            inputTokens: Math.max(held.inputTokens, bucket.inputTokens),
            outputTokens: Math.max(held.outputTokens, bucket.outputTokens),
            cacheReadTokens: Math.max(held.cacheReadTokens, bucket.cacheReadTokens),
            cacheWriteTokens: Math.max(held.cacheWriteTokens, bucket.cacheWriteTokens),
          }
        : bucket,
    );
  }
  const tools = new Map<string, UsageReportedPayload['tools'][number]>();
  for (const bucket of payload.tools) {
    const key = JSON.stringify([bucket.source, bucket.hour, bucket.tool]);
    const held = tools.get(key);
    const errors = greatestKnown(held?.errors, bucket.errors);
    tools.set(
      key,
      held
        ? {
            ...held,
            calls: Math.max(held.calls, bucket.calls),
            ...(errors === undefined ? {} : { errors }),
          }
        : bucket,
    );
  }
  const limits = new Map<string, UsageReportedPayload['limits'][number]>();
  for (const limit of payload.limits) limits.set(`${limit.window}:${limit.observedAt}`, limit);
  return {
    counting: payload.counting,
    tokens: [...tokens.values()],
    tools: [...tools.values()],
    limits: [...limits.values()],
  };
}

/** An older runner counts no errors, which is not a count of zero. */
function greatestKnown(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  return b === undefined ? a : Math.max(a, b);
}

function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}
