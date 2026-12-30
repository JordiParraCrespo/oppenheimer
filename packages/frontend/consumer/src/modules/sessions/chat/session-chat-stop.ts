import type { AnswerDropped } from './session-chat-question';

/** How long the screen of an agent takes to say that it left its prompt for a turn. */
const REREAD_MS = 1000;
/** A working agent's screen moves more often than this; one that does not is behind a link that is down. */
const SILENT_MS = 1500;
/** A screen is read this long after it was written to, at most: one read by then may not have moved since. */
const READ_AFTER_MS = 300;

/** A Stop on its way. */
interface StopPress {
  /** How soon after another its key quits the agent (`stopQuitsMsOf`); 0 for one that no key too many quits. */
  quitsMs: number;
  /** Presses the key, and tells `SafeStop.pressed`; false when it could not. */
  press: () => boolean;
  /** Whether what it stops still goes on. */
  stands: () => boolean;
  onDropped?: (why: AnswerDropped) => void;
}

/**
 * When Stop's key can go. An agent that a key too many would quit (Hermes)
 * gets it once that is safe: not soon after the last one, not at its prompt,
 * and not while its screen says nothing new, which is a link that is down: the
 * key would arrive once that is back, with the turn over, or beside the next one.
 */
export class SafeStop {
  /** When Stop's key went: a terminal whose link was down sends it once that is back. */
  private pressedAt = 0;
  /** When the screen was last read. */
  private readAt = 0;
  /** A Stop pressed while its key would have quit the agent. */
  private later: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly atRest: () => boolean) {}

  /** The screen was read again. */
  read(): void {
    const now = Date.now();
    if (now - this.readAt >= SILENT_MS && this.pressedAt > this.readAt) this.pressedAt = now;
    this.readAt = now;
  }

  /** The key went, for this Stop. */
  pressed({ quitsMs, stands, onDropped }: Omit<StopPress, 'press'>): void {
    const at = Date.now();
    this.pressedAt = at;
    if (quitsMs === 0) return;
    setTimeout(() => {
      if (this.readAt <= at + READ_AFTER_MS && !this.atRest() && stands()) onDropped?.('silent');
    }, SILENT_MS);
  }

  /** Presses the key now, or once it is safe; false when it did not go and will not. */
  ask(stop: StopPress): boolean {
    if (this.later !== null) clearTimeout(this.later);
    this.later = null;
    if (this.silent(stop)) {
      stop.onDropped?.('silent');
      return false;
    }
    if (this.wait(stop) <= 0) return stop.press();
    this.pressLater(stop);
    return true;
  }

  private pressLater(stop: StopPress): void {
    this.later = setTimeout(() => {
      this.later = null;
      if (this.atRest() || !stop.stands()) stop.onDropped?.('gone');
      else if (this.silent(stop)) stop.onDropped?.('silent');
      else if (this.wait(stop) > 0) this.pressLater(stop);
      else if (!stop.press()) stop.onDropped?.('gone');
    }, this.wait(stop));
  }

  private silent({ quitsMs }: StopPress): boolean {
    return quitsMs > 0 && Date.now() - this.readAt >= SILENT_MS;
  }

  private wait({ quitsMs }: StopPress): number {
    const resting = quitsMs > 0 && this.atRest() ? REREAD_MS : 0;
    return Math.max(this.pressedAt + quitsMs - Date.now(), resting);
  }
}
