import { emptyScope } from '@oppenheimer/backend-authz';
import { testId } from '../../../../__tests__/ids.spec-support';
import { botLookupFake } from '../../../../bots/__tests__/bots-ports.spec-support';
import { storedBot } from '../../../../bots/__tests__/stored-bot.spec-support';
import { botToolPermissionRepositoryFake } from '../../../__tests__/bot-chat-ports.spec-support';
import { DeleteBotToolGrantCommand } from '../delete-bot-tool-grant.command';
import { DeleteBotToolGrantCommandHandler } from '../delete-bot-tool-grant.command-handler';

/**
 * Removing a grant from a bot. What breaks this: a grant that was not removed
 * answered as removed, so the bot goes on being held to it, or not, unseen.
 */
const scope = emptyScope(testId('owner-1'), testId('org-1'));
const bot = storedBot();

function setup(deleted: boolean) {
  const lookup = botLookupFake({ bot: async () => bot });
  const store = botToolPermissionRepositoryFake({ deleteGrant: async () => deleted });
  const handler = new DeleteBotToolGrantCommandHandler(lookup, store);
  const run = () =>
    handler.execute(new DeleteBotToolGrantCommand({ scope, botId: bot.id, grantId: 'grant-1' }));
  return { lookup, store, run };
}

describe('DeleteBotToolGrantCommandHandler', () => {
  it('removes the grant from the caller’s bot, in their scope', async () => {
    const { lookup, store, run } = setup(true);
    expect(await run()).toBe('grant-1');
    expect(lookup.bot).toHaveBeenCalledWith(scope, bot.id);
    expect(store.deleteGrant).toHaveBeenCalledWith(scope, bot.id, 'grant-1');
  });

  it('refuses a grant that is not this bot’s, or is gone, with BOTS_033', async () => {
    await expect(setup(false).run()).rejects.toMatchObject({ code: 'BOTS_033' });
  });
});
