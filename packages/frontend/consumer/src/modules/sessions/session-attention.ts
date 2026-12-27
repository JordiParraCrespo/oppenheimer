import { ATTENTION_SPAN_MAX_HOURS } from '@oppenheimer/shared/schemas/session';
import { Duration } from '@oppenheimer/shared/time';

/** One hour of a pane's time, as the API takes it. */
export interface AttentionBucket {
  hourStart: string;
  openSeconds: number;
  attendedSeconds: number;
}

/** What the pane's page is doing at a moment. */
export interface AttentionState {
  /** The tab is in front (`document.visibilityState === 'visible'`). */
  visible: boolean;
  /** The window has focus (`document.hasFocus()`). */
  focused: boolean;
  /** When the person last pressed a key, clicked, scrolled, moved or touched, in ms. */
  lastInputAt: number;
  /** How long after that input their time still counts as attended, in ms. */
  idleMs: number;
}

const HOUR_MS = Duration.hours(1).toMilliseconds();

interface Tally {
  open: number;
  attended: number;
}

/**
 * The time of one drawing of a session's pane, per hour: open while the tab
 * is visible, attended while it is also focused and the last input was at most
 * the idle threshold ago. Attended time stops at the last input plus the
 * threshold, not at the tick that notices, so a person who walked away is not
 * credited for the interval it took to find out.
 *
 * Each {@link tick} counts the interval since the one before under the state
 * it was in at the start of that interval, so the caller ticks whenever the
 * state changes as well as on a timer. An interval longer than `maxGapMs`
 * counts nothing: the timer did not run, so the machine was asleep or the
 * page frozen, and nobody was looking. Totals only grow, which is what lets
 * the API keep the greatest of what it is sent.
 *
 * Only the hours that grew since they were last sent are sent again, at most
 * as many as one request takes; the rest wait for the next send.
 */
export class AttentionClock {
  private readonly hours = new Map<number, Tally>();
  private last: number;
  private state: AttentionState;
  /** Hours that grew since they were last handed to {@link markSent}. */
  private readonly pending = new Set<number>();

  constructor(
    now: number,
    state: AttentionState,
    private readonly maxGapMs: number,
  ) {
    this.last = now;
    this.state = state;
  }

  /** Counts up to `now` under the state held since the last tick, then holds `next`. */
  tick(now: number, next: AttentionState): void {
    const from = this.last;
    const to = Math.max(from, now);
    this.last = to;
    const { visible, focused, lastInputAt, idleMs } = this.state;
    this.state = next;
    if (!visible || to === from || to - from > this.maxGapMs) return;
    this.add(from, to, 'open');
    if (focused) {
      const until = Math.min(to, lastInputAt + idleMs);
      if (until > from) this.add(from, until, 'attended');
    }
  }

  /** Whether an hour grew since it was last sent. */
  get moved(): boolean {
    return this.pending.size > 0;
  }

  /**
   * The totals of the hours that grew since they were last sent, oldest
   * first, in whole seconds, at most {@link ATTENTION_SPAN_MAX_HOURS} of them.
   */
  buckets(): AttentionBucket[] {
    const buckets: AttentionBucket[] = [];
    for (const hour of [...this.pending].sort((a, b) => a - b)) {
      if (buckets.length === ATTENTION_SPAN_MAX_HOURS) break;
      const tally = this.hours.get(hour) ?? { open: 0, attended: 0 };
      const openSeconds = Math.min(3600, Math.floor(tally.open / 1000));
      // Under a second is nothing to send; the hour comes back if it grows.
      if (openSeconds === 0) {
        this.pending.delete(hour);
        continue;
      }
      buckets.push({
        hourStart: new Date(hour).toISOString(),
        openSeconds,
        attendedSeconds: Math.min(openSeconds, Math.floor(tally.attended / 1000)),
      });
    }
    return buckets;
  }

  /** These buckets are on their way: their hours are not sent again unless they grow. */
  markSent(buckets: readonly AttentionBucket[]): void {
    for (const bucket of buckets) this.pending.delete(Date.parse(bucket.hourStart));
  }

  /** These buckets did not arrive: their hours go out with the next send. */
  markUnsent(buckets: readonly AttentionBucket[]): void {
    for (const bucket of buckets) this.pending.add(Date.parse(bucket.hourStart));
  }

  private add(from: number, to: number, kind: keyof Tally): void {
    let at = from;
    while (at < to) {
      const hour = Math.floor(at / HOUR_MS) * HOUR_MS;
      const end = Math.min(to, hour + HOUR_MS);
      const tally = this.hours.get(hour) ?? { open: 0, attended: 0 };
      tally[kind] += end - at;
      this.hours.set(hour, tally);
      this.pending.add(hour);
      at = end;
    }
  }
}
