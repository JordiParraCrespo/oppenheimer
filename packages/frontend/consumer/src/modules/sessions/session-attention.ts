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

const HOUR_MS = 3_600_000;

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
 * state changes as well as on a timer. Totals only grow, which is what lets
 * the API keep the greatest of what it is sent.
 */
export class AttentionClock {
  private readonly hours = new Map<number, Tally>();
  private last: number;
  private state: AttentionState;
  private sentVersion = 0;
  private version = 0;

  constructor(now: number, state: AttentionState) {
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
    if (!visible || to === from) return;
    this.add(from, to, 'open');
    if (focused) {
      const until = Math.min(to, lastInputAt + idleMs);
      if (until > from) this.add(from, until, 'attended');
    }
  }

  /** Whether a total grew since the last {@link markSent}. */
  get moved(): boolean {
    return this.version !== this.sentVersion;
  }

  /** The totals so far, in whole seconds, one bucket per hour that holds any. */
  buckets(): AttentionBucket[] {
    return [...this.hours.entries()]
      .sort(([a], [b]) => a - b)
      .map(([hour, tally]) => {
        const openSeconds = Math.min(3600, Math.floor(tally.open / 1000));
        return {
          hourStart: new Date(hour).toISOString(),
          openSeconds,
          attendedSeconds: Math.min(openSeconds, Math.floor(tally.attended / 1000)),
        };
      })
      .filter((bucket) => bucket.openSeconds > 0);
  }

  /** What {@link buckets} answered is now with the API. */
  markSent(): void {
    this.sentVersion = this.version;
  }

  private add(from: number, to: number, kind: keyof Tally): void {
    let at = from;
    while (at < to) {
      const hour = Math.floor(at / HOUR_MS) * HOUR_MS;
      const end = Math.min(to, hour + HOUR_MS);
      const tally = this.hours.get(hour) ?? { open: 0, attended: 0 };
      tally[kind] += end - at;
      this.hours.set(hour, tally);
      at = end;
    }
    this.version += 1;
  }
}
