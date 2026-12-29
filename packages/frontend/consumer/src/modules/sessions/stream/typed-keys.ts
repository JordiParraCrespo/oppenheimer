import { withoutTerminalReports } from '@oppenheimer/shared/protocol';
import { CONSUMER_CONFIG } from '../../../config';

type Bytes = Uint8Array<ArrayBuffer>;

/** The longest pause kept between two keys sent again; the chat's own Enter waits less. */
const KEY_GAP_MS = 150;

/** Keys closer together than this are one piece of typing. */
const PAUSE_MS = 1_000;

/** The largest frame sent; the relay closes a socket over 64 KB. */
const FRAME_BYTES = 32 * 1024;

/** A longer paste is not typed: the host closes a terminal whose keys queue up. */
const PASTE_BYTES = 1024 * 1024;

export interface Typed {
  bytes: Bytes;
  at: number;
  /** The terminal's own words (the mouse, the focus): counted, never sent again. */
  report?: boolean;
  /** Stands, empty, where a paste too long to type was left out. */
  refused?: boolean;
}

/** The host's `input.received`: how much of this terminal's typing it has. */
export interface InputReceived {
  bytes: number;
  resumed?: boolean;
}

/**
 * What a terminal typed and the host may not have: the keys typed while no
 * attachment is open, and those sent on a connection that then dropped, which
 * says nothing about how many arrived. The host does (`input.received`), so
 * each new attachment starts with exactly the rest, never a key twice.
 *
 * All of the rest or none of it: the end of a command without its middle is
 * another command, and one kept too long answers a screen nobody saw. So once
 * any of it is too old, too long, left out or unaccounted for, everything typed until
 * the terminal is back goes with it, and so does what goes on from it without a
 * pause, by when its reader has seen that nothing came. A host that does not count, or no longer
 * knows this terminal, accounts for nothing that was sent.
 */
export class TypedKeys {
  /** The name the host counts under, the same while its count can be trusted. */
  private name = crypto.randomUUID();
  /** Sent, oldest first; `sent` is where the last one ends in the host's count. */
  private log: Typed[] = [];
  private logBytes = 0;
  private sent = 0;
  /** Whether anything was sent since the host last said what it has. */
  private uncounted = false;
  /** Typed with no attachment to send it on. */
  private waiting: Typed[] = [];
  private waitingBytes = 0;
  /** Some of the typing was let go, and the rest goes with it. */
  private broken = false;
  /** `resume` found all of it good to send, so it is let go no more: half of it is typed. */
  private resuming = false;
  /** When the last key `take` handed out was typed. */
  private typedAt: number | null = null;

  /** When typing was last let go: as its last key came or, if later, as that was known. */
  private lostAt = Number.NEGATIVE_INFINITY;
  /** When a key last went out, and whether that was shortly before the attachment was lost. */
  private sentAt = Number.NEGATIVE_INFINITY;
  private sentLately = false;

  constructor(private readonly now: () => number = Date.now) {}

  get stream(): string {
    return this.name;
  }

  /** Whether a path that died may have taken something with it. */
  get unsure(): boolean {
    return this.uncounted;
  }

  /**
   * `data` as the frames it is typed in: a paste too long to type is one empty,
   * refused frame, and what goes on from typing that was let go is none.
   */
  typed(data: string, bytes: Bytes): Typed[] {
    const at = this.now();
    const report = withoutTerminalReports(data) === '';
    if (!report && at - this.lostAt < PAUSE_MS) {
      // Ctrl+C ends the line whose end was let go, so new typing starts there.
      const cleared = data === '\x03';
      this.lostAt = cleared ? Number.NEGATIVE_INFINITY : at;
      if (!cleared) return [];
    }
    if (bytes.byteLength > PASTE_BYTES) return [{ bytes: new Uint8Array(), at, refused: true }];
    const frames: Typed[] = [];
    for (let from = 0; from < bytes.byteLength; from += FRAME_BYTES) {
      frames.push({ bytes: bytes.slice(from, from + FRAME_BYTES), at, report });
    }
    return frames;
  }

  /** These went out on the open attachment. */
  record(typed: Typed[]): void {
    for (const one of typed) {
      this.log.push(one);
      this.logBytes += one.bytes.byteLength;
      this.sent += one.bytes.byteLength;
      this.uncounted = true;
      if (!one.report) this.sentAt = this.now();
    }
    const { heldTypingBytes, heldTypingMs } = CONSUMER_CONFIG.stream;
    let old = 0;
    for (const { bytes, at } of this.log) {
      if (this.logBytes <= heldTypingBytes && this.now() - at <= heldTypingMs) break;
      this.logBytes -= bytes.byteLength;
      old += 1;
    }
    if (old > 0) this.log.splice(0, old);
  }

  /**
   * The attachment is gone. A pause it cut short told its reader nothing, so
   * what is typed until the next one still goes on from what was let go.
   */
  away(): void {
    if (this.now() - this.lostAt < PAUSE_MS) this.broken = true;
    if (this.now() - this.sentAt <= CONSUMER_CONFIG.stream.heldTypingMs) this.sentLately = true;
  }

