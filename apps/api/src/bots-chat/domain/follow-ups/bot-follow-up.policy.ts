import { createHash } from 'node:crypto';
import {
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_STATUSES,
  type BotFollowUpNotify,
  type BotFollowUpOutcome,
  type BotFollowUpStatus,
  type OrganizationId,
} from '@oppenheimer/shared';
import { oneOf } from '@oppenheimer/shared/json';
import { Duration, Time } from '@oppenheimer/shared/time';
import {
  BOT_CHECK_BACK_HORIZON_MS,
  CHECK_BACK_KEY_PREFIX,
  checkBackDelayMinutes,
} from './bot-check-back.policy';

/**
 * A follow-up a bot promised with `check_back`, as rules: what a promise is keyed
 * on, when each check is due, what a due check does, and which outcomes the
 * person hears. Pure.
 *
 * A follow-up is a row, so its checks no longer depend on the bot calling
 * `check_back` again: each due check stages the next before its turn runs,
 * and the look reports what it found (`report_check`). One row per condition
 * a bot follows at once: a second promise of the same condition reuses the
 * first, a different condition on the same target is a row of its own.
 */

/**
 * How long after the check at the deadline the follow-up expires, unless
 * that check verified the condition: room for its turn to run and report.
 */
export const BOT_FOLLOW_UP_EXPIRY_GRACE_MS = Duration.minutes(10).toMilliseconds();

/**
 * A check due this close to the deadline, or later, is the last one: the
 * next thing due is the expiry.
 */
const DEADLINE_SLACK = Duration.minutes(1);

/** The `bot-check-backs` job of a follow-up; its payload is a `FollowUpJob`, the time as ISO 8601. */
export const FOLLOW_UP_JOB = 'check-follow-up';

/** What a follow-up's job does when it is due: look, or expire it. */
export type FollowUpJobKind = 'look' | 'expire';

/** One job of a follow-up: which look it is (the count of looks before it), and what it does. */
export interface FollowUpJob {
  followUpId: string;
  organizationId: OrganizationId;
  /** The looks claimed before this one: a job is due only while the row holds this count. */
  step: number;
  kind: FollowUpJobKind;
  at: Date;
}

/** The key two promises of one condition share: the target and the condition, folded. */
export function followUpConditionKey(target: string, condition: string | null): string {
  const fold = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  return createHash('sha256')
    .update(`${fold(target)}\u0000${fold(condition ?? '')}`)
    .digest('hex');
}

/**
 * When a follow-up made now ends at the latest: the deadline the bot gave,
 * or the horizon; a deadline past the horizon or before now is refused.
 */
export function followUpDeadline(
  deadline: Date | null,
  now: Date,
):
  | { kind: 'ok'; deadlineAt: Date }
  | { kind: 'past'; deadlineAt: Date }
  | {
      kind: 'beyond_horizon';
      horizonAt: Date;
    } {
  const horizonAt = Time.fromDate(now)
    .add(Duration.milliseconds(BOT_CHECK_BACK_HORIZON_MS))
    .toDate();
  if (!deadline) return { kind: 'ok', deadlineAt: horizonAt };
  if (deadline.getTime() <= now.getTime()) return { kind: 'past', deadlineAt: deadline };
  if (deadline.getTime() > horizonAt.getTime()) return { kind: 'beyond_horizon', horizonAt };
  return { kind: 'ok', deadlineAt: deadline };
}

/**
 * The job due after look `step` (from 0) ran at `now`: the next look on the
 * backoff, or at a time the bot gave, held to the deadline; once a look ran
 * at the deadline, the expiry a grace later.
 */
