import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import { sessionOf } from '../../../../__tests__/bot-entities.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotToolCallContext } from '../../../../application/tools/bot-tool.factory';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotSessionWaitResolver } from '../sessions/bot-session-wait.resolver';

/**
 * How long a start waits for its cloud session's link. The wait for a session
 * that already runs is `bot-watch-tools.factory.spec.ts`'s.
 */
const context: BotToolCallContext = {
  owner: emptyScope(testId('owner-1'), testId('org-1')),
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  conversationId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'UTC',
  permission: 'auto',
  budget: new BotTurnBudget(),
  clock: CALL_CLOCK,
  credentialScopes: null,
};

const UNNAMED = sessionOf({ place: 'cloud' });
const NAMED = sessionOf({ place: 'cloud', agentSessionId: 'session_01' });

/** A start that waits up to nine seconds, on a session that reads as `sessions` in turn, the last one kept. */
function waitingOn(...sessions: [WorkSessionEntity, ...WorkSessionEntity[]]) {
  vi.useFakeTimers();
  let reads = 0;
  const execute = vi.fn(async (_query: unknown) => {
    const session = sessions[Math.min(reads, sessions.length - 1)];
    reads += 1;
    return session;
  });
  const answered = vi.fn<(session: WorkSessionEntity) => void>();
  const wait = new BotSessionWaitResolver(queryBusFake(execute))
    .cloudStart(context, testId('session-1'), 9, new AbortController().signal)
    .then(answered);
  return { execute, answered, wait };
}

describe('BotSessionWaitResolver.cloudStart', () => {
  afterEach(() => vi.useRealTimers());

  // What breaks this: a wait timed on the wall clock, which a machine whose
  // clock is set back would hold for as long as it went back.
  it('gives up on a session never named at its deadline, the clock set back meanwhile', async () => {
    const { execute, answered, wait } = waitingOn(UNNAMED);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.setSystemTime(new Date('2020-01-01T00:00:00Z'));
    await vi.advanceTimersByTimeAsync(7_000);
    expect(answered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answered.mock.calls).toEqual([[UNNAMED]]);
    await wait;
    expect(execute).toHaveBeenCalledTimes(4);
  });

  it('answers with the link as soon as a read has it, reading in the owner’s scope', async () => {
    const { execute, answered, wait } = waitingOn(UNNAMED, NAMED);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(answered).toHaveBeenCalledTimes(1);
    expect(answered.mock.calls[0]?.[0]).toBe(NAMED);
    await wait;
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute).toHaveBeenLastCalledWith(
      new FindSessionQuery({ scope: context.owner, sessionId: testId('session-1') }),
    );
  });
});
