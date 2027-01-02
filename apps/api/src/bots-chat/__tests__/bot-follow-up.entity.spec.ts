/**
 * A follow-up's transitions: a look claimed, what a check found, and its
 * three ends. Which job does what is `bot-follow-up.policy.spec.ts`.
 */
import { Duration, Time } from '@oppenheimer/backend-core';
import { testId } from '../../__tests__/ids.spec-support';
import { BotFollowUpEntity } from '../domain/follow-ups/bot-follow-up.entity';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

const NOW = new Date('2026-11-29T15:00:00Z');
const later = (minutes: number) => Time.fromDate(NOW).add(Duration.minutes(minutes)).toDate();

function start(): BotFollowUpEntity {
  return BotFollowUpEntity.start({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    originTurnId: 'turn-1',
    conversationId: 'bot-1',
    target: 'staging.example.com/health',
    condition: 'answers 200 with status ok',
    notify: 'outcome',
    deadlineAt: later(180),
    credentialScopes: null,
    timeZone: 'Europe/Madrid',
    now: NOW,
  });
}

describe('BotFollowUpEntity', () => {
  it('starts active, with no look and nothing verified', () => {
    const followUp = start();
    expect(followUp).toMatchObject({ status: 'active', looks: 0, lastVerifiedState: null });
  });

  // What breaks this: an outage overwriting "deploy 41 rolling out" with
  // nothing, so the person is told there was never a verified state.
  it('keeps the last verified state through a check that could not verify', () => {
    const followUp = start();
    followUp.record('changed', { state: '503, deploy 41 rolling out', evidence: null }, later(5));
    followUp.record('unverified', { state: 'timeout', evidence: null }, later(10));
    expect(followUp).toMatchObject({
      status: 'active',
      lastOutcome: 'unverified',
      lastCheckedAt: later(10),
      lastVerifiedState: '503, deploy 41 rolling out',
      lastVerifiedAt: later(5),
    });
  });

  it('completes on a success, with its evidence, and has nothing due after', () => {
    const followUp = start();
    followUp.claimLook(later(10));
    followUp.record(
      'done',
      { state: '200 ok', evidence: 'GET /health: 200 {status: ok}' },
      later(5),
    );
    expect(followUp).toMatchObject({
      status: 'completed',
      evidence: 'GET /health: 200 {status: ok}',
      nextCheckAt: null,
      endedAt: later(5),
    });
  });

  // What breaks this: a second report, or a late job, moving a follow-up
  // that already ended back into its checks.
  it('refuses any move once it ended', () => {
    const followUp = start();
    followUp.cancel(later(1));
    expect(followUp.status).toBe('cancelled');
    expect(() => followUp.record('done', { state: 'ok', evidence: null }, later(2))).toThrow(
      INVALID,
    );
    expect(() => followUp.claimLook(later(3))).toThrow(INVALID);
    expect(() => followUp.expire(later(3))).toThrow(INVALID);
  });

  it('counts the looks it claims', () => {
    const followUp = start();
    followUp.claimLook(later(5));
    followUp.claimLook(later(15));
    expect(followUp).toMatchObject({ looks: 2, nextCheckAt: later(15) });
  });
});
