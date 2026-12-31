/**
 * A follow-up's rules: what two promises share, when each job is due and
 * what a due job does against the row, and which outcomes the person hears.
 * The row's transitions are `bot-follow-up.entity.spec.ts`; the wake that
 * runs a job is `wake-on-follow-up.command-handler.spec.ts`.
 */
import { Duration, Time } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import {
  BOT_FOLLOW_UP_EXPIRY_GRACE_MS,
  firstFollowUpJob,
  followUpConditionKey,
  followUpDeadline,
  followUpExpiryIsHeard,
  followUpJobAction,
  followUpNotifyOf,
  followUpOutcomeIsHeard,
  followUpStatusOf,
  nextFollowUpJob,
} from '../domain/follow-ups/bot-follow-up.policy';

const NOW = new Date('2026-11-29T15:00:00Z');
const at = (minutes: number) => Time.fromDate(NOW).add(Duration.minutes(minutes)).toDate();
const FOLLOW_UP = {
  id: 'f-1',
  organizationId: testId<OrganizationId>('org-1'),
  deadlineAt: at(180),
};

describe('followUpConditionKey', () => {
  // What breaks this: "any news?" answered by a second promise of the same
  // thing, because the bot wrote it with other spacing or case.
  it('is one key for the same target and condition however they are spaced or cased', () => {
    expect(followUpConditionKey('Staging  health', 'answers 200')).toBe(
      followUpConditionKey('staging health ', 'Answers 200'),
    );
  });

  it('keeps different conditions on one target apart', () => {
    expect(followUpConditionKey('staging', 'answers 200')).not.toBe(
      followUpConditionKey('staging', 'runs version 0.4.2'),
    );
    expect(followUpConditionKey('staging', null)).not.toBe(
      followUpConditionKey('staging', 'answers 200'),
    );
  });
});

describe('followUpDeadline', () => {
  it('is the horizon without one, and the one given within it', () => {
    expect(followUpDeadline(null, NOW)).toEqual({ kind: 'ok', deadlineAt: at(24 * 60) });
    expect(followUpDeadline(at(180), NOW)).toEqual({ kind: 'ok', deadlineAt: at(180) });
  });

  // What breaks this: a promise that outlives the day a chain always had, or
  // one whose deadline has already passed and so expires at its first job.
  it('refuses one in the past and one past the horizon', () => {
    expect(followUpDeadline(at(-1), NOW)).toMatchObject({ kind: 'past' });
    expect(followUpDeadline(at(24 * 60 + 1), NOW)).toMatchObject({ kind: 'beyond_horizon' });
  });
});

describe('firstFollowUpJob and nextFollowUpJob', () => {
  it('looks first on the backoff, or at the minutes given, never past the deadline', () => {
    expect(firstFollowUpJob(FOLLOW_UP, NOW, null)).toMatchObject({
      step: 0,
      kind: 'look',
      at: at(5),
    });
    expect(firstFollowUpJob(FOLLOW_UP, NOW, 30)).toMatchObject({ at: at(30) });
    expect(firstFollowUpJob({ ...FOLLOW_UP, deadlineAt: at(2) }, NOW, 30).at).toEqual(at(2));
  });

  it('backs off between looks and holds the last one to the deadline', () => {
    expect(nextFollowUpJob(FOLLOW_UP, 0, NOW)).toMatchObject({ step: 1, kind: 'look', at: at(10) });
    expect(nextFollowUpJob(FOLLOW_UP, 5, at(100))).toMatchObject({ kind: 'look', at: at(180) });
  });

  // What breaks this: a follow-up that never says it gave up, because the
  // look at the deadline staged another look instead of the expiry.
  it('stages the expiry a grace after the look at the deadline', () => {
    const job = nextFollowUpJob(FOLLOW_UP, 6, at(180));
    expect(job).toMatchObject({ step: 7, kind: 'expire' });
    expect(job.at).toEqual(
      Time.fromDate(at(180)).add(Duration.milliseconds(BOT_FOLLOW_UP_EXPIRY_GRACE_MS)).toDate(),
    );
  });
});

