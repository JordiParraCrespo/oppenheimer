import { z } from 'zod';
import { DETAIL_MAX_CHARS } from './free-text.js';

/**
 * What a runner logs while it starts a session, and what the console reads back
 * off the session's log to draw the provisioning steps.
 *
 * These are **event payloads**, not link messages: they ride `events.append` as
 * a `kind` and a JSON-string `payload`, and the control plane keeps the
 * steps without folding them. `prompt.first` is written by the control plane
 * with the request, or by a runner off the transcript. They live here, beside the messages, so the runner and the
 * console agree on one vocabulary: the Go twin is generated from this file
 * (`scripts/emit-session-step.cjs`), and a payload either side cannot parse is a
 * build failure rather than a step that stays pending forever.
 */

export const SESSION_STEP_EVENT_KIND = 'session.step';

/** The kind a failed start is logged as; its payload is {@link sessionFailedPayloadSchema}. */
export const SESSION_FAILED_EVENT_KIND = 'session.failed';

/**
 * The kind the control plane logs when a failed start is tried again: the
 * start log after it is the new attempt's.
 */
export const SESSION_RETRY_REQUESTED_EVENT_KIND = 'session.retry_requested';

/** The kind the host logs when it brings a stopped session's terminal back; it reports no steps. */
export const SESSION_RESTARTED_EVENT_KIND = 'session.restarted';

/** The kind that says every step landed and window 0 is up. */
export const SESSION_STARTED_EVENT_KIND = 'session.started';

/** The kind the first task is logged as; its payload is {@link sessionFirstPromptPayloadSchema}. */
export const SESSION_FIRST_PROMPT_EVENT_KIND = 'prompt.first';

/**
 * The steps, in the order the host runs them. `host` is the create frame reaching
 * the runner and being accepted; the other three are the stages of create.
 */
export const SESSION_START_STEPS = ['host', 'clone', 'worktree', 'agent'] as const;

export const sessionStartStepSchema = z.enum(SESSION_START_STEPS);

export type SessionStartStepId = z.infer<typeof sessionStartStepSchema>;

/** A failure is not a status: it is `session.failed`, and the step in hand is the one that failed. */
export const SESSION_STEP_STATUSES = ['running', 'done'] as const;

export const sessionStepStatusSchema = z.enum(SESSION_STEP_STATUSES);

export type SessionStepStatus = z.infer<typeof sessionStepStatusSchema>;

export const sessionStepPayloadSchema = z.object({
  step: sessionStartStepSchema,
  status: sessionStepStatusSchema,
  /** On `done`: how long the step took, measured on the host. */
  durationMs: z.number().int().nonnegative().optional(),
  /**
   * On the clone step's `running`: the repository is not on this host yet, so
   * the step is its first download rather than a fetch, and takes seconds to
   * tens of seconds on a large repository where a fetch takes one.
   */
  download: z.boolean().optional(),
});

export type SessionStepPayload = z.infer<typeof sessionStepPayloadSchema>;

/** What the runner says when a start fails. Both fields are optional: a reason may have neither. */
export const sessionFailedPayloadSchema = z.object({
  /** The host's own words, truncated to 500 characters. */
  detail: z.string().max(DETAIL_MAX_CHARS).optional(),
  /** The problem code, when the failure had one (`SESS_004`, `TMUX_001`, …). */
  code: z.string().max(64).optional(),
});

/** What of the first task a console draws while the session starts: its words, and how many files. */
export const sessionFirstPromptPayloadSchema = z.object({
  text: z.string(),
  images: z.array(z.unknown()).optional(),
});

export type SessionFirstPromptPayload = z.infer<typeof sessionFirstPromptPayloadSchema>;

export type SessionFailedPayload = z.infer<typeof sessionFailedPayloadSchema>;
