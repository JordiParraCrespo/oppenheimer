import type { SessionPlace } from '@oppenheimer/shared';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import type {
  PlanLimitReading,
  SessionAttentionDay,
  SessionLabel,
  SessionTokenHour,
  SessionToolDay,
  SessionToolTotal,
} from './database/session-analytics.repository.port';
import type { ActivityEvent, ActivitySession } from './domain/activity/session-activity.policy';
import type { SessionOrigin } from './domain/transcript/session-turn.policy';

/**
 * The analytics aggregates' rows, as `SessionAnalyticsRepository` reads them.
 * Postgres sums `bigint` into `numeric` and `pg` returns it as a string, and a
 * timestamp as a `Date`, so each figure is read here once.
 */
export class SessionAnalyticsMapper {
  static toAttentionDay(row: unknown): SessionAttentionDay {
    const r = record(row);
    return {
      ...key(r),
      day: String(r.day),
      openSeconds: count(r.openSeconds),
      attendedSeconds: count(r.attendedSeconds),
    };
  }

  static toTokenHour(row: unknown): SessionTokenHour {
    const r = record(row);
    return {
      ...key(r),
      hourStart: instant(r.hourStart),
      day: String(r.day),
      hourOfDay: count(r.hourOfDay),
      model: String(r.model),
      messages: count(r.messages),
      inputTokens: count(r.inputTokens),
      outputTokens: count(r.outputTokens),
      cacheReadTokens: count(r.cacheReadTokens),
      cacheWriteTokens: count(r.cacheWriteTokens),
    };
  }

  static toToolTotal(row: unknown): SessionToolTotal {
    const r = record(row);
    return {
      ...key(r),
      tool: String(r.tool),
      calls: count(r.calls),
      errors: r.errors === null || r.errors === undefined ? null : count(r.errors),
    };
  }

  static toToolDay(row: unknown): SessionToolDay {
    const r = record(row);
    return {
      projectId: String(r.projectId),
      day: String(r.day),
      tool: String(r.tool),
      calls: count(r.calls),
      errors: r.errors === null || r.errors === undefined ? null : count(r.errors),
    };
  }

  static toPlanReading(row: unknown): PlanLimitReading {
    const r = record(row);
    return {
      hostId: String(r.hostId),
      agent: String(r.agent),
      window: String(r.window) as PlanLimitWindow,
      observedAt: instant(r.observedAt),
      usedPercent: count(r.usedPercent),
      resetsAt: r.resetsAt === null || r.resetsAt === undefined ? null : instant(r.resetsAt),
    };
  }

  static toBounds(row: unknown): { start: number; end: number } {
    const r = record(row);
    return { start: instant(r.start), end: instant(r.end) };
  }

  /** A session as the activity read lists it, its log still to be attached. */
  static toActivitySession(row: unknown): ActivitySession {
    const r = record(row);
    return {
      sessionId: String(r.sessionId),
      projectId: String(r.projectId),
      hostId: typeof r.hostId === 'string' ? r.hostId : null,
      agent: String(r.agent),
      place: String(r.place) as SessionPlace,
      origin: String(r.origin) as SessionOrigin,
      createdAt: instant(r.createdAt),
      endedAt: r.endedAt === null || r.endedAt === undefined ? null : instant(r.endedAt),
      events: [],
    };
  }

  static toActivityEvent(row: unknown): { sessionId: string; event: ActivityEvent } {
    const r = record(row);
    return {
      sessionId: String(r.sessionId),
      event: {
        kind: String(r.kind),
        at: instant(r.occurredAt),
        state: typeof r.state === 'string' ? r.state : null,
        pull: typeof r.pull === 'string' ? r.pull : null,
      },
    };
  }

  static toLabel(row: unknown): SessionLabel {
    const r = record(row);
    return {
      sessionId: String(r.sessionId),
      name: String(r.name ?? ''),
      projectId: String(r.projectId),
      agent: String(r.agent),
    };
  }
}

function record(row: unknown): Record<string, unknown> {
  return typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {};
}

function key(r: Record<string, unknown>) {
  return {
    sessionId: String(r.sessionId),
    projectId: String(r.projectId),
    hostId: typeof r.hostId === 'string' ? r.hostId : null,
    agent: String(r.agent),
  };
}

function count(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function instant(value: unknown): number {
  return value instanceof Date ? value.getTime() : Date.parse(String(value));
}
