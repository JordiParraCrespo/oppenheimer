import {
  SESSION_FAILED_EVENT_KIND,
  SESSION_FIRST_PROMPT_EVENT_KIND,
  SESSION_RESTARTED_EVENT_KIND,
  SESSION_RETRY_REQUESTED_EVENT_KIND,
  SESSION_START_STEPS,
  SESSION_STARTED_EVENT_KIND,
  SESSION_STEP_EVENT_KIND,
  type SessionStartStepId,
  type SessionStepStatus,
  sessionFailedPayloadSchema,
  sessionFirstPromptPayloadSchema,
  sessionStepPayloadSchema,
} from '@oppenheimer/shared/protocol';

/**
 * What the console draws while a session starts: the host's own account of it,
 * read off the session's log.
 *
 * The runner logs `session.step` (`@oppenheimer/shared/protocol`) as each step
 * starts and lands, and `session.failed` carries the host's reason. A step
 * nobody reported is pending: nothing here advances on its own.
 *
 * `session.started` is not the end of it. It means the session's pane exists,
 * which is before the clone, so the row reads `open` while the steps are still
 * running. The start is over when the agent step lands: that is when the agent
 * is running in the worktree and the terminal has something to show.
 */

export type { SessionStartStepId };

/** The first task a session was started with: its words, and how many files went with it. */
export interface SessionFirstTask {
  text: string;
  files: number;
}

/** One entry of the start log, parsed against the schema the runner writes. */
export type SessionStartEntry =
  | {
      seq: number;
      kind: 'step';
      step: SessionStartStepId;
      status: SessionStepStatus;
      durationMs: number | null;
      /** The clone is the repository's first download to this host, not a fetch. */
      download: boolean;
    }
  | { seq: number; kind: 'task'; task: SessionFirstTask }
  | { seq: number; kind: 'started' }
  | { seq: number; kind: 'failed'; detail: string | null; code: string | null }
  /** A failed start tried again: what came before it is the attempt that failed. */
  | { seq: number; kind: 'retried'; at: Date | null }
  /** The host brought the terminal back: a start cut short before it is over. */
  | { seq: number; kind: 'restarted' };

/** A raw log entry as the API returns it: the kind and a payload of unknown shape. */
export interface RawSessionLogEntry {
  seq: number;
  kind: string;
  payload: unknown;
  /** When it happened, as the API writes a time. */
  occurredAt?: string;
}

/**
 * Parse the entries that concern a start, dropping everything else — other
 * kinds, and a step payload the schema refuses — rather than guessing at them.
 */
export function toStartEntry(entry: RawSessionLogEntry): SessionStartEntry | null {
  switch (entry.kind) {
    case SESSION_STEP_EVENT_KIND: {
      const parsed = sessionStepPayloadSchema.safeParse(entry.payload);
      if (!parsed.success) return null;
      return {
        seq: entry.seq,
        kind: 'step',
        step: parsed.data.step,
        status: parsed.data.status,
        durationMs: parsed.data.durationMs ?? null,
        download: parsed.data.download ?? false,
      };
    }
    case SESSION_FIRST_PROMPT_EVENT_KIND: {
      const parsed = sessionFirstPromptPayloadSchema.safeParse(entry.payload);
      if (!parsed.success) return null;
      const { text, images } = parsed.data;
      return { seq: entry.seq, kind: 'task', task: { text, files: images?.length ?? 0 } };
    }
    case SESSION_STARTED_EVENT_KIND:
      return { seq: entry.seq, kind: 'started' };
    case SESSION_RESTARTED_EVENT_KIND:
      return { seq: entry.seq, kind: 'restarted' };
    case SESSION_RETRY_REQUESTED_EVENT_KIND:
      return {
        seq: entry.seq,
        kind: 'retried',
        at: entry.occurredAt ? new Date(entry.occurredAt) : null,
      };
    case SESSION_FAILED_EVENT_KIND: {
      const parsed = sessionFailedPayloadSchema.safeParse(entry.payload);
      const payload = parsed.success ? parsed.data : {};
      return {
        seq: entry.seq,
        kind: 'failed',
        detail: payload.detail?.trim() || null,
        code: payload.code ?? null,
      };
    }
    default:
      return null;
  }
}

/**
 * The entry after which the log says nothing more about the start: the agent
 * step landing, or a restart, which reports no steps. A failure is not one: a retry may follow it, and a failed
 * session's log is short, so it is read to its end.
 */
