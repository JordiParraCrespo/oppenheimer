import { CHAT_EFFECT_SEQUENCE_MAX, type ChatEffect } from '@oppenheimer/shared/schemas/chat-effect';

/** The pause between two effects of a queue, so one has left before the next starts. */
export const EFFECT_GAP_MS = 300;

/** What an effect queue plays with; the browser's by default, a test's in a spec. */
export interface EffectQueueDeps {
  /** Starts `effect`, calling `onEnd` once when it is gone; returns how to stop it early. */
  play: (effect: ChatEffect, onEnd: () => void) => () => void;
  /** Whether the reader asked to reduce motion, read before each effect starts. */
  reducedMotion: () => boolean;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
}

/** Plays effects one at a time, in the order they came, until cancelled. */
export interface EffectQueue {
  /** Adds effects behind those waiting; past `CHAT_EFFECT_SEQUENCE_MAX` waiting, the rest are dropped. */
  add: (effects: readonly ChatEffect[]) => void;
  /** Stops the effect on screen and drops every one waiting, with its timer. */
  cancel: () => void;
}

/**
 * A queue that never plays two effects at once: the next starts
 * `EFFECT_GAP_MS` after the last one ends. It holds at most
 * `CHAT_EFFECT_SEQUENCE_MAX` waiting, so no turn can line up a show without
 * end, and nothing starts for a reader who asks to reduce motion, even mid-sequence.
 */
export function createEffectQueue(deps: EffectQueueDeps): EffectQueue {
  const waiting: ChatEffect[] = [];
  let stopCurrent: (() => void) | null = null;
  let timer: unknown = null;
  // Bumped on cancel, so an effect stopped by it does not start the next one.
  let generation = 0;

  const next = () => {
    timer = null;
    if (stopCurrent || waiting.length === 0) return;
    if (deps.reducedMotion()) {
      waiting.length = 0;
      return;
    }
    const effect = waiting.shift() as ChatEffect;
    const mine = generation;
    let ended = false;
    const stop = deps.play(effect, () => {
      if (ended) return;
      ended = true;
      if (mine !== generation) return;
      stopCurrent = null;
      if (waiting.length > 0) timer = deps.setTimer(next, EFFECT_GAP_MS);
    });
    if (!ended) stopCurrent = stop;
  };

  return {
    add(effects) {
      const room = CHAT_EFFECT_SEQUENCE_MAX - waiting.length;
      if (room <= 0 || effects.length === 0) return;
      waiting.push(...effects.slice(0, room));
      if (!stopCurrent && timer === null) next();
    },
    cancel() {
      generation += 1;
      waiting.length = 0;
      if (timer !== null) deps.clearTimer(timer);
      timer = null;
      const stop = stopCurrent;
      stopCurrent = null;
      stop?.();
    },
  };
}
