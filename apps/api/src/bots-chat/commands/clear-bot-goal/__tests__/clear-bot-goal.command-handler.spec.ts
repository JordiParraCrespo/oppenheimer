/**
 * The owner stops a bot's goal. What breaks this: a
 * stop leaving no trace in the chat; a bot in another workspace reached. The
 * waiting continuation it cancels is `BotGoalResolver`'s, specced there.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { Option } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import type { BotLookupPort } from '../../../../bots/application/bot-lookup.port';
import { botGoalRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { botGoalResolverFake } from '../../../__tests__/bots-chat-collaborators.spec-support';
import type { BotGoalResolver } from '../../../application/follow-ups/bot-goal.resolver';
import type { BotGoalRepositoryPort } from '../../../database/bot-goal.repository.port';
import { BotGoalEntity } from '../../../domain/follow-ups/bot-goal.entity';
import { ClearBotGoalCommand } from '../clear-bot-goal.command';
import { ClearBotGoalCommandHandler } from '../clear-bot-goal.command-handler';

const scope = emptyScope(testId('owner-1'), testId('org-1'));

function setup(stored: BotGoalEntity | null) {
  const lookup = {
    bot: vi.fn<BotLookupPort['bot']>(async () => storedBot()),
  };
  const goals = {
    findForBot: vi.fn<BotGoalRepositoryPort['findForBot']>(async () => Option(stored)),
  } satisfies Partial<BotGoalRepositoryPort>;
  const goalsOf = { end: vi.fn<BotGoalResolver['end']>(async () => true) };
  const handler = new ClearBotGoalCommandHandler(
    botLookupFake(lookup),
    botGoalRepositoryFake(goals),
    botGoalResolverFake(goalsOf),
  );
  const run = () => handler.execute(new ClearBotGoalCommand({ scope, botId: testId('bot-1') }));
  return { lookup, goalsOf, run };
}

describe('ClearBotGoalCommandHandler', () => {
  it('reads the bot in the caller’s scope and ends its goal as stopped by its owner', async () => {
    const open = BotGoalEntity.set({
      organizationId: testId('org-1'),
      botId: testId('bot-1'),
      originTurnId: 'turn-0',
      objective: 'Triage the bugs',
      tokenBudget: null,
      credentialScopes: null,
      timeZone: null,
    });
    const { lookup, goalsOf, run } = setup(open);
    await run();

    expect(lookup.bot).toHaveBeenCalledWith(scope, 'bot-1');
    expect(goalsOf.end).toHaveBeenCalledWith(
      open,
      { activity: 'cleared', reason: null },
      expect.anything(),
    );
  });

  it('changes nothing for a bot with no goal', async () => {
    const { goalsOf, run } = setup(null);
    await run();
    expect(goalsOf.end).not.toHaveBeenCalled();
  });
});
