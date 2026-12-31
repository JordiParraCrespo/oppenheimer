import type { HostId, ProjectId, SessionId, SessionPlace } from '@oppenheimer/shared';
import { wallTimeAt, zonedWallTimeToInstant } from '@oppenheimer/shared/automations';
import { oneOf } from '@oppenheimer/shared/json';
import {
  READABLE_AGENT_STATES,
  type ReadableAgentState,
  SESSION_EVENT_KINDS,
} from '../session-state.policy';
import { SESSION_ORIGINS, type SessionOrigin } from '../transcript/session-turn.policy';

/**
 * What the sessions did over a range, read from their logs: how long the
 * agents worked, waited on the person and sat at their prompt, split at the
 * reader's midnights; how long the person took to answer a blocked agent;
 * starts, failed starts, restarts and the pull requests the agents followed.
 *
 * An agent's time is the gap between two of its `agent.observed` states. A
 * state lasts until the next observation of another state, or until the
 * agent's process ends (a stop, a failure, a close, a new start); an
 * observation of the same state again is a heartbeat, and keeps the span it
 * continues. `unknown` is the agent loading: it counts nowhere. Once the
 * session is stopped, failed or closed, a state observed after it opens no
 * span until a start the session fold would take: a cancelled cloud run
 * reports its agent at the prompt right after the stop, and that idle would
 * otherwise run to now.
 */

/** The kinds the read hands this policy; any other kind is ignored. */
export const SESSION_ACTIVITY_KINDS = [
  SESSION_EVENT_KINDS.AGENT_OBSERVED,
  SESSION_EVENT_KINDS.REQUESTED,
  SESSION_EVENT_KINDS.RETRY_REQUESTED,
  SESSION_EVENT_KINDS.STARTED,
  SESSION_EVENT_KINDS.RESTARTED,
  SESSION_EVENT_KINDS.FAILED,
  SESSION_EVENT_KINDS.STOPPED,
  SESSION_EVENT_KINDS.CLOSED,
  SESSION_EVENT_KINDS.PULL_WATCHED,
] as const;

/** The kinds after which no agent runs until it starts again. */
const ENDS_THE_AGENT = new Set<string>([
  SESSION_EVENT_KINDS.REQUESTED,
  SESSION_EVENT_KINDS.RETRY_REQUESTED,
  SESSION_EVENT_KINDS.STARTED,
  SESSION_EVENT_KINDS.RESTARTED,
  SESSION_EVENT_KINDS.FAILED,
  SESSION_EVENT_KINDS.STOPPED,
  SESSION_EVENT_KINDS.CLOSED,
]);

/** Where an agent's time goes: `done` is the manifest's own word for being at its prompt. */
type Bucket = 'working' | 'blocked' | 'idle';
const BUCKET_OF: Record<ReadableAgentState, Bucket> = {
  working: 'working',
  blocked: 'blocked',
  idle: 'idle',
  done: 'idle',
};

/** An answer slower than another hour's needs this many answers in its hour to name it. */
export const SLOWEST_HOUR_MIN_ANSWERS = 3;

export interface ActivityEvent {
  kind: string;
  /** Epoch milliseconds, the writer's clock. */
  at: number;
  /** An `agent.observed` state; null for any other kind. */
  state: string | null;
  /** A `pull.watched` that started following: `<githubRepoId>#<number>`; null otherwise. */
  pull: string | null;
}

export interface ActivitySession {
  sessionId: SessionId;
  projectId: ProjectId;
  hostId: HostId | null;
  agent: string;
  place: SessionPlace;
  origin: SessionOrigin;
  /** Epoch milliseconds: when the session was requested. */
  createdAt: number;
  /** When a closed session's agent last ended, epoch milliseconds; null while it is not closed. */
  endedAt: number | null;
  /**
   * In log order: the last state observed, the last request or retry and
   * the last other entry of these kinds before the range (what was running
   * when it began, and whether this attempt's agent had been seen), then
   * every one inside it.
   */
  events: readonly ActivityEvent[];
}

