import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import { botPermissionRuleRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { DeleteBotPermissionRuleCommand } from '../delete-bot-permission-rule.command';
import { DeleteBotPermissionRuleCommandHandler } from '../delete-bot-permission-rule.command-handler';

/**
 * Removing a rule from a bot. What breaks this: a rule that was not removed
 * answered as removed, so the bot goes on being held to it, or not, unseen.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();

function setup(deleted: boolean) {
  const lookup = botLookupFake({ bot: async () => bot });
  const store = botPermissionRuleRepositoryFake({ delete: async () => deleted });
  const handler = new DeleteBotPermissionRuleCommandHandler(lookup, store);
  const run = () =>
    handler.execute(new DeleteBotPermissionRuleCommand({ scope, botId: bot.id, ruleId: 'rule-1' }));
  return { lookup, store, run };
}

describe('DeleteBotPermissionRuleCommandHandler', () => {
  it('removes the rule from the caller’s bot, in their scope', async () => {
    const { lookup, store, run } = setup(true);
    expect(await run()).toBe('rule-1');
    expect(lookup.bot).toHaveBeenCalledWith(scope, bot.id);
    expect(store.delete).toHaveBeenCalledWith(scope, bot.id, 'rule-1');
  });

  it('refuses a rule that is not this bot’s, or is gone, with BOTS_032', async () => {
    await expect(setup(false).run()).rejects.toMatchObject({ code: 'BOTS_032' });
  });
});
