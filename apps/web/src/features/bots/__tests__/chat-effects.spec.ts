// @vitest-environment node
import { BotMessageEntity, type BotToolStep, BotTurnEntity } from '@oppenheimer/frontend-consumer';
import { CHAT_EFFECTS } from '@oppenheimer/shared/schemas/chat-effect';
import { describe, expect, it } from 'vitest';
import {
  EFFECT_FRESH_MS,
  effectsToPlay,
  finishedEffects,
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

const turn = (id: string, endedAt: number | null) =>
  new BotTurnEntity(
    id,
    endedAt === null ? 'running' : 'completed',
    'anthropic',
    'model',
    null,
    0,
    0,
    false,
    new Date(OPENED - 60_000),
    new Date(OPENED - 60_000),
    endedAt === null ? null : new Date(endedAt),
  );

const chat = (messages: BotMessageEntity[], turns: BotTurnEntity[] = []) => ({ messages, turns });

describe('effectsToPlay', () => {
  it('plays a call once, however often the chat is read again', () => {
    const seen = new Set<string>();
    const messages = [line('m1', [step('c1', { effect: 'confetti' })])];

    expect(effectsToPlay(chat(messages), seen, OPENED)).toEqual(['confetti']);
    expect(effectsToPlay(chat(messages), seen, OPENED)).toEqual([]);
  });

  it('never plays the history the chat opened on', () => {
    const history = [line('m1', [step('c1', { effect: 'fireworks' })])];
    const seen = new Set(finishedEffects(history).map(({ callId }) => callId));
    const later = [...history, line('m2', [step('c2', { effect: 'bombs' })])];

    expect(effectsToPlay(chat(later), seen, OPENED)).toEqual(['bombs']);
  });

  it('waits for a running call to end, and skips a refused or unknown one', () => {
    const seen = new Set<string>();
    const running = [line('m1', [step('c1', { effect: 'snow' }, { output: null })])];
    expect(effectsToPlay(chat(running), seen, OPENED)).toEqual([]);

    const ended = [
      line('m1', [
        step('c1', { effect: 'snow' }),
        step('c2', { effect: 'hearts' }, { isError: true }),
        step('c3', { effect: 'lasers' }),
      ]),
    ];
    expect(effectsToPlay(chat(ended), seen, OPENED)).toEqual(['snow']);
  });

  it('never plays an older page read by scrolling up', () => {
    const old = [line('m0', [step('c0', { effect: 'stars' })], OPENED - EFFECT_FRESH_MS - 1)];

    expect(effectsToPlay(chat(old), new Set(), OPENED)).toEqual([]);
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

  it('never plays a call from a turn that ended before the chat opened, read after a stale cache', () => {
    const stale = [line('m1', [])];
    const seen = new Set(finishedEffects(stale).map(({ callId }) => callId));
    const refreshed = [line('m1', [step('c1', { effect: 'rocket' })], OPENED - 30_000)];

    expect(effectsToPlay(chat(refreshed, [turn('turn-1', OPENED - 5_000)]), seen, OPENED)).toEqual(
      [],
    );
  });

  it('plays a call from a turn that was still running when the chat opened', () => {
    const lines = [line('m1', [step('c1', { effect: 'money' })], OPENED - 30_000)];

    expect(effectsToPlay(chat(lines, [turn('turn-1', OPENED + 2_000)]), new Set(), OPENED)).toEqual(
      ['money'],
    );
    expect(effectsToPlay(chat(lines, [turn('turn-1', null)]), new Set(), OPENED)).toEqual([
      'money',
    ]);
  });
});