export interface ActivityWindow {
  /** The range's days, `YYYY-MM-DD`, in `timeZone`. */
  days: readonly string[];
  timeZone: string;
  /** Epoch milliseconds: the first day's midnight and the one after the last day. */
  start: number;
  end: number;
  /** The read's now: nothing is counted past it. */
  now: number;
}

export interface SessionActivityRow {
  sessionId: SessionId;
  projectId: ProjectId;
  hostId: HostId | null;
  agent: string;
  place: SessionPlace;
  origin: SessionOrigin;
  /** Requested inside the range. */
  started: boolean;
  failedStarts: number;
  restarts: number;
  /** The distinct pull requests it began following inside the range. */
  pulls: string[];
  /** Seconds of the range from its request (or the range's start) to its end, the range's end or now. */
  durationSeconds: number;
  /** Null when no state of its agent was observed in the range: not measured, never zero. */
  workingSeconds: number | null;
  blockedSeconds: number | null;
  idleSeconds: number | null;
}

export interface WaitingDay {
  medianSeconds: number | null;
  p75Seconds: number | null;
  answers: number;
}

export interface SessionActivityReport {
  rows: SessionActivityRow[];
  /** Seconds per day of the range, every session summed. */
  workingByDay: number[];
  blockedByDay: number[];
  idleByDay: number[];
  /** Waits that began on each day and were answered, in seconds. */
  waitingByDay: WaitingDay[];
  /** Every answered wait in the range. */
  answers: { medianSeconds: number | null; p75Seconds: number | null; count: number };
  /** The clock hour waits that began in took longest to answer, by median; null with too few answers. */
  slowestHour: { hour: number; medianSeconds: number; answers: number } | null;
  /** Sessions requested per day, by origin, and the starts that failed per day. */
  startsByDay: Record<SessionOrigin, number[]> & { failed: number[] };
  agents: { agent: string; started: number; failed: number }[];
  places: { place: SessionPlace; sessions: number }[];
  hosts: { hostId: HostId; sessions: number; workingSeconds: number }[];
}

/**
 * The range's report over `sessions`. A span still open is counted to the
 * range's end or `now`, whichever comes first; a span that began before the
 * range counts from its start. An answer is a wait that began in the range
 * and ended with the agent working again; a wait that began before the range,
 * or ended any other way, counts as waiting and is no answer.
 */
