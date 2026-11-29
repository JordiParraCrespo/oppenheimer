import {
  type AutomationSkipReason,
  type ExternalEventDefinition,
  matchesTriggerFilter,
  slackTriggerTakes,
} from '@oppenheimer/shared/automations';
import { githubEventByInsider } from '../../github/domain/github-event-actor.policy';
import type { AutomationTarget, AutomationTriggerProps } from './automation.types';
import type { AutomationLimits } from './automation-limits.policy';

/**
 * The guards: small pure rules, each answering allow, skip with a
 * reason, or defer. Two moments ask them — cheap ones when a trigger fires,
 * the ones that read the world at dispatch — and a new guard is a function here
 * plus one line where its moment runs the chain.
 */
export type GuardVerdict =
  | { kind: 'allow' }
  | { kind: 'skip'; reason: AutomationSkipReason }
  | { kind: 'defer'; delayMs: number }
  /** A pending run past its TTL: it will not start now, and never silently late. */
  | { kind: 'expire' };

export const ALLOW: GuardVerdict = { kind: 'allow' };

/** Run the chain in order; the first verdict that is not `allow` decides. */
export function firstRefusal(...verdicts: (() => GuardVerdict)[]): GuardVerdict {
  for (const verdict of verdicts) {
    const outcome = verdict();
    if (outcome.kind !== 'allow') return outcome;
  }
  return ALLOW;
}

// -- At firing ---------------------------------------------------------------

/**
 * Whether a trigger watching an event's subject takes the event: an event
 * trigger whose filter matches its attributes, and for a Slack trigger, a
 * thread reply only when it asks for replies.
 */
export function triggerTakes(
  definition: Pick<ExternalEventDefinition, 'filterField' | 'anyRequires'>,
  trigger: AutomationTriggerProps,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  if (trigger.source === 'schedule' || trigger.source === 'webhook') return false;
  if (!matchesTriggerFilter(definition, trigger.config.filter, attributes)) return false;
  return trigger.source !== 'slack' || slackTriggerTakes(trigger.config, attributes);
}

/**
 * Whether a routine watches a Slack channel its app (`accountId`) no longer
 * reads: any channel of that app when `channel` is null (the app refused or
 * gone), else that one channel.
 */
export function watchesLostSlackAccess(
  triggers: readonly AutomationTriggerProps[],
  accountId: string,
  channel: string | null,
): boolean {
  return triggers.some(
    (trigger) =>
      trigger.source === 'slack' &&
      trigger.config.accountId === accountId &&
      (channel === null || trigger.config.channels.includes(channel)),
  );
}

/**
 * Whether an external event is offered to any trigger at all. A GitHub event
 * a stranger caused on a public repository (an issue, a comment, a fork's pull
 * request) starts no run: its words would reach an agent on the owner's host
 * (`githubEventByInsider` is the table). It is a gate before matching rather
 * than a recorded skip, because anyone can cause such events at any rate, and
 * a row each would fill the run history with what strangers did. Other
 * sources are their own: mail is the owner's inbox, a webhook its secret URL.
 */
export function eventMayFire(
  source: string,
  eventType: string,
  attributes: Readonly<Record<string, unknown>>,
): boolean {
  return source !== 'github' || githubEventByInsider(eventType, attributes);
}

/** Paused ignores triggers. Run now is a person asking, and passes. */
export function pausedGuard(paused: boolean, manual: boolean): GuardVerdict {
  return paused && !manual ? { kind: 'skip', reason: 'paused' } : ALLOW;
}

/** An event our own App caused — a run's push, its comment — never starts another run. */
export function loopGuard(actorIsOwnApp: boolean): GuardVerdict {
  return actorIsOwnApp ? { kind: 'skip', reason: 'own_event' } : ALLOW;
}

/**
 * A routine woken by an event on the branch of a session its own bot started
 * would review its own work, and could start the next session that wakes it.
 * The session acts as the owner on GitHub, so `loopGuard` cannot tell; the
 * branch can. `branchBots` are the bots whose sessions are on the event's
 * branch. Other bots' routines and session automations still fire.
 */
export function ownSessionGuard(
  target: AutomationTarget,
  branchBots: ReadonlySet<string>,
): GuardVerdict {
  return target.kind === 'bot' && branchBots.has(target.botId)
    ? { kind: 'skip', reason: 'own_session_event' }
    : ALLOW;
}

/** The hourly caps, per automation and per workspace, counted from stored runs. */
export function rateGuard(
  limits: Pick<AutomationLimits, 'maxRunsPerAutomationHour' | 'maxRunsPerWorkspaceHour'>,
  recent: { automation: number; workspace: number },
  manual: boolean,
): GuardVerdict {
  // Run now is one person pressing a button; the caps are for machines.
  if (manual) return ALLOW;
  if (recent.automation >= limits.maxRunsPerAutomationHour) {
    return { kind: 'skip', reason: 'automation_rate_limited' };
  }
  if (recent.workspace >= limits.maxRunsPerWorkspaceHour) {
    return { kind: 'skip', reason: 'workspace_rate_limited' };
  }
  return ALLOW;
}

/**
 * A schedule slot the scheduler reached late — the API was down — fires once
 * within the grace and is recorded as missed past it, never as a burst.
 */
export function missedSlotGuard(
  scheduledFor: Date,
  now: Date,
  limits: Pick<AutomationLimits, 'missedGraceSeconds'>,
): GuardVerdict {
  return now.getTime() - scheduledFor.getTime() > limits.missedGraceSeconds * 1000
    ? { kind: 'skip', reason: 'missed' }
    : ALLOW;
}

// -- At dispatch -------------------------------------------------------------

/** How long a deferred run waits before the dispatcher looks again. */
export const DEFER_DELAY_MS = 60_000;

/** A run that waited past its TTL — a host offline all night — expires rather than starting hours late. */
export function staleGuard(
  createdAt: Date,
  now: Date,
  limits: Pick<AutomationLimits, 'staleTtlSeconds'>,
): GuardVerdict {
  return now.getTime() - createdAt.getTime() > limits.staleTtlSeconds * 1000
    ? { kind: 'expire' }
    : ALLOW;
}

export function overlapGuard(
  otherLiveRuns: number,
  limits: Pick<AutomationLimits, 'overlap'>,
): GuardVerdict {
  if (otherLiveRuns === 0) return ALLOW;
  return limits.overlap === 'queue'
    ? { kind: 'defer', delayMs: DEFER_DELAY_MS }
    : { kind: 'skip', reason: 'overlapping' };
}

export function capacityGuard(
  liveOnHost: number,
  limits: Pick<AutomationLimits, 'liveRunsPerHost'>,
): GuardVerdict {
  return liveOnHost >= limits.liveRunsPerHost ? { kind: 'defer', delayMs: DEFER_DELAY_MS } : ALLOW;
}

/**
 * A host that last reported less free disk than the floor waits: a worktree
 * and an agent's build need room, and a run accepted onto a full disk fails
 * after the fact. A host that never reported is not held back on a guess.
 */
export function diskGuard(
  freeBytes: number | null,
  limits: Pick<AutomationLimits, 'diskFloorBytes'>,
): GuardVerdict {
  return freeBytes !== null && freeBytes < limits.diskFloorBytes
    ? { kind: 'defer', delayMs: DEFER_DELAY_MS }
    : ALLOW;
}
