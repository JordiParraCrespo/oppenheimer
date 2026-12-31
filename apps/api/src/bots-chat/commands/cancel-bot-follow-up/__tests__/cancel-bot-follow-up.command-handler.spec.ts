/**
 * The owner stops a follow-up while something else keeps writing its row. What
 * breaks this: a cancel that lost every try answered as done, or as a 500 that
 * says nothing about trying again.
 */

import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration } from '@oppenheimer/backend-core';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import {
  botStreamFake,
  botTurnRepositoryFake,
} from '../../../__tests__/bot-chat-ports.spec-support';
import { CALL_AT, CALL_CLOCK } from '../../../__tests__/call-clock.spec-support';
import { FollowUpStore } from '../../../__tests__/follow-up-store.spec-support';
import { BotFollowUpResolver } from '../../../application/follow-ups/bot-follow-up.resolver';
import { BotFollowUpEntity } from '../../../domain/follow-ups/bot-follow-up.entity';
import { firstFollowUpJob } from '../../../domain/follow-ups/bot-follow-up.policy';
import { CancelBotFollowUpCommand } from '../cancel-bot-follow-up.command';
import { CancelBotFollowUpCommandHandler } from '../cancel-bot-follow-up.command-handler';

const scope = emptyScope(testId('owner-1'), testId('org-1'));

async function setup() {
  const bot = storedBot();
  const store = new FollowUpStore();
  const followUp = BotFollowUpEntity.start({
    organizationId: bot.organizationId,
    botId: bot.id,
    originTurnId: 'turn-1',
    conversationId: bot.id,
    target: 'staging.example.com/health',
    condition: 'answers 200 with status ok',
    notify: 'outcome',
    deadlineAt: CALL_CLOCK.now().add(Duration.hours(3)).toDate(),
    credentialScopes: ['bots:write'],
    timeZone: null,
    now: CALL_AT,
  });
  await store.start(followUp, firstFollowUpJob(followUp, CALL_AT, null));
  // No answer is given for the checks: a cancel that did not win stops none.
  const turns = botTurnRepositoryFake();
  const handler = new CancelBotFollowUpCommandHandler(
    botLookupFake({ bot: async () => bot }),
    new BotFollowUpResolver(store, turns, botStreamFake(), CALL_CLOCK),
  );
  const cancel = () =>
    handler.execute(
      new CancelBotFollowUpCommand({ scope, botId: bot.id, followUpId: followUp.id }),
    );
  return { store, followUp, cancel };
}

describe('CancelBotFollowUpCommandHandler', () => {
  it('answers GENERIC.VERSION_CONFLICT, and cancels nothing, when another writer wins every try', async () => {
    const { store, followUp, cancel } = await setup();
    const write = vi.spyOn(store, 'write').mockResolvedValue(false);
    await expect(cancel()).rejects.toMatchObject({
      code: 'GENERIC.VERSION_CONFLICT',
      httpStatus: 409,
    });
    expect(write).toHaveBeenCalledTimes(3);
    expect(store.stored(followUp.id).status).toBe('active');
  });
});