export function sessionActivityReport(
  sessions: readonly ActivitySession[],
  window: ActivityWindow,
): SessionActivityReport {
  const days = dayStarts(window);
  const until = Math.min(window.end, window.now);
  const zeros = () => window.days.map(() => 0);
  const byDay: Record<Bucket, number[]> = { working: zeros(), blocked: zeros(), idle: zeros() };
  const waitsByDay = window.days.map((): number[] => []);
  const waitsByHour = Array.from({ length: 24 }, (): number[] => []);
  const startsByDay = {
    ...(Object.fromEntries(SESSION_ORIGINS.map((origin) => [origin, zeros()])) as Record<
      SessionOrigin,
      number[]
    >),
    failed: zeros(),
  };
  const agents = new Map<string, { agent: string; started: number; failed: number }>();
  const places = new Map<SessionPlace, number>();
  const hosts = new Map<string, { hostId: HostId; sessions: number; workingSeconds: number }>();

  const rows = sessions.map((session) => {
    const totals: Record<Bucket, number> = { working: 0, blocked: 0, idle: 0 };
    let measured = false;
    let span: { bucket: Bucket; state: string; since: number } | null = null;
    // Whether this attempt's agent has been seen running: a state other than
    // `unknown` observed since the last request or retry. `session.started`
    // is no evidence: the runner reports it once the terminal exists, before
    // the clone, the worktree and the agent's launch.
    let agentSeen = false;
    // Why no agent runs now, as the session fold reads it: a late start does
    // not lift a failure (only a retry does), and nothing lifts a close.
    let halted: 'stopped' | 'failed' | 'closed' | null = null;
    let failedStarts = 0;
    let restarts = 0;
    const pulls = new Set<string>();
    const agent = agents.get(session.agent) ?? { agent: session.agent, started: 0, failed: 0 };
    agents.set(session.agent, agent);

    const close = (at: number, answered: boolean) => {
      if (!span) return;
      // The writer's clock can step back a little between two entries.
      const end = Math.max(at, span.since);
      const from = Math.max(span.since, window.start);
      const to = Math.min(end, until);
      if (to > from) {
        measured = true;
        totals[span.bucket] += (to - from) / 1000;
        addAcrossDays(byDay[span.bucket], days, from, to);
      }
      if (answered && span.bucket === 'blocked' && span.since >= window.start && end <= until) {
        const seconds = (end - span.since) / 1000;
        const day = dayIndexOf(days, span.since);
        if (day !== null) waitsByDay[day]?.push(seconds);
        waitsByHour[wallTimeAt(span.since, window.timeZone).hour]?.push(seconds);
      }
      span = null;
    };

    for (const event of session.events) {
      const inRange = event.at >= window.start && event.at < window.end;
      if (event.kind === SESSION_EVENT_KINDS.AGENT_OBSERVED) {
        if (halted) continue;
        const readable = oneOf(READABLE_AGENT_STATES, event.state);
        const bucket = readable ? BUCKET_OF[readable] : undefined;
        if (bucket) agentSeen = true;
        if (bucket && inRange) measured = true;
        if (span && span.state === event.state) continue;
        close(event.at, bucket === 'working');
        if (bucket && event.state) span = { bucket, state: event.state, since: event.at };
        continue;
      }
      if (event.kind === SESSION_EVENT_KINDS.PULL_WATCHED) {
        if (inRange && event.pull) pulls.add(event.pull);
        continue;
      }
      if (!ENDS_THE_AGENT.has(event.kind)) continue;
      close(event.at, false);
      switch (event.kind) {
        case SESSION_EVENT_KINDS.REQUESTED:
          agentSeen = false;
          break;
        case SESSION_EVENT_KINDS.RETRY_REQUESTED:
          agentSeen = false;
          if (halted === 'failed') halted = null;
          break;
        case SESSION_EVENT_KINDS.STARTED:
          if (halted === 'stopped') halted = null;
          break;
        case SESSION_EVENT_KINDS.RESTARTED:
          // A restart relaunches an agent that ran before: what fails after
          // it is a run, not a start.
          agentSeen = true;
          if (inRange) restarts += 1;
          if (halted !== 'closed') halted = null;
          break;
        case SESSION_EVENT_KINDS.STOPPED:
          halted = halted ?? 'stopped';
          break;
        case SESSION_EVENT_KINDS.CLOSED:
          halted = 'closed';
          break;
        case SESSION_EVENT_KINDS.FAILED:
          // A failure before this attempt's agent was seen running is a
          // start that failed; one after is a run that failed, which the
          // person sees elsewhere.
          if (!agentSeen && inRange) {
            failedStarts += 1;
            const day = dayIndexOf(days, event.at);
            if (day !== null) startsByDay.failed[day] = (startsByDay.failed[day] ?? 0) + 1;
            agent.failed += 1;
          }
          if (halted !== 'closed') halted = 'failed';
          break;
      }
    }
    close(until, false);

    const started = session.createdAt >= window.start && session.createdAt < window.end;
    if (started) {
      const day = dayIndexOf(days, session.createdAt);
      const series = startsByDay[session.origin];
      if (day !== null && series) series[day] = (series[day] ?? 0) + 1;
      agent.started += 1;
    }
    places.set(session.place, (places.get(session.place) ?? 0) + 1);
    if (session.hostId) {
      const host = hosts.get(session.hostId) ?? {
        hostId: session.hostId,
        sessions: 0,
        workingSeconds: 0,
      };
      host.sessions += 1;
      host.workingSeconds += totals.working;
      hosts.set(session.hostId, host);
    }
    const lifeEnd = Math.min(session.endedAt ?? until, until);
    const lifeStart = Math.max(session.createdAt, window.start);

    const row: SessionActivityRow = {
      sessionId: session.sessionId,
      projectId: session.projectId,
      hostId: session.hostId,
      agent: session.agent,
      place: session.place,
      origin: session.origin,
      started,
      failedStarts,
      restarts,
      pulls: [...pulls].sort(),
      durationSeconds: Math.max(0, (lifeEnd - lifeStart) / 1000),
      workingSeconds: measured ? totals.working : null,
      blockedSeconds: measured ? totals.blocked : null,
      idleSeconds: measured ? totals.idle : null,
    };
    return row;
  });

  const allWaits = waitsByDay.flat();
  return {
    rows,
    workingByDay: byDay.working,
    blockedByDay: byDay.blocked,
    idleByDay: byDay.idle,
    waitingByDay: waitsByDay.map((waits) => ({
      medianSeconds: quantile(waits, 0.5),
      p75Seconds: quantile(waits, 0.75),
      answers: waits.length,
    })),
    answers: {
      medianSeconds: quantile(allWaits, 0.5),
      p75Seconds: quantile(allWaits, 0.75),
      count: allWaits.length,
    },
    slowestHour: slowestHourOf(waitsByHour),
    startsByDay,
    agents: [...agents.values()]
      .filter((row) => row.started > 0 || row.failed > 0)
      .sort((a, b) => b.started - a.started || a.agent.localeCompare(b.agent)),
    places: [...places]
      .map(([place, count]) => ({ place, sessions: count }))
      .sort((a, b) => b.sessions - a.sessions || a.place.localeCompare(b.place)),
    hosts: [...hosts.values()].sort(
      (a, b) => b.sessions - a.sessions || a.hostId.localeCompare(b.hostId),
    ),
  };
}