  /** These were typed with nowhere to send them yet. */
  hold(typed: Typed[]): void {
    for (const one of typed) {
      if (one.report) continue;
      if (this.broken) {
        this.lostAt = one.at;
        continue;
      }
      this.waiting.push(one);
      this.waitingBytes += one.bytes.byteLength;
      // Left out while the rest is being typed again: nothing goes after it.
      if (this.resuming && one.refused) {
        this.broken = true;
        this.lostAt = one.at;
      }
    }
    if (!this.resuming && !(this.fits() && this.sendable(this.waiting))) {
      this.lostAt = this.waiting.at(-1)?.at ?? this.lostAt;
      this.letGo();
      this.broken = true;
    }
  }

  /**
   * An attachment is open: works out what is still to be typed, which `take`
   * hands out. `received` is what the host has, or null from one that never
   * says.
   */
  resume(received: InputReceived | null): void {
    const lost = this.lost(received);
    const typed = lost && !this.broken && this.fits() ? [...lost, ...this.waiting] : null;
    const unsent = this.broken || this.waiting.length > 0 || Boolean(lost?.length);
    this.letGo();
    if (!typed || !this.sendable(typed)) {
      // Only from here can its reader see that nothing came.
      if (unsent || this.sentLately) this.lostAt = this.now();
    } else {
      this.waiting = typed;
      this.waitingBytes = size(typed);
      this.resuming = true;
    }
    this.log = [];
    this.logBytes = 0;
    this.sent = received?.bytes ?? 0;
    this.uncounted = false;
    this.sentLately = false;
    // What goes out from here is not in the count a host may still keep.
    if (!received) this.name = crypto.randomUUID();
  }

  /**
   * How long to wait before the next frame of what is still to be typed, or
   * null when none is left.
   */
  nextIn(): number | null {
    const first = this.waiting[0];
    if (!first) {
      this.letGo();
      return null;
    }
    return this.typedAt === null ? 0 : Math.min(first.at - this.typedAt, KEY_GAP_MS);
  }

  /**
   * The next frame of what is still to be typed, for `record` as it is sent.
   *
   * Words go together: the host closes a terminal whose keys queue up faster
   * than its pane takes them. A key that acts (Enter, an arrow) keeps its
   * distance from what was typed before it, since an agent reads an Enter that
   * comes with the words as a line of a paste, not as the end of the message.
   */
  take(): Typed[] {
    let count = 1;
    let length = this.waiting[0]?.bytes.byteLength ?? 0;
    for (const typed of this.waiting.slice(1)) {
      const before = this.waiting[count - 1] as Typed;
      length += typed.bytes.byteLength;
      if (length > FRAME_BYTES || (typed.at > before.at && (acts(before) || acts(typed)))) break;
      count += 1;
    }
    const taken = this.waiting.splice(0, count);
    this.waitingBytes -= size(taken);
    this.typedAt = taken.at(-1)?.at ?? null;
    return taken;
  }

  clear(): void {
    this.log = [];
    this.logBytes = 0;
    this.letGo();
  }

  private letGo(): void {
    this.waiting = [];
    this.waitingBytes = 0;
    this.broken = false;
    this.resuming = false;
    this.typedAt = null;
  }

  /** What was sent and never arrived, or null when that cannot be told. */
  private lost(received: InputReceived | null): Typed[] | null {
    if (!received?.resumed) return this.uncounted ? null : [];
    let start = this.sent - this.logBytes;
    if (received.bytes < start || received.bytes > this.sent) return null;
    const lost: Typed[] = [];
    for (const typed of this.log) {
      const { bytes, at, report, refused } = typed;
      const end = start + bytes.byteLength;
      if (refused && end >= received.bytes) lost.push(typed);
      else if (end > received.bytes && !report) {
        lost.push({ bytes: bytes.slice(Math.max(0, received.bytes - start)), at });
      }
      start = end;
    }
    return lost;
  }

  private fits(): boolean {
    return this.waitingBytes <= CONSUMER_CONFIG.stream.heldTypingBytes;
  }

  /** Whether none of it was left out and its first key, the oldest, is recent enough. */
  private sendable(typed: Typed[]): boolean {
    const [first] = typed;
    if (first && this.now() - first.at > CONSUMER_CONFIG.stream.heldTypingMs) return false;
    return !typed.some(({ refused }) => refused);
  }
}

/** Whether this is a key that acts rather than words: Enter, Escape, an arrow, Ctrl+C. */
function acts({ bytes: [first = 0] }: Typed): boolean {
  return first < 0x20 || first === 0x7f;
}

function size(typed: Typed[]): number {
  return typed.reduce((sum, { bytes }) => sum + bytes.byteLength, 0);
}

export function joined(typed: Typed[]): Bytes {
  const whole = new Uint8Array(size(typed));
  let end = 0;
  for (const { bytes } of typed) {
    whole.set(bytes, end);
    end += bytes.byteLength;
  }
  return whole;
}
