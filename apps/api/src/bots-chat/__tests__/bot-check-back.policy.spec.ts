/**
 * `check_back`'s looks as rules: the backoff, what a look's turn is keyed on
 * and opens with, and what it is asked. When a follow-up's looks are due is
 * `bot-follow-up.policy.spec.ts`; the tools over their ports are
 * `bot-check-back-tools.factory.spec.ts`; the wake is
 * `wake-on-follow-up.command-handler.spec.ts`.
 */
import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';

import {
  checkBackChainOf,
  checkBackDelayMinutes,
  checkBackPrompt,
  checkBackTurn,
} from '../domain/follow-ups/bot-check-back.policy';

const NOW = new Date('2026-11-23T10:00:00Z');
const ABOUT = 'release session 3f2a: verify runner 0.1.21 is on dev stable with all four downloads';

describe('checkBackDelayMinutes', () => {
  // What breaks this: a bot woken every five minutes for a day on a deploy
  // that takes hours, or one whose looks drift so far apart it misses the end.
  it('backs off 5, 10, 20, 40, 80 minutes, then every 120', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 12].map(checkBackDelayMinutes)).toEqual([
      5, 10, 20, 40, 80, 120, 120, 120,
    ]);
  });
});

describe('checkBackChainOf', () => {
  it("reads the chain from a look's opening event, and none from any other", () => {
    expect(
      checkBackChainOf({
        kind: 'check_back',
        chainId: 'turn-1',
        step: 2,
        chainStartedAt: NOW.toISOString(),
        about: ABOUT,
      }),
    ).toEqual({ chainId: 'turn-1', step: 2, chainStartedAt: NOW });
    expect(checkBackChainOf(null)).toBeNull();
    expect(
      checkBackChainOf({
        kind: 'dream',
        activity: 'dreamed',
        dreamId: 'd',
        factsBefore: 1,
        factsAfter: 1,
      }),
    ).toBeNull();
  });
});

describe('checkBackTurn', () => {
  it('queues a background turn keyed by the chain and step, opening with the look', () => {
    const { turn, opening } = checkBackTurn(
      {
        organizationId: testId('org-1'),
        botId: testId('bot-1'),
        requestedByUserId: testId('owner-1'),
        provider: 'anthropic',
        model: 'claude-sonnet-5-5',
        effort: null,
        timeZone: 'Europe/Madrid',
        credentialScopes: ['bots:write'],
      },
      { chainId: 'turn-1', step: 1, chainStartedAt: NOW, about: ABOUT },
    );
    expect(turn).toMatchObject({
      origin: 'check_back',
      lane: 'background',
      sourceKey: 'check_back:turn-1:1',
      timeZone: 'Europe/Madrid',
      credentialScopes: ['bots:write'],
    });
    expect(opening.event).toEqual({
      kind: 'check_back',
      chainId: 'turn-1',
      step: 1,
      chainStartedAt: NOW.toISOString(),
      about: ABOUT,
    });
    expect(opening.content).toContain('look 2');
    expect(opening.content).toContain(ABOUT);
  });

  const PROPS = {
    organizationId: testId<OrganizationId>('org-1'),
    botId: testId<BotId>('bot-1'),
    requestedByUserId: testId<UserId>('owner-1'),
    provider: 'anthropic' as const,
    model: 'claude-sonnet-5-5',
    effort: null,
    timeZone: 'UTC',
    credentialScopes: null,
  };
  const FOLLOW_UP = {
    condition: 'answers 200 with status ok',
    notify: 'success' as const,
    deadlineAt: new Date('2026-11-23T18:00:00Z'),
    lastVerifiedState: null,
    lastVerifiedAt: null,
  };

  it("opens a follow-up's look with its condition, what was verified and who hears", () => {
    const { turn, opening } = checkBackTurn(
      PROPS,
      { chainId: 'f-1', step: 0, chainStartedAt: NOW, about: ABOUT },
      { kind: 'look', followUp: FOLLOW_UP },
    );
    expect(turn.sourceKey).toBe('check_back:f-1:0');
    expect(opening.content).toContain('follow-up f-1');
    expect(opening.content).toContain('Done when: answers 200 with status ok');
    expect(opening.content).toContain('No check has verified');
    expect(opening.content).toContain('only when it is done');
  });

  // What breaks this: the expiry told twice when its job is delivered twice,
  // or keyed as a look so the look of that count swallows it.
  it('keys the expiry by its follow-up alone and marks its event ended', () => {
    const { turn, opening } = checkBackTurn(
      PROPS,
      { chainId: 'f-1', step: 7, chainStartedAt: NOW, about: ABOUT },
      {
        kind: 'expired',
        followUp: { ...FOLLOW_UP, lastVerifiedState: '503', lastVerifiedAt: NOW },
      },
    );
    expect(turn.sourceKey).toBe('check_back:f-1:expired');
    expect(opening.event).toMatchObject({ kind: 'check_back', ended: 'expired' });
    expect(opening.content).toContain('Last verified');
    expect(opening.content).toContain('503');
  });

  // What breaks this: a look that leaves the next check to the bot's memory,
  // or one that takes an outage for a "no".
  it('asks a look to report what it found, and an expiry to tell the person', () => {
    const event = {
      kind: 'check_back' as const,
      chainId: 'f-1',
      step: 0,
      chainStartedAt: '',
      about: ABOUT,
    };
    const look = checkBackPrompt(event, 'Checking back.');
    expect(look).toContain('report_check');
    expect(look).toContain('do not call check_back to go on');
    expect(look).toContain('unverified');
    const expired = checkBackPrompt({ ...event, ended: 'expired' }, 'It expired.');
    expect(expired).toContain('stopped checking');
    expect(expired).not.toContain('call report_check once');
  });
});