/**
 * The value below which a share `q` of `values` falls, between the two
 * nearest when it lands between them, so the median of an even count is the
 * mean of its middle two. Null for no values.
 */
export function quantile(values: readonly number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  const lowValue = sorted[low] as number;
  return lowValue + ((sorted[high] as number) - lowValue) * (at - low);
}

function slowestHourOf(waitsByHour: readonly number[][]): SessionActivityReport['slowestHour'] {
  let slowest: SessionActivityReport['slowestHour'] = null;
  waitsByHour.forEach((waits, hour) => {
    if (waits.length < SLOWEST_HOUR_MIN_ANSWERS) return;
    const median = quantile(waits, 0.5) as number;
    if (!slowest || median > slowest.medianSeconds) {
      slowest = { hour, medianSeconds: median, answers: waits.length };
    }
  });
  return slowest;
}

/** Each day's first instant in the window's zone, then the window's end. */
function dayStarts(window: ActivityWindow): number[] {
  const starts = window.days.map((day) => {
    const [year, month, date] = day.split('-').map(Number) as [number, number, number];
    return zonedWallTimeToInstant({ year, month, day: date, hour: 0, minute: 0 }, window.timeZone);
  });
  return [...starts, window.end];
}

function dayIndexOf(starts: readonly number[], at: number): number | null {
  for (let i = 0; i < starts.length - 1; i += 1) {
    if (at >= (starts[i] as number) && at < (starts[i + 1] as number)) return i;
  }
  return null;
}

/** Adds `[from, to)` to the days it covers, cut at each midnight, in seconds. */
function addAcrossDays(target: number[], starts: readonly number[], from: number, to: number) {
  for (let i = 0; i < starts.length - 1; i += 1) {
    const overlap = Math.min(to, starts[i + 1] as number) - Math.max(from, starts[i] as number);
    if (overlap > 0) target[i] = (target[i] ?? 0) + overlap / 1000;
  }
}
