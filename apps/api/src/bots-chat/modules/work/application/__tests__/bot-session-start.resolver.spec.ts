import { ConfigService } from '@nestjs/config';
import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import {
  type BotToolCallContext,
  BotToolRefusal,
} from '../../../../application/tools/bot-tool.factory';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { botSessionWatchResolverFake } from '../../__tests__/work-collaborators.spec-support';
import { BotSessionLinkResolver } from '../sessions/bot-session-link.resolver';
import { BotSessionStartResolver } from '../sessions/bot-session-start.resolver';
import { BotSessionWaitResolver } from '../sessions/bot-session-wait.resolver';

/**
 * What a refusal before the card keeps for whoever debugs it. The words the
 * model reads name no internals, so what failed under them is in the cause
 * alone; every other behaviour of a start is `bot-session-tools.factory.spec.ts`'s.
 */
const READ_FAILED = new Error('connection terminated');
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

function resolverWhoseReadsFail(): BotSessionStartResolver {
  const queries = queryBusFake(async () => {
    throw READ_FAILED;
  });
  return new BotSessionStartResolver(
    queries,
    commandBusFake(),
    botSessionWatchResolverFake({}),
    new BotSessionWaitResolver(queries),
    new BotSessionLinkResolver(new ConfigService({})),
  );
}

const raisedBy = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: unknown) => error,
  );

describe('BotSessionStartResolver', () => {
  it('keeps why a task could not be read under the refusal to link it', async () => {
    const raised = await raisedBy(
      resolverWhoseReadsFail().checkTaskLink(testId('task-1'), context),
    );
    expect(raised).toBeInstanceOf(BotToolRefusal);
    expect(raised).toHaveProperty('cause', READ_FAILED);
    expect(raised).not.toHaveProperty('message', expect.stringContaining(READ_FAILED.message));
  });

  it('keeps why a project could not be read under the refusal of its batch', async () => {
    const raised = await raisedBy(
      resolverWhoseReadsFail().summarizeBatch(
        [{ task: 'Review module 2', project_id: testId('project-1') }],
        context,
      ),
    );
    expect(raised).toBeInstanceOf(BotToolRefusal);
    expect(raised).toHaveProperty('cause', READ_FAILED);
    expect(raised).not.toHaveProperty('message', expect.stringContaining(READ_FAILED.message));
  });
});