describe('how close to its deadline a look counts as the last', () => {
  const deadlineAt = new Date('2026-06-01T12:00:00.000Z');
  const followUp = {
    id: 'follow-up-1',
    organizationId: testId<OrganizationId>('org-1'),
    deadlineAt,
  };
  const jobAt = (iso: string) => nextFollowUpJob(followUp, 0, new Date(iso));

  it('stages the expiry from exactly a minute before, a grace after the later of the two', () => {
    expect(jobAt('2026-06-01T11:58:59.999Z')).toMatchObject({ kind: 'look', at: deadlineAt });
    expect(jobAt('2026-06-01T11:59:00.000Z')).toMatchObject({
      kind: 'expire',
      at: new Date('2026-06-01T12:10:00.000Z'),
    });
    expect(jobAt('2026-06-01T12:05:00.000Z')).toMatchObject({
      kind: 'expire',
      at: new Date('2026-06-01T12:15:00.000Z'),
    });
  });
});

describe('followUpJobAction', () => {
  const active = (looks: number) => ({ status: 'active', looks });

  it('looks when the row holds the job’s count, and requeues the look it already claimed', () => {
    expect(followUpJobAction(active(2), { step: 2, kind: 'look' })).toBe('look');
    expect(followUpJobAction(active(3), { step: 2, kind: 'look' })).toBe('requeue');
  });

  // What breaks this: a job delivered twice looking twice, or an old job
  // staged before a later look waking the bot out of turn.
  it('skips a job the row moved past', () => {
    expect(followUpJobAction(active(4), { step: 2, kind: 'look' })).toBe('skip');
    expect(followUpJobAction(active(1), { step: 2, kind: 'look' })).toBe('skip');
    expect(followUpJobAction(active(3), { step: 2, kind: 'expire' })).toBe('skip');
  });

  // What breaks this: a cancelled or completed follow-up woken by its
  // queued job and telling the person again.
  it('does nothing for a follow-up that ended, whatever the job', () => {
    for (const status of ['completed', 'cancelled', 'expired']) {
      expect(followUpJobAction({ status, looks: 2 }, { step: 2, kind: 'look' })).toBe('skip');
    }
    expect(followUpJobAction({ status: 'completed', looks: 2 }, { step: 2, kind: 'expire' })).toBe(
      'skip',
    );
    expect(followUpJobAction({ status: 'cancelled', looks: 2 }, { step: 2, kind: 'expire' })).toBe(
      'skip',
    );
  });

  // What breaks this: an expiry whose telling failed to queue, retried, and
  // skipped because the row it had expired is no longer active.
  it('queues the telling again for the expiry job that expired it', () => {
    expect(followUpJobAction({ status: 'expired', looks: 7 }, { step: 7, kind: 'expire' })).toBe(
      'requeue_expiry',
    );
  });

  it('expires on the expiry job of the row’s count', () => {
    expect(followUpJobAction(active(7), { step: 7, kind: 'expire' })).toBe('expire');
  });
});

describe('who hears what', () => {
  // What breaks this: the person told "still not healthy" every check, or
  // an outage read as a verified "no".
  it('never tells an unchanged or unverified check, and always a success', () => {
    for (const notify of ['changes', 'outcome', 'success'] as const) {
      expect(followUpOutcomeIsHeard('unchanged', notify)).toBe(false);
      expect(followUpOutcomeIsHeard('unverified', notify)).toBe(false);
      expect(followUpOutcomeIsHeard('done', notify)).toBe(true);
    }
  });

  it('tells a change only when it tells changes, and the expiry unless only a success', () => {
    expect(followUpOutcomeIsHeard('changed', 'changes')).toBe(true);
    expect(followUpOutcomeIsHeard('changed', 'outcome')).toBe(false);
    expect(followUpExpiryIsHeard('outcome')).toBe(true);
    expect(followUpExpiryIsHeard('success')).toBe(false);
  });
});

describe('a stored follow-up', () => {
  // What breaks this: a row a later build wrote, read here as one still checked.
  it('reads the words this build knows, and any other as over and told of changes', () => {
    expect(followUpStatusOf('active')).toBe('active');
    expect(followUpStatusOf('snoozed')).toBe('cancelled');
    expect(followUpNotifyOf('success')).toBe('success');
    expect(followUpNotifyOf('never')).toBe('changes');
  });
});
