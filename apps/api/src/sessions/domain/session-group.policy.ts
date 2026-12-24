import type { SessionGroup } from '@oppenheimer/shared';
import { Time } from '@oppenheimer/shared/time';
import type { SessionFold } from './session-state.policy';

/**
 * The **derived group**: what the sidebar dot shows.
 *
 * A pure function of the **fold**, i.e. of the row: every input is a column the log
 * projects, so a listing renders a dot without walking a log and no caller can hand
 * it an observation the log never recorded. Two rules are load-bearing:
 *
 *  1. **Debounce is measured from a recorded transition, never a live probe.**
 *     `observedSince` is null until the log records a *second* report of the same
 *     state, and null means zero seconds, so a caller with no history cannot
 *     fabricate "blocked for five minutes" into `waiting-on-you`.
 *  2. **Precedence is not display order.** "A confirmed block beats an
 *     approved pull request" is a correctness rule and is {@link sessionGroup};
 *     display order is a UI rule, not decided here (no client orders by group yet).
 *
 * **Two arms have no writer yet, and are not faked.** `waiting-on-you`'s fourth
 * source is a pane gone with no report, but `SessionReconciliationResolver` records a
 * lost session as `stopped` and nothing flags it. `landing` needs a branch pushed,
 * open and approved, and today's GitHub pull-request events feed automations, not
 * sessions. An input nothing can set would be this function pretending.
 */

/** A launch that has sat in a non-ready state this long is not starting, it is stuck. */
const LAUNCH_SECONDS = 60;

/** The group, by precedence. `now` is a parameter so the function stays pure. */
export function sessionGroup(fold: SessionFold, now: Date = new Date()): SessionGroup {
  if (fold.state === 'resolved') return 'resolved';
  // A failure is the first of `waiting-on-you`'s sources and outranks everything
  // else: nothing about the session matters until somebody looks.
  if (fold.state === 'failed') return 'waiting-on-you';

  // The second: an agent asking for something, once a second report has
  // confirmed it. The runner sends that report seconds after the first, and it
  // is the moment the person is told, so no further wait is added on top.
  if (fold.lastObservedState === 'blocked' && fold.observedSince !== null) {
    return 'waiting-on-you';
  }

  // The third: a launch that never became ready. Only while nothing has been
  // stopped on purpose — a session somebody stopped mid-launch is idle, not stuck.
  if (
    fold.state === 'starting' &&
    fold.stoppedAt === null &&
    secondsSince(fold.lastEventAt, now) >= LAUNCH_SECONDS &&
    !isReady(fold)
  ) {
    return 'waiting-on-you';
  }

  if (fold.lastObservedState === 'working') return 'working';

  // Not a state at all: a hash comparison. "Finished and you have not looked"
  // needs no read-receipt table.
  if (fold.reportHash && fold.reportHash !== fold.ackedReportHash) return 'ready-for-review';

  return 'idle';
}

/** `done` and `idle` both mean "ready for a prompt"; `unknown` counts as not ready. */
function isReady(fold: SessionFold): boolean {
  return fold.lastObservedState === 'idle' || fold.lastObservedState === 'done';
}

function secondsSince(at: Date | null, now: Date): number {
  if (at === null) return 0;
  return Math.max(0, Time.fromDate(now).since(Time.fromDate(at)).toSeconds());
}
