// @vitest-environment node
import { BotMessageEntity, type BotToolStep } from '@oppenheimer/frontend-consumer';
import { CHAT_EFFECTS } from '@oppenheimer/shared/schemas/chat-effect';
import { describe, expect, it } from 'vitest';
import {
  EFFECT_FRESH_MS,
  type EffectWatch,
  effectsToPlay,
  playChatEffect,
  startEffect,
  stepParticles,
} from '../lib/chat-effects';

/**
 * Which `play_effect` calls the chat plays, and that an effect ends. What
 * breaks this: opening a chat replays every effect in its history, a call
 * plays twice as the conversation is read again, a refused or running call
 * plays, the older history a scroll up reads plays, or an effect never
 * leaves the screen, or a call that landed while the chat was closed plays
 * once the read after a stale cache brings it in.
 */

const step = (
  callId: string,
  input: Record<string, unknown>,
  { output = 'Played', isError = false }: { output?: string | null; isError?: boolean } = {},
): BotToolStep => ({
  callId,
  name: 'play_effect',
  input,
  output,
  isError,
  sessionId: null,
  subagents: null,
  allowedBy: null,
  mailDraft: null,
  visual: null,
  rateLimit: null,
});

const OPENED = Date.parse('2026-12-07T12:00:00Z');

const line = (id: string, steps: BotToolStep[], at = OPENED + 1000) =>
  new BotMessageEntity(id, 'turn-1', 'activity', '', steps, new Date(at));

/** A chat that opened at `OPENED`, before its first read. */
const opened = (): EffectWatch => ({ seen: new Set(), openedAt: OPENED, settled: false });

/** The read the chat opened on, cached before it opened. */
const CACHED = { at: OPENED - 60_000, fetching: false };
/** The read the chat makes once its stream is live. */
const REFETCHING = { at: OPENED - 60_000, fetching: true };
const READ = { at: OPENED + 500, fetching: false };
const LATER = { at: OPENED + 5_000, fetching: false };

/** A chat past its first read, holding `messages` as its history. */
const settled = (messages: BotMessageEntity[]): EffectWatch => {
  const watch = opened();
  effectsToPlay(messages, watch, READ);
  return watch;
};

describe('effectsToPlay', () => {
  it('plays a call once, however often the chat is read again', () => {
    const watch = settled([]);
    const messages = [line('m1', [step('c1', { effect: 'confetti' })])];

    expect(effectsToPlay(messages, watch, LATER)).toEqual(['confetti']);
    expect(effectsToPlay(messages, watch, LATER)).toEqual([]);
  });

  it('never plays the history the chat opened on', () => {
    const history = [line('m1', [step('c1', { effect: 'fireworks' })])];
    const watch = opened();

    expect(effectsToPlay(history, watch, READ)).toEqual([]);
    const later = [...history, line('m2', [step('c2', { effect: 'bombs' })])];
    expect(effectsToPlay(later, watch, LATER)).toEqual(['bombs']);
  });

  it('never plays a call that landed while the chat was closed, brought by the read after a stale cache', () => {
    const watch = opened();
    const stale = [
      line('m1', [step('c1', { effect: 'rocket' }, { output: null })], OPENED - 30_000),
    ];
    expect(effectsToPlay(stale, watch, CACHED)).toEqual([]);
    expect(effectsToPlay(stale, watch, REFETCHING)).toEqual([]);

    const refreshed = [line('m1', [step('c1', { effect: 'rocket' })], OPENED - 30_000)];
    expect(effectsToPlay(refreshed, watch, READ)).toEqual([]);
    expect(effectsToPlay(refreshed, watch, LATER)).toEqual([]);
  });

  it('plays a call that ends after the first read, in a turn that began before the chat opened', () => {
    const running = [
      line('m1', [step('c1', { effect: 'money' }, { output: null })], OPENED - 30_000),
    ];
    const watch = opened();
    expect(effectsToPlay(running, watch, CACHED)).toEqual([]);
    expect(effectsToPlay(running, watch, READ)).toEqual([]);

    const ended = [line('m1', [step('c1', { effect: 'money' })], OPENED - 30_000)];
    expect(effectsToPlay(ended, watch, LATER)).toEqual(['money']);
  });

  it('waits for a running call to end, and skips a refused or unknown one', () => {
    const watch = settled([]);
    const running = [line('m1', [step('c1', { effect: 'snow' }, { output: null })])];
    expect(effectsToPlay(running, watch, LATER)).toEqual([]);

    const ended = [
      line('m1', [
        step('c1', { effect: 'snow' }),
        step('c2', { effect: 'hearts' }, { isError: true }),
        step('c3', { effect: 'lasers' }),
      ]),
    ];
    expect(effectsToPlay(ended, watch, LATER)).toEqual(['snow']);
  });

  it('never plays an older page read by scrolling up', () => {
    const old = [line('m0', [step('c0', { effect: 'stars' })], OPENED - EFFECT_FRESH_MS - 1)];

    expect(effectsToPlay(old, settled([]), LATER)).toEqual([]);
  });
});

describe('an effect', () => {
  it.each(CHAT_EFFECTS)('%s ends within its few seconds', (effect) => {
    let particles = startEffect(effect, 1280, 800, () => 0.5);
    expect(particles.length).toBeGreaterThan(0);
    for (let frame = 0; frame < 8 * 60 && particles.length > 0; frame += 1) {
      particles = stepParticles(particles, 1 / 60, () => 0.5);
    }

    expect(particles).toEqual([]);
  });
});

describe('playChatEffect', () => {
  it('lets go of its canvas and says so when the effect ends on its own', () => {
    const frames: Array<(now: number) => void> = [];
    // Any drawing call or setting on the 2D context is accepted and ignored.
    const context: CanvasRenderingContext2D = new Proxy({} as CanvasRenderingContext2D, {
      get: () => () => {},
      set: () => true,
    });
    const canvas = {
      width: 0,
      height: 0,
      dataset: {} as DOMStringMap,
      style: {},
      removed: false,
      setAttribute: () => {},
      getContext: () => context,
      remove() {
        this.removed = true;
      },
    };
    const document = {
      defaultView: {
        innerWidth: 1280,
        innerHeight: 800,
        devicePixelRatio: 2,
        requestAnimationFrame: (tick: (now: number) => void) => frames.push(tick),
        cancelAnimationFrame: () => {},
      },
      createElement: () => canvas,
      body: { append: () => {} },
    } as unknown as Document;
    let ended = 0;

    playChatEffect('confetti', document, () => {
      ended += 1;
    });
    for (let now = 0; frames.length > 0 && now < 20_000; now += 16) frames.shift()?.(now);

    expect(ended).toBe(1);
    expect(canvas.removed).toBe(true);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
  });
});