export function nextFollowUpJob(
  followUp: { id: string; organizationId: OrganizationId; deadlineAt: Date },
  step: number,
  now: Date,
  minutes: number | null = null,
): FollowUpJob {
  const base = { followUpId: followUp.id, organizationId: followUp.organizationId, step: step + 1 };
  const current = Time.fromDate(now);
  const deadline = Time.fromDate(followUp.deadlineAt);
  if (deadline.since(current).compareTo(DEADLINE_SLACK) <= 0) {
    const ended = current.isAfter(deadline) ? current : deadline;
    return {
      ...base,
      kind: 'expire',
      at: ended.add(Duration.milliseconds(BOT_FOLLOW_UP_EXPIRY_GRACE_MS)).toDate(),
    };
  }
  const gap = Duration.minutes(minutes ?? checkBackDelayMinutes(step + 1));
  return { ...base, kind: 'look', at: notAfter(current.add(gap), deadline) };
}

/** The first job of a follow-up made now: its first look, at the time given or the backoff's first. */
export function firstFollowUpJob(
  followUp: { id: string; organizationId: OrganizationId; deadlineAt: Date },
  now: Date,
  minutes: number | null,
): FollowUpJob {
  const gap = Duration.minutes(minutes ?? checkBackDelayMinutes(0));
  return {
    followUpId: followUp.id,
    organizationId: followUp.organizationId,
    step: 0,
    kind: 'look',
    at: notAfter(Time.fromDate(now).add(gap), Time.fromDate(followUp.deadlineAt)),
  };
}

function notAfter(at: Time, limit: Time): Date {
  return (at.isAfter(limit) ? limit : at).toDate();
}

/**
 * What a due job does, read against the row as it is: `look` claims the
 * look and queues its turn; `requeue` queues the turn of a look this job
 * already claimed on an earlier delivery (its turn keyed, so it is one);
 * `expire` ends it; `requeue_expiry` queues the telling of an expiry this job
 * made on an earlier delivery (keyed too); `skip` does nothing, for a follow-up that ended or a job
 * another delivery already moved past.
 */
export function followUpJobAction(
  followUp: { status: string; looks: number },
  job: Pick<FollowUpJob, 'step' | 'kind'>,
): 'look' | 'requeue' | 'expire' | 'requeue_expiry' | 'skip' {
  if (job.kind === 'expire' && followUp.looks === job.step) {
    if (followUp.status === 'active') return 'expire';
    // This job expired it on an earlier delivery, whose telling may not have queued.
    if (followUp.status === 'expired') return 'requeue_expiry';
    return 'skip';
  }
  if (followUp.status !== 'active' || job.kind === 'expire') return 'skip';
  if (followUp.looks === job.step) return 'look';
  if (followUp.looks === job.step + 1) return 'requeue';
  return 'skip';
}

/**
 * Whether the person hears what a check found: a success always, a change
 * only when the follow-up tells changes, nothing unchanged and nothing that
 * could not be verified.
 */
export function followUpOutcomeIsHeard(
  outcome: BotFollowUpOutcome,
  notify: BotFollowUpNotify,
): boolean {
  if (outcome === 'done') return true;
  if (outcome === 'changed') return notify === 'changes';
  return false;
}

/** Whether the person hears that a follow-up expired: unless it tells only a success. */
export function followUpExpiryIsHeard(notify: BotFollowUpNotify): boolean {
  return notify !== 'success';
}

/** Where every turn of one follow-up's checks is keyed: `check_back:<id>:`. */
export function followUpKeyPrefix(followUpId: string): string {
  return `${CHECK_BACK_KEY_PREFIX}${followUpId}:`;
}

/** What a stored follow-up tells the person of; one this build does not know tells of changes. */
export function followUpNotifyOf(stored: string): BotFollowUpNotify {
  return oneOf(BOT_FOLLOW_UP_NOTIFY, stored) ?? 'changes';
}

/** The status of a stored follow-up; one this build does not know is over, never still checked. */
export function followUpStatusOf(stored: string): BotFollowUpStatus {
  return oneOf(BOT_FOLLOW_UP_STATUSES, stored) ?? 'cancelled';
}
