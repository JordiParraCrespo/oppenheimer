import { withoutTerminalReports } from '@oppenheimer/shared/protocol';
import { CONSUMER_CONFIG } from '../../../config';

type Bytes = Uint8Array<ArrayBuffer>;

/** The longest pause kept between two keys sent again; the chat's own Enter waits less. */
const KEY_GAP_MS = 150;

/** The largest frame words are joined into; the relay takes 64 KB. */
const FRAME_BYTES = 32 * 1024;

interface Typed {
  bytes: Bytes;
  at: number;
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
 * A host that does not know the stream any more cannot say, so what was sent
 * before is let go and only what never left is sent.
 *
 * Typing is kept in bursts. One goes whole or not at all: the end of a command
 * without its start is another command.
 */
export class TypedKeys {
  /** The name the host counts under, the same on every attachment. */
  readonly stream = crypto.randomUUID();
  /** Sent, oldest first; `sent` is where the last one ends in the host's count. */
  private log: Typed[] = [];
  private logBytes = 0;
  private sent = 0;
  /** Typed with no attachment to send it on. */
  private waiting: Typed[] = [];
  private waitingBytes = 0;
  /** A paste too long to keep: the rest of the typing goes with it. */
  private overflowed = false;
  /** When the last key `take` handed out was typed. */
  private typedAt: number | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** `data` went out on the open attachment. */
  record(bytes: Bytes): void {
    const at = this.now();
    this.log.push({ bytes, at });
    this.logBytes += bytes.byteLength;
    this.sent += bytes.byteLength;
    const { heldTypingBytes, heldTypingMs } = CONSUMER_CONFIG.stream;
    let old = 0;
    for (const { bytes: first, at: typed } of this.log) {
      if (this.logBytes <= heldTypingBytes && at - typed <= heldTypingMs) break;
      this.logBytes -= first.byteLength;
      old += 1;
    }
    if (old > 0) this.log.splice(0, old);
  }

  /** `data` was typed with nowhere to send it yet. */
  hold(data: string, bytes: Bytes): void {
    // What the terminal says by itself (the mouse, the focus) is about a
    // screen that is gone by then.
    if (withoutTerminalReports(data) === '') return;
    const at = this.now();
    const last = this.waiting.at(-1);
    if (last && at - last.at > CONSUMER_CONFIG.stream.heldTypingMs) this.forgetWaiting();
    this.waitingBytes += bytes.byteLength;
    if (this.waitingBytes > CONSUMER_CONFIG.stream.heldTypingBytes) {
      this.forgetWaiting();
      this.overflowed = true;
    }
    if (!this.overflowed) this.waiting.push({ bytes, at });
  }

  /** Whether something was sent so recently that a dead path may have swallowed it. */
  get unsure(): boolean {
    const last = this.log.at(-1);
    return last !== undefined && this.now() - last.at <= CONSUMER_CONFIG.stream.heldTypingMs;
  }

  /**
   * An attachment is open: works out what is still to be typed, which `take`
   * hands out. `received` is what the host has, or null from one that never
   * says.
   */
  resume(received: InputReceived | null): void {
    const lost = received?.resumed ? this.after(received.bytes) : [];
    const typed = this.fresh([...lost, ...this.waiting]);
    this.log = [];
    this.logBytes = 0;
    this.sent = received?.bytes ?? 0;
    this.forgetWaiting();
    this.waiting = typed;
    this.waitingBytes = typed.reduce((sum, { bytes }) => sum + bytes.byteLength, 0);
  }

  /**
   * How long to wait before the next frame of what is still to be typed, or
   * null when none is left.
   */
  nextIn(): number | null {
    const first = this.waiting[0];
    if (!first) return null;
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
  take(): Bytes {
    let count = 1;
    let size = this.waiting[0]?.bytes.byteLength ?? 0;
    for (const typed of this.waiting.slice(1)) {
      const before = this.waiting[count - 1] as Typed;
      size += typed.bytes.byteLength;
      if (size > FRAME_BYTES || (typed.at > before.at && (acts(before) || acts(typed)))) break;
      count += 1;
    }
    const taken = this.waiting.splice(0, count);
    const bytes = joined(taken);
    this.waitingBytes -= bytes.byteLength;
    this.typedAt = taken.at(-1)?.at ?? null;
    return bytes;
  }

  clear(): void {
    this.log = [];
    this.logBytes = 0;
    this.forgetWaiting();
  }

  private forgetWaiting(): void {
    this.waiting = [];
    this.waitingBytes = 0;
    this.overflowed = false;
    this.typedAt = null;
  }

  /** What was sent past the host's count; nothing when its start is no longer kept. */
  private after(count: number): Typed[] {
    let start = this.sent - this.logBytes;
    if (count < start) return [];
    const lost: Typed[] = [];
    for (const { bytes, at } of this.log) {
      const end = start + bytes.byteLength;
      if (end > count) lost.push({ bytes: bytes.slice(Math.max(0, count - start)), at });
      start = end;
    }
    return lost;
  }

  /** The last burst, while it is recent: no gap in it longer than typing is kept. */
  private fresh(typed: Typed[]): Typed[] {
    let next = this.now();
    let from = typed.length;
    while (from > 0) {
      const { at } = typed[from - 1] as Typed;
      if (next - at > CONSUMER_CONFIG.stream.heldTypingMs) break;
      next = at;
      from -= 1;
    }
    return typed.slice(from);
  }
}

/** Whether this is a key that acts rather than words: Enter, Escape, an arrow, Ctrl+C. */
function acts({ bytes: [first = 0] }: Typed): boolean {
  return first < 0x20 || first === 0x7f;
}

function joined(pieces: Typed[]): Bytes {
  const whole = new Uint8Array(pieces.reduce((sum, { bytes }) => sum + bytes.byteLength, 0));
  let end = 0;
  for (const { bytes } of pieces) {
    whole.set(bytes, end);
    end += bytes.byteLength;
  }
  return whole;
}