export function settlesStart(entry: SessionStartEntry): boolean {
  if (entry.kind === 'restarted') return true;
  return entry.kind === 'step' && entry.step === 'agent' && entry.status === 'done';
}

export type SessionStartStepState = 'pending' | 'running' | 'done' | 'failed';

/** How long after its create a session still reads as one just started. */
const JUST_STARTED_MS = 2 * 60_000;

/**
 * Whether a session was made a moment ago, so its start may be under way, or
 * just over with the agent still to say its first words.
 */
export function startedRecently(session: { createdAt: Date }, now: number): boolean {
  return now - session.createdAt.getTime() < JUST_STARTED_MS;
}

export interface SessionStartStep {
  id: SessionStartStepId;
  state: SessionStartStepState;
  /** How long the step took, as the host measured it; null until it landed. */
  durationMs: number | null;
  /** The step downloads the repository to a host that never held it. */
  download: boolean;
}

export interface SessionStartProgress {
  /** What the session was started on, for the chat to draw before the agent writes it down; null for none. */
  task: SessionFirstTask | null;
  /** When this attempt was asked for, once one was tried again; null for the first, asked for with the session. */
  retriedAt: Date | null;
  steps: SessionStartStep[];
  /**
   * The host is downloading the repository for the first time, which makes
   * this start seconds to tens of seconds longer than any later one.
   */
  downloading: boolean;
  /** The host's reason, once the log carries it; null while it has not arrived. */
  failure: { detail: string | null; code: string | null } | null;
  /**
   * The log says how the start ended: the agent is running, or the host said
   * why it is not. Nothing more will arrive for it.
   */
  settled: boolean;
}

/**
 * Fold the start log into the four steps.
 *
 * `failed` is the session row's lifecycle. The row and the log are two reads,
 * and the row can say `failed` a read before the page carrying the reason
 * does; the step in hand is marked failed either way, and the reason follows
 * when the log has it.
 */
export function deriveSessionStartProgress(
  entries: readonly SessionStartEntry[],
  { failed }: { failed: boolean },
): SessionStartProgress {
  const steps = new Map<SessionStartStepId, SessionStartStep>(
    SESSION_START_STEPS.map((id) => [
      id,
      { id, state: 'pending', durationMs: null, download: false },
    ]),
  );
  let started = false;
  let restarted = false;
  let reported = false;
  let failure: SessionStartProgress['failure'] = null;

  // The attempt on screen is what follows the last retry: what came before it
  // is an attempt that failed.
  const log = [...entries].sort((a, b) => a.seq - b.seq);
  let from = 0;
  // Logged once, with the request, so it is every attempt's.
  const task = log.find((entry) => entry.kind === 'task')?.task ?? null;
  let retriedAt: Date | null = null;
  log.forEach((entry, index) => {
    if (entry.kind !== 'retried') return;
    from = index + 1;
    retriedAt = entry.at;
  });

  for (const entry of log.slice(from)) {
    if (entry.kind === 'step') {
      reported = true;
      const step = steps.get(entry.step) as SessionStartStep;
      step.state = entry.status;
      step.durationMs = entry.status === 'done' ? entry.durationMs : null;
      step.download ||= entry.download;
    } else if (entry.kind === 'started') {
      started = true;
    } else if (entry.kind === 'restarted') {
      restarted = true;
    } else if (entry.kind === 'failed') {
      failure = { detail: entry.detail, code: entry.code };
    }
  }

  const ordered = SESSION_START_STEPS.map((id) => steps.get(id) as SessionStartStep);
  // A runner older than the steps reports none and logs `session.started`
  // once everything is up: for it, that is the end.
  const agentRunning = restarted || steps.get('agent')?.state === 'done' || (started && !reported);
  if (agentRunning) {
    for (const step of ordered) if (step.state !== 'done') step.state = 'done';
    return { task, retriedAt, steps: ordered, downloading: false, failure: null, settled: true };
  }
  if (failed || failure) {
    // The step in hand is the one the host last said it started; before it
    // said anything, the first step, which is where the start stopped.
    const inHand =
      [...ordered].reverse().find((step) => step.state === 'running') ??
      ordered.find((step) => step.state !== 'done');
    if (inHand) inHand.state = 'failed';
  }
  const downloading = failure === null && !failed && ordered.some((step) => step.download);
  return { task, retriedAt, steps: ordered, downloading, failure, settled: failure !== null };
}
