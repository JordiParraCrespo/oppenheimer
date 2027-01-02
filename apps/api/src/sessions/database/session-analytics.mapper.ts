import type { HostId, ProjectId, SessionId, SessionPlace } from '@oppenheimer/shared';
import { recordOf } from '@oppenheimer/shared/json';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import type { ActivityEvent, ActivitySession } from '../domain/activity/session-activity.policy';
import type { SessionOrigin } from '../domain/transcript/session-turn.policy';
import type {
  PlanLimitReading,
  SessionAttentionDay,
  SessionLabel,
  SessionTokenHour,
  SessionToolDay,
  SessionToolTotal,
} from './session-analytics.repository.port';

/** Aggregate rows carry our ids as the statement selected them, and figures as the driver sent them. */
export type Row<Ids> = Ids & Record<string, unknown>;

export type SessionKeyRow = Row<{
  sessionId: SessionId;
  projectId: ProjectId;
  hostId: HostId | null;
}>;

function key(r: SessionKeyRow) {
  return {
    sessionId: r.sessionId,
    projectId: r.projectId,
    hostId: r.hostId ?? null,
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

/**
 * The analytics aggregates' rows, as `SessionAnalyticsRepository` reads them.
 * Postgres sums `bigint` into `numeric` and `pg` returns it as a string, and a
 * timestamp as a `Date`, so each figure is read here once.
 */
export class SessionAnalyticsMapper {
  static toAttentionDay(r: SessionKeyRow): SessionAttentionDay {
    return {
      ...key(r),
      day: String(r.day),
      openSeconds: count(r.openSeconds),
      attendedSeconds: count(r.attendedSeconds),
    };
  }

  static toTokenHour(r: SessionKeyRow): SessionTokenHour {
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

  static toToolTotal(r: SessionKeyRow): SessionToolTotal {
    return {
      ...key(r),
      tool: String(r.tool),
      calls: count(r.calls),
      errors: r.errors === null || r.errors === undefined ? null : count(r.errors),
    };
  }

  static toToolDay(r: Row<{ projectId: ProjectId }>): SessionToolDay {
    return {
      projectId: r.projectId,
      day: String(r.day),
      tool: String(r.tool),
      calls: count(r.calls),
      errors: r.errors === null || r.errors === undefined ? null : count(r.errors),
    };
  }

  static toPlanReading(r: Row<{ hostId: HostId }>): PlanLimitReading {
    return {
      hostId: r.hostId,
      agent: String(r.agent),
      window: String(r.window) as PlanLimitWindow,
      observedAt: instant(r.observedAt),
      usedPercent: count(r.usedPercent),
      resetsAt: r.resetsAt === null || r.resetsAt === undefined ? null : instant(r.resetsAt),
    };
  }

  static toBounds(row: unknown): { start: number; end: number } {
    const r = recordOf(row);
    return { start: instant(r.start), end: instant(r.end) };
  }

  /** A session as the activity read lists it, its log still to be attached. */
  static toActivitySession(r: SessionKeyRow): ActivitySession {
    return {
      sessionId: r.sessionId,
      projectId: r.projectId,
      hostId: r.hostId ?? null,
      agent: String(r.agent),
      place: String(r.place) as SessionPlace,
      origin: String(r.origin) as SessionOrigin,
      createdAt: instant(r.createdAt),
      endedAt: r.endedAt === null || r.endedAt === undefined ? null : instant(r.endedAt),
      events: [],
    };
  }

  static toActivityEvent(r: Row<{ sessionId: SessionId }>): {
    sessionId: SessionId;
    event: ActivityEvent;
  } {
    return {
      sessionId: r.sessionId,
      event: {
        kind: String(r.kind),
        at: instant(r.occurredAt),
        state: typeof r.state === 'string' ? r.state : null,
        pull: typeof r.pull === 'string' ? r.pull : null,
      },
    };
  }

  static toLabel(r: Row<{ sessionId: SessionId; projectId: ProjectId }>): SessionLabel {
    return {
      sessionId: r.sessionId,
      name: String(r.name ?? ''),
      projectId: r.projectId,
      agent: String(r.agent),
    };
  }
}
