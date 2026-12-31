/**
 * A bot's subscription as an aggregate: what
 * a new one may hold, and what recording a wake changes. When it wakes is
 * `bot-subscription.policy.spec.ts`; the stored row's checks are the
 * integration suite's.
 */
import { testId } from '../../../../__tests__/ids.spec-support';
import { BotSubscriptionEntity } from '../domain/subscriptions/bot-subscription.entity';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

type SubscribeProps = Parameters<typeof BotSubscriptionEntity.subscribe>[0];

function subscribe(overrides: Partial<SubscribeProps> = {}): BotSubscriptionEntity {
  return BotSubscriptionEntity.subscribe({
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    sessionId: testId('session-1'),
    originTurnId: 'turn-1',
    purpose: null,
    until: 'task',
    watchedTurn: 1,
    credentialScopes: null,
    timeZone: null,
    known: null,
    ...overrides,
  });
}

describe('BotSubscriptionEntity', () => {
  it('names the task it follows only when it follows one, and drops a blank purpose', () => {
    expect(subscribe({ purpose: '  ' }).purpose).toBeNull();
    expect(subscribe({ until: 'closed', watchedTurn: 4 }).watchedTurn).toBeNull();
    expect(() => subscribe({ watchedTurn: null })).toThrow(INVALID);
    expect(() => subscribe({ watchedTurn: 0 })).toThrow(INVALID);
    expect(() => subscribe({ purpose: 'x'.repeat(501) })).toThrow(INVALID);
  });

  // What breaks this: a project's id handed out as a session's, which would be
  // read, and woken on, as a session nobody follows.
  it('names a session only when it follows one', () => {
    expect(subscribe({ sessionId: testId('session-9') }).sessionId).toBe('session-9');
    const plan = BotSubscriptionEntity.subscribeToPlan({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      scope: 'project',
      resourceId: 'project-1',
      taskEvents: ['created'],
      originTurnId: 'turn-1',
      purpose: null,
      credentialScopes: null,
      timeZone: null,
    });
    expect(plan.resourceId).toBe('project-1');
    expect(plan.sessionId).toBeNull();
  });

  it('starts from the state the bot already knows, with no wakes', () => {
    const subscription = subscribe({ known: { lastTurn: 2, lastState: 'completed' } });
    expect(subscription).toMatchObject({ lastTurn: 2, lastState: 'completed', wakes: 0 });
  });

  it('records each wake as the newest state told, counting it', () => {
    const subscription = subscribe();
    subscription.recordWake(1, 'requires_action');
    subscription.recordWake(1, 'completed');
    expect(subscription.wakeSubject).toMatchObject({
      lastTurn: 1,
      lastState: 'completed',
      wakes: 2,
    });
  });
  // What breaks this: a second write of the same instance conditioned on the row before its first.
  it('is one version on once its write landed, however many it makes', () => {
    const subscription = subscribe();
    const loaded = subscription.versionAtLoad;
    subscription.markPersisted();
    subscription.recordWake(1, 'completed');
    subscription.markPersisted();
    expect(subscription.versionAtLoad).toBe(loaded + 2);
  });
});
